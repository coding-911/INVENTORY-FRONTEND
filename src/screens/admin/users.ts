import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { userKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";

export type User = components["schemas"]["UserResponse"];
export type Role = components["schemas"]["RoleResponse"];
export type UserListQuery = NonNullable<operations["userList"]["parameters"]["query"]>;

/** S-91 사용자 목록 주소. 상세는 USERS_PATH/{id}. */
export const USERS_PATH = "/admin/users";

/** 정렬할 수 있는 항목 (API "사용자 목록"). 기본은 loginId 오름차순. */
export const SORTABLE = ["loginId", "name", "lastLoginAt", "createdAt"] as const;
export type SortField = (typeof SORTABLE)[number];

export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [DEFAULT_PAGE_SIZE, 100, 200];

/** 주소의 검색 조건 → API 쿼리. 주소에는 검색 조건만 담는다 (컨벤션 2절). */
export function toListQuery(search: URLSearchParams): UserListQuery {
  const isActive = search.get("isActive");
  const sort = search.get("sort");
  const size = Number(search.get("size"));
  return {
    keyword: search.get("keyword") || undefined,
    role: search.getAll("role").filter(Boolean),
    isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
    page: Math.max(1, Number(search.get("page")) || 1),
    size: PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE,
    sort: sort ? [sort] : undefined,
  };
}

export function useUserList(query: UserListQuery) {
  return useQuery({
    queryKey: userKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/user", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useUser(id: string) {
  return useQuery({
    queryKey: userKeys.detail(id),
    queryFn: async () => unwrap(await api.GET("/api/v1/user/{id}", { params: { path: { id } } })),
    retry: false,
  });
}

/** 역할 목록. 바뀌는 일이 드물어 화면을 옮겨도 다시 부르지 않는다. */
export function useRoles() {
  return useQuery({
    queryKey: userKeys.roles,
    queryFn: async () => unwrap(await api.GET("/api/v1/user/role")),
    staleTime: 5 * 60_000,
  });
}

const dateTime = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" });

export function formatDateTime(value: string | undefined): string {
  return value ? dateTime.format(new Date(value)) : "—";
}
