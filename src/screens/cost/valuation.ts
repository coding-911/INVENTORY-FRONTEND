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

/** S-86 창고 재고 평가액 (메뉴 "재고 평가액"). */
export const VALUATION_PATH = "/stock/valuation";

/** 주소의 검색 조건 → API 쿼리. 기준일이 없으면 서버가 오늘로 본다. */
export function toValuationQuery(search: URLSearchParams): StockValuationQuery {
  const sort = search.get("sort");
  return {
    asOfDate: search.get("asOfDate") || undefined,
    categoryId: search.get("categoryId") || undefined,
    productId: search.get("productId") || undefined,
    warehouseId: search.get("warehouseId") || undefined,
    keyword: search.get("keyword") || undefined,
    unknownOnly: search.get("unknownOnly") === "true" || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

/** enabled가 거짓이면(미래 기준일) 부르지 않는다. 서버도 400을 주지만 다시 시도할 일이 아니다. */
export function useStockValuation(query: StockValuationQuery, enabled = true) {
  return useQuery({
    enabled,
    queryKey: valuationKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/cost/stock-valuation", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}
