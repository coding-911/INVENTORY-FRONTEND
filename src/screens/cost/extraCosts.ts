import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { priceKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";

export type ExtraCost = components["schemas"]["ExtraCostResponse"];
export type ExtraCostType = NonNullable<ExtraCost["costType"]>;
export type ExtraCostBasis = NonNullable<ExtraCost["attributionBasis"]>;
export type ExtraCostQuery = NonNullable<operations["extraCostList"]["parameters"]["query"]>;
export type LoanFee = components["schemas"]["LoanFeeResponse"];
export type LoanFeeBasis = NonNullable<LoanFee["attributionBasis"]>;

export const EXTRA_COST_TYPES: { value: ExtraCostType; label: string }[] = [
  { value: "SHIPPING", label: "운송" },
  { value: "INSTALL", label: "설치" },
  { value: "RENTAL", label: "대여료(차입)" },
  { value: "OTHER", label: "기타" },
];

export const EXTRA_COST_BASES: { value: ExtraCostBasis; label: string }[] = [
  { value: "COST_DATE", label: "비용 발생일" },
  { value: "MANUAL", label: "직접 고름" },
];

export const LOAN_FEE_BASES: { value: LoanFeeBasis; label: string }[] = [
  { value: "SETTLED_DATE", label: "마지막 정산일" },
  { value: "DUE_DATE", label: "기한" },
  { value: "MANUAL", label: "직접 고름" },
];

export const extraCostTypeLabel = (v: ExtraCostType | undefined) =>
  EXTRA_COST_TYPES.find((t) => t.value === v)?.label ?? v ?? "";

/** 부대비용 목록 (COST_VIEW). 비용 발생일이 늦은 것부터, totalKrw는 조건 전체의 원화 합계. */
export function useExtraCosts(query: ExtraCostQuery, enabled = true) {
  return useQuery({
    queryKey: priceKeys.extraList(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/cost/extra-cost", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 빌려준 대차의 대여료 (COST_VIEW). 넣지 않았으면 금액 항목이 없다. */
export function useLoanFee(loanId: string, enabled = true) {
  return useQuery({
    queryKey: priceKeys.loanFee(loanId),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/cost/loan-fee/{loanDocumentId}", {
          params: { path: { loanDocumentId: loanId } },
        }),
      ),
    enabled,
  });
}
