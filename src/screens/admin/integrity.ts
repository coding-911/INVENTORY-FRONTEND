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
