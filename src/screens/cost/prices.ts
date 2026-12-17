import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { priceKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type TradeDocumentPrices = components["schemas"]["TradeDocumentPricesResponse"];
export type LinePrice = components["schemas"]["LinePriceResponse"];
export type OpeningCost = components["schemas"]["OpeningCostResponse"];
export type TaxType = NonNullable<LinePrice["taxType"]>;
export type LinePriceBasis = NonNullable<LinePrice["attributionBasis"]>;
export type OpeningCostBasis = NonNullable<OpeningCost["attributionBasis"]>;

/** S-84-cost 초기 단가 주소. */
export const OPENING_COSTS_PATH = "/admin/opening/costs";

export const TAX_TYPES: { value: TaxType; label: string }[] = [
  { value: "TAXABLE", label: "과세" },
  { value: "ZERO_RATED", label: "영세" },
  { value: "EXEMPT", label: "면세" },
];

export const LINE_PRICE_BASES: { value: LinePriceBasis; label: string }[] = [
  { value: "DOCUMENT_DATE", label: "문서 일자" },
  { value: "FULFILLED_DATE", label: "마지막 처리일" },
  { value: "MANUAL", label: "직접 고름" },
];

export const OPENING_COST_BASES: { value: OpeningCostBasis; label: string }[] = [
  { value: "CUTOVER_DATE", label: "기준일" },
  { value: "MANUAL", label: "직접 고름" },
];

export function taxTypeLabel(value: TaxType | undefined): string {
  return TAX_TYPES.find((t) => t.value === value)?.label ?? "";
}

/**
 * 금액 문자열(서버가 준 그대로, 예: "1500.5000")을 천 단위 쉼표로 보인다. 소수 끝의 0은 지운다. 숫자로 바꾸지
 * 않아 큰 금액도 자리가 틀리지 않는다.
 *
 * minorUnit(통화의 소수 자릿수, useMinorUnits)을 주면 그 자리까지 0으로 채운다. 같은 통화의 금액이 "12.5"와 "12.25"로
 * 들쭉날쭉하지 않게 한다. 더 자세한 소수는 자르지 않는다. 단가·환율에는 주지 않는다.
 */
export function formatAmount(value: string | undefined, minorUnit = 0): string {
  if (value === undefined || value === null || value === "") return "";
  const negative = value.startsWith("-");
  const [whole = "", fraction = ""] = (negative ? value.slice(1) : value).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmed = fraction.replace(/0+$/, "").padEnd(minorUnit, "0");
  return `${negative ? "-" : ""}${grouped}${trimmed ? `.${trimmed}` : ""}`;
}

/** 금액 문자열 → 입력 칸에 넣을 값: 쉼표가 없고 소수 끝의 0을 지운다. */
export function plainAmount(value: string | undefined): string {
  return formatAmount(value).replaceAll(",", "");
}

/** 귀속월과 잠김. 귀속월이 없으면(마지막 처리일인데 처리 전) "처리 전". */
export function periodLabel(price: { attributionPeriod?: string; locked?: boolean }): string {
  if (!price.attributionPeriod) return "처리 전";
  return price.locked ? `${price.attributionPeriod} (마감)` : price.attributionPeriod;
}

/** 거래 문서의 품목 단가 (COST_VIEW). 없거나 삭제된 문서면 404. */
export function useLinePrices(documentId: string, enabled = true) {
  return useQuery({
    queryKey: priceKeys.document(documentId),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/cost/trade-document/{id}/line-price", {
          params: { path: { id: documentId } },
        }),
      ),
    enabled,
  });
}

export interface OpeningCostQuery {
  keyword?: string;
  missing?: boolean;
  page: number;
  size: number;
}

/** 초기 재고 단가 목록 (COST_VIEW). 기준일·처리 번호·줄 번호 순. */
export function useOpeningCosts(query: OpeningCostQuery) {
  return useQuery({
    queryKey: priceKeys.openingList(query),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/cost/opening-cost", {
          params: { query },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}

/**
 * 단가 쓰기 오류의 칸 이름(`lines[0].unitPrice`, `lines[0].exchangeRateDate`, `reason`)을 대화상자 칸 이름으로
 * 바꾼다. 한 줄씩 보내므로 줄 번호는 버린다.
 */
export function priceFieldErrors(error: unknown): { field: string; message: string }[] {
  if (!(error instanceof ApiError)) return [];
  return error.fieldErrors.map((e) => {
    const name = e.field.replace(/^lines\[\d+\]\./, "");
    return {
      field: name === "unitPrice" || name === "unitCost" ? "amount" : name,
      message: e.message,
    };
  });
}
