import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { marginKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type ProjectMargin = components["schemas"]["ProjectMarginResponse"];
export type MarginSummary = components["schemas"]["MarginSummary"];
export type ProductMargin = components["schemas"]["ProductMargin"];
export type MarginWarning = components["schemas"]["MarginWarning"];

/** 실제 원가의 근거(재고 원장 처리 규칙 14절). */
const BASIS_LABELS: Record<string, string> = {
  SERIAL_RECEIPT: "장비 입고 단가",
  OPENING: "초기 재고 단가",
  DIRECT: "직납 단가",
  MOVING_AVERAGE: "출고 때 이동평균",
  LOAN_CONVERT: "매입 전환 단가",
  LOAN_REPAY: "현물 상환 원가",
};

export const basisLabel = (basis: string) => BASIS_LABELS[basis] ?? basis;

const WARNING_LABELS: Record<string, string> = {
  COST_UNKNOWN: "원가 모름",
  PRICE_MISSING: "단가 없음",
};

export const warningLabel = (type: string | undefined) =>
  (type && WARNING_LABELS[type]) ?? type ?? "";

/** 프로젝트 금액·마진(COST_VIEW). 저장하지 않고 볼 때마다 서버가 계산한다. */
export function useProjectMargin(projectId: string) {
  return useQuery({
    queryKey: marginKeys.project(projectId),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/cost/project/{projectId}/margin", {
          params: { path: { projectId } },
        }),
      ),
  });
}
