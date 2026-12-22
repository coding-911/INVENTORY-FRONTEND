import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { loanKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, formatQuantity, pageOf } from "../common/lists";
import { DELETED_DOCUMENTS_PATH } from "../project/projects";
import type { Tone } from "../common/DetailList";

export type Loan = components["schemas"]["LoanDocumentResponse"];
export type LoanLine = components["schemas"]["LoanLineResponse"];
export type LoanChange = components["schemas"]["LoanChangeResponse"];
export type LoanSettlement = components["schemas"]["LoanSettlementResponse"];
export type SettlementStatus = NonNullable<LoanSettlement["status"]>;
export type LoanDirection = NonNullable<Loan["direction"]>;
export type LoanStatus = NonNullable<Loan["status"]>;
export type SettlementMethod = NonNullable<Loan["settlementMethod"]>;
export type ApprovalStatus = NonNullable<NonNullable<Loan["approval"]>["status"]>;
export type LoanListQuery = NonNullable<operations["loanList"]["parameters"]["query"]>;

/** S-70 대차 목록 주소. 만들기는 LOAN_NEW_PATH, 상세(S-72)는 /{id}, 수정(S-71)은 /{id}/edit. */
export const LOANS_PATH = "/stock/loans";
export const LOAN_NEW_PATH = `${LOANS_PATH}/new`;
/** S-96 삭제된 문서의 대차 탭. */
export const DELETED_LOANS_PATH = `${DELETED_DOCUMENTS_PATH}/loans`;

export const DIRECTIONS: { value: LoanDirection; label: string }[] = [
  { value: "IN", label: "차입" },
  { value: "OUT", label: "대여" },
];

export const LOAN_STATUSES: { value: LoanStatus; label: string }[] = [
  { value: "OPEN", label: "진행 중" },
  { value: "SETTLED", label: "완료" },
  { value: "CANCELLED", label: "취소" },
];

/** 정산 방식 (원장 규칙 13.1). 방향마다 하는 일이 반대라 설명을 따로 둔다. */
export const SETTLEMENT_METHODS: { value: SettlementMethod; label: string; help: string }[] = [
  { value: "IN_KIND", label: "현물", help: "같은 제품(다른 장비)으로 갚거나 돌려받는다" },
  { value: "CONVERT", label: "거래 전환", help: "빌린 것을 사들이거나 빌려준 것을 판다" },
  {
    value: "RETURN_ORIGINAL",
    label: "원물 반환",
    help: "빌린 장비를 그대로 돌려주거나 돌려받는다",
  },
];

const APPROVAL_STATUSES: { value: ApprovalStatus; label: string }[] = [
  { value: "REQUIRED", label: "승인 요청 전" },
  { value: "PENDING", label: "승인 대기" },
  { value: "APPROVED", label: "승인됨" },
  { value: "REJECTED", label: "반려됨" },
];

function labelOf<T extends string>(list: { value: T; label: string }[], value: T | undefined) {
  return list.find((x) => x.value === value)?.label ?? value ?? "";
}

export const directionLabel = (v: LoanDirection | undefined) => labelOf(DIRECTIONS, v);
export const loanStatusLabel = (v: LoanStatus | undefined) => labelOf(LOAN_STATUSES, v);
export const settlementLabel = (v: SettlementMethod | undefined) => labelOf(SETTLEMENT_METHODS, v);
export const approvalLabel = (v: ApprovalStatus | undefined) => labelOf(APPROVAL_STATUSES, v);

export function loanStatusTone(v: LoanStatus | undefined): Tone {
  return v === "OPEN" ? "active" : v === "SETTLED" ? "positive" : "negative";
}

export function approvalTone(v: ApprovalStatus | undefined): Tone {
  switch (v) {
    case "APPROVED":
      return "positive";
    case "PENDING":
      return "active";
    case "REJECTED":
      return "negative";
    default:
      return "warning";
  }
}

/** 화면 제목. 예: "대여 LN-20261209-000001". */
export const loanTitle = (loan: Pick<Loan, "direction" | "loanNo">) =>
  `${directionLabel(loan.direction)} ${loan.loanNo ?? ""}`.trim();

/** 받았거나 내보냈거나 정산한 것이 있는 줄. 제품을 바꾸거나 뺄 수 없다. */
export const lineMoved = (line: LoanLine) =>
  (line.movedQuantity ?? 0) > 0 || (line.settledQuantity ?? 0) > 0;

/** 줄일 수 있는 가장 작은 수량: 받은·내보낸 수량과 정산 수량 중 큰 것. */
export const lineMinimum = (line: LoanLine) =>
  Math.max(line.movedQuantity ?? 0, line.settledQuantity ?? 0);

/** 더 받거나 내보낼 수 있는 수량: 수량 − 받은·내보낸 수량. */
export const movableQuantity = (line: LoanLine) =>
  Math.max(0, (line.quantity ?? 0) - (line.movedQuantity ?? 0));

/** 동급 모델이라 승인을 기다리는 정산 수량(재고·정산 수량에 아직 반영되지 않음). */
export const pendingQuantity = (loan: Loan, line: LoanLine) =>
  (loan.settlements ?? [])
    .filter((s) => s.status === "PENDING_APPROVAL" && s.lineNo === line.lineNo)
    .reduce((sum, s) => sum + (s.quantity ?? 0), 0);

/** 정산할 수 있는 수량: 받은·내보낸 수량 − 정산 수량 − 승인 대기 수량 (#89). */
export const settlableQuantity = (loan: Loan, line: LoanLine) =>
  Math.max(
    0,
    (line.movedQuantity ?? 0) - (line.settledQuantity ?? 0) - pendingQuantity(loan, line),
  );

/** 문서 전체의 진행 수량: 수량·받은(내보낸) 수량·정산 수량 합. */
export function loanProgress(loan: Pick<Loan, "lines">) {
  const lines = loan.lines ?? [];
  const sum = (pick: (l: LoanLine) => number | undefined) =>
    lines.reduce((total, l) => total + (pick(l) ?? 0), 0);
  return {
    quantity: sum((l) => l.quantity),
    moved: sum((l) => l.movedQuantity),
    settled: sum((l) => l.settledQuantity),
  };
}

/** 목록·상세의 진행 한 줄. 예: "받음 3/5 · 정산 2/5". */
export function loanProgressText(loan: Pick<Loan, "lines" | "direction">): string {
  const p = loanProgress(loan);
  const moved = loan.direction === "OUT" ? "내보냄" : "받음";
  const of = (n: number) => `${formatQuantity(n)}/${formatQuantity(p.quantity)}`;
  return `${moved} ${of(p.moved)} · 정산 ${of(p.settled)}`;
}

/** 승인 대기 중인 동급 모델 정산이 있는지(문서마다 하나). */
export const hasPendingSettlement = (loan: Loan) =>
  (loan.settlements ?? []).some((s) => s.status === "PENDING_APPROVAL");

/** 정산 방식을 바꿀 수 있는지: 진행 중이고 정산한 수량·승인 대기 정산이 없다(INV-43). */
export const methodChangeable = (loan: Loan) =>
  !loan.deletedAt &&
  loan.status === "OPEN" &&
  !hasPendingSettlement(loan) &&
  (loan.lines ?? []).every((l) => (l.settledQuantity ?? 0) === 0);

/** S-72에서 여는 대차 이동·정산 화면. */
export const loanReceivePath = (id: string) => `${LOANS_PATH}/${id}/receive`;
export const loanIssuePath = (id: string) => `${LOANS_PATH}/${id}/issue`;
export const loanTempInstallPath = (id: string) => `${LOANS_PATH}/${id}/temp-install`;
export const loanSettlePath = (id: string) => `${LOANS_PATH}/${id}/settle`;
export const loanMethodPath = (id: string) => `${LOANS_PATH}/${id}/settlement-method`;

/**
 * 방향 × 정산 방식 = 정산 종류 (원장 규칙 13.8). 차입: ① 상환·② 전환·③ 반환, 대여: ① 현물 회수·② 전환·③ 회수.
 */
export type SettlementKind =
  "REPAY" | "CONVERT_BORROWED" | "RETURN_BORROWED" | "SETTLE_LENT" | "CONVERT_LENT" | "RETURN_LENT";

export function settlementKind(loan: Pick<Loan, "direction" | "settlementMethod">): SettlementKind {
  const borrowed = loan.direction === "IN";
  switch (loan.settlementMethod) {
    case "CONVERT":
      return borrowed ? "CONVERT_BORROWED" : "CONVERT_LENT";
    case "RETURN_ORIGINAL":
      return borrowed ? "RETURN_BORROWED" : "RETURN_LENT";
    default:
      return borrowed ? "REPAY" : "SETTLE_LENT";
  }
}

export const SETTLEMENT_KIND_LABELS: Record<SettlementKind, string> = {
  REPAY: "상환",
  CONVERT_BORROWED: "매입 전환",
  RETURN_BORROWED: "반환",
  SETTLE_LENT: "현물 회수",
  CONVERT_LENT: "매출 전환",
  RETURN_LENT: "회수",
};

const SETTLEMENT_STATUSES: { value: SettlementStatus; label: string }[] = [
  { value: "PENDING_APPROVAL", label: "승인 대기" },
  { value: "POSTED", label: "확정" },
  { value: "REJECTED", label: "반려됨" },
  { value: "WITHDRAWN", label: "거둠" },
  { value: "CANCELLED", label: "취소" },
];

export const settlementStatusLabel = (v: SettlementStatus | undefined) =>
  labelOf(SETTLEMENT_STATUSES, v);

export function settlementStatusTone(v: SettlementStatus | undefined): Tone {
  switch (v) {
    case "POSTED":
      return "positive";
    case "PENDING_APPROVAL":
      return "active";
    case "WITHDRAWN":
      return "neutral";
    default:
      return "negative";
  }
}

/** 받은(차입)·내보낸(대여) 수량의 이름. */
export const movedLabel = (direction: LoanDirection | undefined) =>
  direction === "OUT" ? "내보냄" : "받음";

/** 정렬할 수 있는 항목 (API "대차 문서 목록"). 기본은 createdAt 내림차순. */
export const LOAN_SORTABLE = ["createdAt", "loanNo", "dueDate"] as const;
export type LoanSortField = (typeof LOAN_SORTABLE)[number];

function oneOf<T extends string>(list: { value: T }[], value: string | null): T | undefined {
  return list.find((x) => x.value === value)?.value;
}

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toLoanQuery(search: URLSearchParams): LoanListQuery {
  const sort = search.get("sort");
  return {
    direction: oneOf(DIRECTIONS, search.get("direction")),
    partnerId: search.get("partnerId") || undefined,
    projectId: search.get("projectId") || undefined,
    status: search
      .getAll("status")
      .filter((s): s is LoanStatus => LOAN_STATUSES.some((x) => x.value === s)),
    settlementMethod: oneOf(SETTLEMENT_METHODS, search.get("settlementMethod")),
    overdue: booleanOf(search.get("overdue")),
    loanNo: search.get("loanNo") || undefined,
    productId: search.get("productId") || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useLoanList(query: LoanListQuery) {
  return useQuery({
    queryKey: loanKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/loan", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/** 품목·변경 이력·정산 기록·전환한 거래 문서가 함께 온다. 삭제된 문서도 온다(deletedAt). */
export function useLoan(id: string) {
  return useQuery({
    queryKey: loanKeys.detail(id),
    queryFn: async () => unwrap(await api.GET("/api/v1/loan/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: !!id,
  });
}
