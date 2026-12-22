import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterIntegrityRun, integrityKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, formatQuantity, pageOf } from "../common/lists";

export type IntegrityResult = components["schemas"]["IntegrityResultResponse"];
export type IntegrityRunResult = components["schemas"]["IntegrityRunResponse"];
export type IntegrityQuery = NonNullable<operations["integrityCheckList"]["parameters"]["query"]>;
export type CheckCode = NonNullable<IntegrityQuery["checkCode"]>;

/** S-95 정합성 점검. */
export const INTEGRITY_PATH = "/admin/integrity";

/** 점검 C1~C16 (불변 조건 목록 10절). 이름은 결과의 checkName으로도 온다. */
export const CHECK_CODES = Array.from({ length: 16 }, (_, i) => `C${i + 1}` as CheckCode);

const REPORT = "개발 담당자에게 알려 주세요.";

type CheckInfo = {
  /** 서버 점검 이름(IntegrityCheck.title)과 같다. 필터 메뉴에 코드와 함께 보인다. */
  name: string;
  /** 결과 줄에 보일 한 줄 안내. */
  guide: string;
  /** 사용자가 화면에서 고칠 수 있으면 true(배정 줄이기·해제). 아니면 장부 오류라 개발 담당자에게 알린다. */
  fixable?: boolean;
};

/** 점검마다 이름과 안내 (백엔드 IntegrityCheck, 불변 조건 목록 10절). */
export const CHECKS: Record<CheckCode, CheckInfo> = {
  C1: { name: "현재 재고 = 원장 합계", guide: `현재 재고가 처리 기록 합계와 다릅니다. ${REPORT}` },
  C2: {
    name: "시리얼 장비 원장 합계는 0 또는 1",
    guide: `한 장비가 장부에 두 번 이상 잡혔습니다. ${REPORT}`,
  },
  C3: {
    name: "시리얼 장비가 두 곳 이상에 있음",
    guide: `한 장비가 여러 곳에 있다고 나옵니다. ${REPORT}`,
  },
  C4: {
    name: "쌍 처리의 수량 합은 0",
    guide: `옮기기·검수 판정·소유 전환의 나간 수와 들어온 수가 다릅니다. ${REPORT}`,
  },
  C5: {
    name: "보유 재고 배정 합계 ≤ 자사 창고 정상 재고",
    guide: "배정이 정상 재고보다 많습니다. 배정을 줄이거나 해제하세요.",
    fixable: true,
  },
  C6: {
    name: "초기 재고는 모두 기준일 날짜",
    guide: `초기 재고의 날짜가 기준일과 다릅니다. ${REPORT}`,
  },
  C7: {
    name: "기준일 이전 납품 장비의 납품일은 기준일 이전",
    guide: `기준일 전 납품으로 넣은 장비의 납품일이 기준일 뒤입니다. ${REPORT}`,
  },
  C8: {
    name: "대여료 기록 위치",
    guide: `대여료가 방향이 맞지 않는 대차 문서에 붙었습니다. ${REPORT}`,
  },
  C9: {
    name: "거래 품목의 처리된 수량 = 원본 기록 합계",
    guide: `거래 문서 품목의 처리된 수량이 입고·납품·반품 기록과 다릅니다. ${REPORT}`,
  },
  C10: {
    name: "배정 소진 수량 = 소진 이력 합계",
    guide: `배정의 소진 수량이 이력과 다릅니다. ${REPORT}`,
  },
  C11: {
    name: "납품 품목의 반품 수량 = 반품 기록 합계",
    guide: `납품 품목의 반품 수량이 반품 기록과 다릅니다. ${REPORT}`,
  },
  C12: {
    name: "장비 상태·현재 위치·소유 = 원장 위치",
    guide: `장비의 상태·위치·소유가 재고 장부와 다릅니다. ${REPORT}`,
  },
  C13: {
    name: "대차 품목의 정산 수량 = 정산 기록 합계",
    guide: `대차 품목의 정산 수량이 정산 기록과 다릅니다. ${REPORT}`,
  },
  C14: {
    name: "검수 대기 배정 합계 ≤ 자사 창고 검수 대기 재고",
    guide: "검수 대기 배정이 검수 대기 재고보다 많습니다. 배정을 줄이거나 해제하세요.",
    fixable: true,
  },
  C15: {
    name: "대차 품목의 정산 수량 ≤ 받은·내보낸 수량",
    guide: `대차 품목을 받거나 내보낸 수보다 많이 정산했습니다. ${REPORT}`,
  },
  C16: {
    name: "마감 스냅샷 = 그달 말일까지의 원장 합계",
    guide: `마감한 달의 재고 스냅샷이 그달 장부와 다릅니다. ${REPORT}`,
  },
};

/** 필터 메뉴 글자: "C5 보유 재고 배정 합계 ≤ 자사 창고 정상 재고". */
export const checkLabel = (code: CheckCode) => `${code} ${CHECKS[code].name}`;

/** 결과 한 줄의 안내. 모르는 코드면 개발 담당자에게 알린다. */
export const checkGuide = (code: string | undefined): CheckInfo =>
  CHECKS[code as CheckCode] ?? { name: code ?? "", guide: REPORT };

/** 주소의 검색 조건 → 목록 쿼리. "해결 안 된 것만"이 기본이다. */
export function toIntegrityQuery(search: URLSearchParams): IntegrityQuery {
  const checkCode = search.get("checkCode") as CheckCode | null;
  return {
    openOnly: booleanOf(search.get("openOnly")) ?? true,
    checkCode: checkCode && CHECK_CODES.includes(checkCode) ? checkCode : undefined,
    ...pageOf(search),
  };
}

export function useIntegrityResults(query: IntegrityQuery) {
  return useQuery({
    queryKey: integrityKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/admin/integrity-check", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/**
 * 정합성 점검 지금 실행 (AUDIT_VIEW). 같은 결과가 나오므로 중복 요청 키가 없다. 결과 수는 화면이 보여
 * 준다.
 */
export function useIntegrityRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await api.POST("/api/v1/admin/integrity-check/run")),
    onSuccess: () => afterIntegrityRun(queryClient),
  });
}

export function runSummary(run: IntegrityRunResult): string {
  return `점검을 마쳤습니다. 해결 안 된 결과 ${formatQuantity(run.openCount ?? 0)}건 (새로 ${formatQuantity(run.newCount ?? 0)}건, 해결 ${formatQuantity(run.resolvedCount ?? 0)}건)`;
}
