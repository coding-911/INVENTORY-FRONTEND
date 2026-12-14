import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { categoryKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { booleanOf, pageOf } from "../common/lists";

export type Category = components["schemas"]["CategoryResponse"];

/** S-92 품목군 관리 주소. */
export const CATEGORIES_PATH = "/admin/categories";

export interface CategoryQuery {
  keyword?: string;
  isActive?: boolean;
  page?: number;
  size?: number;
  sort?: string[];
}

/** 정렬할 수 있는 항목 (API "품목군 목록"). 기본은 표시 순서. */
export type CategorySortField = "sortOrder" | "code" | "name";

/** 주소의 검색 조건 → API 쿼리 (S-92, 컨벤션 2절). */
export function toCategoryQuery(search: URLSearchParams): CategoryQuery {
  const sort = search.get("sort");
  return {
    keyword: search.get("keyword") || undefined,
    isActive: booleanOf(search.get("isActive")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

/** 드물게 바뀌는 기준 정보라 화면을 옮겨도 5분 동안은 다시 부르지 않는다 (컨벤션 1절). */
const STALE_MS = 5 * 60_000;

/** 품목군 목록 한 페이지. 기본 표시 순서 순. isActive가 없으면 사용 중인 것과 중지된 것 모두. */
export function useCategoryList(query: CategoryQuery, enabled = true) {
  return useQuery({
    queryKey: categoryKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/product/category", { params: { query } })),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 품목군 한 건. 주소에 든 품목군 id를 이름으로 보일 때 쓴다(목록 첫 페이지에 없을 수 있다). */
export function useCategory(id: string | undefined) {
  return useQuery({
    queryKey: categoryKeys.detail(id ?? ""),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/product/category/{id}", { params: { path: { id: id! } } })),
    staleTime: STALE_MS,
    enabled: !!id,
  });
}

/** 여러 품목군을 id로. 읽은 것만 돌려준다. */
export function useCategoriesById(ids: string[]): Category[] {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: categoryKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/category/{id}", { params: { path: { id } } })),
      staleTime: STALE_MS,
    })),
  })
    .map((q) => q.data)
    .filter((c): c is Category => !!c);
}

export const categoryLabel = (c: Category | undefined) =>
  c ? (c.isActive ? (c.name ?? "") : `${c.name ?? ""} (사용 중지)`) : "";
