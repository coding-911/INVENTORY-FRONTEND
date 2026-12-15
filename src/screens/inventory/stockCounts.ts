import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { stockCountKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { pageOf } from "../common/lists";

export type StockCount = components["schemas"]["StockCountResponse"];
export type StockCountLine = components["schemas"]["LineView"];
export type StockCountScope = components["schemas"]["ScopeView"];
export type StockCountQuery = NonNullable<operations["stockCountList"]["parameters"]["query"]>;
export type StockCountStatus = NonNullable<StockCount["status"]>;
export type SerialResult = NonNullable<components["schemas"]["SerialView"]["result"]>;

/** S-80 실사 목록(상세 S-81은 /{id}). */
export const STOCK_COUNTS_PATH = "/stock/count";

const STATUS_LABELS: Record<StockCountStatus, string> = {
  PREPARED: "준비",
  IN_PROGRESS: "진행 중",
  REVIEW: "승인 대기",
  APPROVED: "끝남",
  CANCELLED: "취소",
};
export const STOCK_COUNT_STATUSES = Object.entries(STATUS_LABELS).map(([value, label]) => ({
  value: value as StockCountStatus,
  label,
}));
export const stockCountStatusLabel = (v: string | undefined) =>
  STATUS_LABELS[v as StockCountStatus] ?? v ?? "";
const STATUS_TONES: Record<StockCountStatus, Tone> = {
  PREPARED: "active",
  IN_PROGRESS: "active",
  REVIEW: "warning",
  APPROVED: "positive",
  CANCELLED: "negative",
};
export const stockCountStatusTone = (v: string | undefined): Tone =>
  STATUS_TONES[v as StockCountStatus] ?? "neutral";

/** 시리얼 대조 결과 (재고 원장 처리 규칙 12.2). */
const SERIAL_RESULT_LABELS: Record<SerialResult, string> = {
  MATCHED: "맞음",
  MISSING: "장부에만 있음",
  UNEXPECTED: "실물에만 있음",
};
export const serialResultLabel = (v: string | undefined) =>
  SERIAL_RESULT_LABELS[v as SerialResult] ?? v ?? "";

/** 범위 한 줄: "창고 본사 창고 × 품목군 UPS". 비운 쪽은 전체. */
export function scopeLabel(scope: StockCountScope): string {
  const place = scope.warehouse
    ? `창고 ${scope.warehouse.warehouseName ?? ""}`
    : scope.location
      ? `위치 ${scope.location.locationCode ?? ""} ${scope.location.locationName ?? ""}`.trim()
      : "모든 위치";
  const item = scope.category
    ? `품목군 ${scope.category.name ?? ""}`
    : scope.product
      ? `제품 ${scope.product.itemCode ?? ""} ${scope.product.productName ?? ""}`.trim()
      : "모든 제품";
  return `${place} × ${item}`;
}

/** 실사 품목의 시리얼 차이 수(장부에만·실물에만). */
export function serialDifferences(line: StockCountLine): number {
  return (line.serials ?? []).filter((s) => s.result !== "MATCHED").length;
}

/** 품목을 가리키는 이름: "Item Code 위치 코드". 칸 오류와 입력 칸 이름에 쓴다. */
export const lineName = (l: StockCountLine) =>
  `${l.product?.itemCode ?? ""} ${l.location?.locationCode ?? ""}`.trim();

/** 실물 수량 → 입력 칸 글자. 안 센 품목은 빈칸. */
export const quantityText = (quantity: number | null | undefined) =>
  quantity == null ? "" : String(quantity);

/** 서버 칸 오류(lines[i])를 보낸 품목 이름으로. 보낸 품목은 화면 줄 순서와 다르다(고친 것만 보냄). */
export function sentLineLabel(sent: (StockCountLine | undefined)[]) {
  return (field: string) => {
    const match = /^lines\[(\d+)]/.exec(field);
    const line = match ? sent[Number(match[1])] : undefined;
    return line ? lineName(line) : field;
  };
}

/** 차이가 있는 품목: 수량이 다르거나 시리얼이 어긋남. 안 센 품목은 아니다. */
export function hasDifference(line: StockCountLine): boolean {
  if (line.countedQuantity == null) return false;
  return line.difference !== 0 || serialDifferences(line) > 0;
}

/** 주소의 검색 조건 → 실사 목록 쿼리. 기본 정렬은 기준일 최신순(서버 기본값). */
export function toStockCountQuery(search: URLSearchParams): StockCountQuery {
  const sort = search.get("sort");
  return {
    status: search.getAll("status").filter((s): s is StockCountStatus => s in STATUS_LABELS),
    assigneeId: search.get("assigneeId") || undefined,
    baseDateFrom: search.get("baseDateFrom") || undefined,
    baseDateTo: search.get("baseDateTo") || undefined,
    warehouseId: search.get("warehouseId") || undefined,
    locationId: search.get("locationId") || undefined,
    categoryId: search.get("categoryId") || undefined,
    productId: search.get("productId") || undefined,
    countNo: search.get("countNo") || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useStockCountList(query: StockCountQuery) {
  return useQuery({
    queryKey: stockCountKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/stock-count", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useStockCount(id: string) {
  return useQuery({
    queryKey: stockCountKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/stock-count/{id}", { params: { path: { id } } })),
    retry: false,
  });
}
