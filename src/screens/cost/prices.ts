import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { priceKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";

export type TradeDocumentPrices = components["schemas"]["TradeDocumentPricesResponse"];
export type LinePrice = components["schemas"]["LinePriceResponse"];
export type OpeningCost = components["schemas"]["OpeningCostResponse"];
export type TaxType = NonNullable<LinePrice["taxType"]>;
export type LinePriceBasis = NonNullable<LinePrice["attributionBasis"]>;
export type OpeningCostBasis = NonNullable<OpeningCost["attributionBasis"]>;

/** 품목 금액 줄의 주소 조각(id). 그 줄의 행에 단다. */
export const priceAnchor = (lineId: string) => `price-${lineId}`;

/** 거래 문서 상세를 금액 보기로 열고 그 품목 줄로 스크롤해 강조하는 주소 (U5-6). 마진 경고가 쓴다. */
export const linePricePath = (documentId: string, lineId: string) =>
  `${TRADE_DOCUMENTS_PATH}/${documentId}#${priceAnchor(lineId)}`;

/** S-84-cost 초기 단가 주소. */
export const OPENING_COSTS_PATH = "/admin/opening/costs";

/** S-86-unplanned 발주 없이 입고 단가 주소 (재고 평가액 아래). */
export const UNPLANNED_COSTS_PATH = "/stock/valuation/unplanned-receipt-costs";

/** 그 발주 없이 입고 처리의 줄만 연다(처리 상세 S-49에서). */
export const unplannedCostsOf = (transactionId: string) =>
  `${UNPLANNED_COSTS_PATH}?transactionId=${transactionId}`;

/**
 * 원장 줄에 직접 넣는 입고 단가의 종류: 발주가 없어 거래 품목 단가를 쓸 수 없는 초기 재고와 발주 없이 입고(INV-74).
 * 넣는 권한과 귀속 기준이 다르다.
 */
export type EntryCostKind = "OPENING" | "UNPLANNED_RECEIPT";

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

/** 발주 없이 입고 단가의 귀속일은 입고일뿐이다. */
export const UNPLANNED_COST_BASES: { value: OpeningCostBasis; label: string }[] = [
  { value: "RECEIPT_DATE", label: "입고일" },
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
  transactionId?: string;
  page: number;
  size: number;
}

export const entryCostUrl = (kind: EntryCostKind) =>
  kind === "OPENING"
    ? ("/api/v1/cost/opening-cost" as const)
    : ("/api/v1/cost/unplanned-receipt-cost" as const);

/** 초기 재고·발주 없이 입고 단가 목록 (COST_VIEW). 업무 날짜·처리 번호·줄 번호 순. */
export function useEntryCosts(kind: EntryCostKind, query: OpeningCostQuery) {
  return useQuery({
    queryKey: priceKeys.openingList({ kind, ...query }),
    queryFn: async () => unwrap(await api.GET(entryCostUrl(kind), { params: { query } })),
    placeholderData: keepPreviousData,
  });
}
