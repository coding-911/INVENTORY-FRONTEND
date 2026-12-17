import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { bundleKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, formatQuantity, pageOf } from "../common/lists";

export type Bundle = components["schemas"]["BundleResponse"];
export type BundleComponent = components["schemas"]["Component"];
export type BundleListQuery = NonNullable<operations["bundleList"]["parameters"]["query"]>;

/** S-23 구성 묶음 목록. 만들기는 BUNDLE_NEW_PATH(S-24), 상세는 BUNDLES_PATH/{id}(S-24). */
export const BUNDLES_PATH = "/bundles";
export const BUNDLE_NEW_PATH = `${BUNDLES_PATH}/new`;
export const bundlePath = (id: string) => `${BUNDLES_PATH}/${id}`;

/** 정렬할 수 있는 항목 (API "구성 묶음 목록"). 기본은 묶음 코드 오름차순. */
export const BUNDLE_SORTABLE = ["bundleCode", "bundleName"] as const;
export type BundleSortField = (typeof BUNDLE_SORTABLE)[number];

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toBundleQuery(search: URLSearchParams): BundleListQuery {
  const sort = search.get("sort");
  return {
    keyword: search.get("keyword") || undefined,
    productId: search.get("productId") || undefined,
    isActive: booleanOf(search.get("isActive")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useBundleList(query: BundleListQuery, enabled = true) {
  return useQuery({
    queryKey: bundleKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/product/bundle", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useBundle(id: string, enabled = true) {
  return useQuery({
    queryKey: bundleKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/product/bundle/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: enabled && !!id,
  });
}

/** "GXE3 GXE3 10kVA 세트"처럼 묶음 코드와 이름. */
export function bundleLabel(
  bundle: { bundleCode?: string; bundleName?: string } | undefined | null,
) {
  return bundle ? `${bundle.bundleCode ?? ""} ${bundle.bundleName ?? ""}`.trim() : "";
}

/** "UPS ×1 · 배터리 ×4"처럼 구성품을 펼쳐 보인다. */
export function componentsLabel(components: BundleComponent[] | undefined): string {
  return (components ?? [])
    .map(
      (c) =>
        `${c.product?.productName ?? c.product?.itemCode ?? ""} ×${formatQuantity(c.quantityPerSet)}`,
    )
    .join(" · ");
}
