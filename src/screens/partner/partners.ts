import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { partnerKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, pageOf } from "../common/lists";

export type Partner = components["schemas"]["PartnerResponse"];
export type Contact = components["schemas"]["ContactResponse"];
export type PartnerRole = NonNullable<Partner["roles"]>[number];
export type PartnerListQuery = NonNullable<operations["partnerList"]["parameters"]["query"]>;

/** S-26 거래처 목록 주소. 등록은 PARTNER_NEW_PATH, 상세는 PARTNERS_PATH/{id}. */
export const PARTNERS_PATH = "/partners";
export const PARTNER_NEW_PATH = `${PARTNERS_PATH}/new`;

/** 거래처 구분. 수리처·차입처처럼 둘 다 아닌 곳은 구분이 없다. */
export const ROLES: { value: PartnerRole; label: string }[] = [
  { value: "CUSTOMER", label: "고객사" },
  { value: "SUPPLIER", label: "공급사" },
];

export function roleLabels(roles: Partner["roles"]): string {
  return (roles ?? []).map((r) => ROLES.find((x) => x.value === r)?.label ?? r).join(", ");
}

/** 정렬할 수 있는 항목 (API "거래처 목록"). 기본은 partnerName 오름차순. */
export const SORTABLE = ["partnerName", "businessRegNo", "createdAt"] as const;
export type SortField = (typeof SORTABLE)[number];

/** 사업자등록번호는 숫자 10자리로 오고, 화면에는 123-45-67890으로 보여 준다. */
export function formatBizNo(value: string | undefined): string {
  if (!value) return "";
  return /^\d{10}$/.test(value)
    ? `${value.slice(0, 3)}-${value.slice(3, 5)}-${value.slice(5)}`
    : value;
}

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toListQuery(search: URLSearchParams): PartnerListQuery {
  const sort = search.get("sort");
  return {
    keyword: search.get("keyword") || undefined,
    role: search.getAll("role").filter((r): r is PartnerRole => ROLES.some((x) => x.value === r)),
    isActive: booleanOf(search.get("isActive")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function usePartnerList(query: PartnerListQuery) {
  return useQuery({
    queryKey: partnerKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/partner", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/** 담당자 전부가 함께 온다(주 담당자 먼저). */
export function usePartner(id: string, enabled = true) {
  return useQuery({
    queryKey: partnerKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/partner/{id}", { params: { path: { id } } })),
    retry: false,
    enabled,
  });
}
