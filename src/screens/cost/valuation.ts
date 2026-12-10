import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { valuationKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { pageOf } from "../common/lists";

export type StockValuation = components["schemas"]["StockValuationResponse"];
export type ValuationItem = components["schemas"]["ValuationItem"];
export type StockValuationQuery = NonNullable<
  operations["stockValuationGet"]["parameters"]["query"]
>;

/** S-86 창고 재고 평가액 (재고 허브 "금액" 탭). */
export const VALUATION_PATH = "/stock/valuation";

/** 주소의 검색 조건 → API 쿼리. 기준일이 없으면 서버가 오늘로 본다. */
export function toValuationQuery(search: URLSearchParams): StockValuationQuery {
  return {
    asOfDate: search.get("asOfDate") || undefined,
    categoryId: search.get("categoryId") || undefined,
    productId: search.get("productId") || undefined,
    warehouseId: search.get("warehouseId") || undefined,
    keyword: search.get("keyword") || undefined,
    ...pageOf(search),
  };
}

export function useStockValuation(query: StockValuationQuery) {
  return useQuery({
    queryKey: valuationKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/cost/stock-valuation", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}
