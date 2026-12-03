import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { categoryKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type Category = components["schemas"]["CategoryResponse"];

/** S-92 품목군 관리 주소. */
export const CATEGORIES_PATH = "/admin/categories";

/**
 * 품목군 목록. 표시 순서 순, 페이지 없음. isActive가 없으면 사용 중인 것과 중지된 것 모두.
 * 드물게 바뀌는 기준 정보라 화면을 옮겨도 다시 부르지 않는다 (컨벤션 1절).
 */
export function useCategories(isActive?: boolean) {
  return useQuery({
    queryKey: categoryKeys.list(isActive),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/product/category", { params: { query: { isActive } } })),
    staleTime: 5 * 60_000,
  });
}
