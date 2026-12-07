import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { productKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, pageOf } from "../common/lists";

export type Product = components["schemas"]["ProductResponse"];
export type ProductChange = components["schemas"]["ProductChangeResponse"];
export type ProductListQuery = NonNullable<operations["productList"]["parameters"]["query"]>;

/** S-20 제품 목록 주소. 등록은 PRODUCT_NEW_PATH, 상세는 PRODUCTS_PATH/{id}. */
export const PRODUCTS_PATH = "/products";
export const PRODUCT_NEW_PATH = `${PRODUCTS_PATH}/new`;

/** 정렬할 수 있는 항목 (API "제품 목록"). 기본은 itemCode 오름차순. */
export const SORTABLE = [
  "itemCode",
  "productName",
  "modelName",
  "manufacturer",
  "createdAt",
] as const;
export type SortField = (typeof SORTABLE)[number];

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toListQuery(search: URLSearchParams): ProductListQuery {
  const sort = search.get("sort");
  return {
    keyword: search.get("keyword") || undefined,
    categoryId: search.getAll("categoryId").filter(Boolean),
    isActive: booleanOf(search.get("isActive")),
    serialManaged: booleanOf(search.get("serialManaged")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useProductList(query: ProductListQuery) {
  return useQuery({
    queryKey: productKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/product", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useProduct(id: string, enabled = true) {
  return useQuery({
    queryKey: productKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: enabled && !!id,
  });
}

/** 제품 변경 이력. 바꾼 시각 최신순 고정 (API "제품 변경 이력"). */
export function useProductChanges(id: string, page: number, size: number) {
  return useQuery({
    queryKey: productKeys.changes(id, { page, size }),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/product/{id}/change", {
          params: { path: { id }, query: { page, size } },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}
