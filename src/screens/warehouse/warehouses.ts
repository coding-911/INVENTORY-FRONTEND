import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { warehouseKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, pageOf } from "../common/lists";

export type Warehouse = components["schemas"]["WarehouseResponse"];
export type Location = components["schemas"]["LocationResponse"];
export type LocationType = NonNullable<Location["locationType"]>;
export type WarehouseListQuery = NonNullable<operations["warehouseList"]["parameters"]["query"]>;
export type LocationListQuery = NonNullable<operations["locationList"]["parameters"]["query"]>;

/** S-25 창고·위치 관리 주소. 탭은 주소의 tab(없으면 창고, location이면 위치). */
export const WAREHOUSES_PATH = "/admin/warehouses";

/** 자사 창고 위치는 창고를, 외부 위치는 상대 업체(거래처)를 가리킨다. */
export const LOCATION_TYPES: { value: LocationType; label: string }[] = [
  { value: "INTERNAL", label: "자사 창고" },
  { value: "REPAIR", label: "수리처" },
  { value: "LOAN_OUT", label: "대여처" },
  { value: "CUSTOMER_SITE", label: "고객사 현장" },
];

export function locationTypeLabel(type: LocationType | undefined): string {
  return LOCATION_TYPES.find((t) => t.value === type)?.label ?? "";
}

/** 정렬할 수 있는 항목 (API "창고 목록"·"위치 목록"). 기본은 코드 오름차순. */
export type WarehouseSortField = "warehouseCode" | "warehouseName" | "createdAt";
export type LocationSortField = "locationCode" | "locationName" | "locationType" | "createdAt";

/** 구역·랙·선반을 "A-03-2"처럼 이어 보여 준다. */
export function slotOf(location: Location): string {
  return [location.zone, location.rack, location.shelf].filter(Boolean).join("-");
}

/** 위치가 놓인 곳: 자사 창고면 창고 이름, 외부면 상대 업체 이름. */
export function placeOf(location: Location): string {
  return location.warehouse?.warehouseName ?? location.partner?.partnerName ?? "";
}

function sortOf(search: URLSearchParams) {
  const sort = search.get("sort");
  return sort ? [sort] : undefined;
}

/** 주소의 검색 조건 → 창고 목록 쿼리 (컨벤션 2절). */
export function toWarehouseQuery(search: URLSearchParams): WarehouseListQuery {
  return {
    keyword: search.get("keyword") || undefined,
    isActive: booleanOf(search.get("isActive")),
    ...pageOf(search),
    sort: sortOf(search),
  };
}

/** 주소의 검색 조건 → 위치 목록 쿼리. */
export function toLocationQuery(search: URLSearchParams): LocationListQuery {
  return {
    keyword: search.get("keyword") || undefined,
    warehouseId: search.get("warehouseId") || undefined,
    locationType: search
      .getAll("locationType")
      .filter((t): t is LocationType => LOCATION_TYPES.some((x) => x.value === t)),
    isActive: booleanOf(search.get("isActive")),
    ...pageOf(search),
    sort: sortOf(search),
  };
}

export function useWarehouseList(query: WarehouseListQuery) {
  return useQuery({
    queryKey: warehouseKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/warehouse", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/** 창고는 드물게 바뀌는 기준 정보라 고르기용 조회는 5분 동안 다시 부르지 않는다 (컨벤션 1절). */
const STALE_MS = 5 * 60_000;
const MAX_OPTIONS = 20;

/** 고르기용 창고 목록(코드 순 20개). 나머지는 검색어로 찾는다. isActive가 없으면 사용 중지된 창고도. */
export function useWarehouseOptions(
  { keyword, isActive }: Pick<WarehouseListQuery, "keyword" | "isActive">,
  enabled = true,
) {
  const query: WarehouseListQuery = { keyword, isActive, size: MAX_OPTIONS };
  return useQuery({
    queryKey: warehouseKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/warehouse", { params: { query } })),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 창고 한 건. 주소에 든 창고 id를 이름으로 보일 때 쓴다(고르기 목록 20개에 없을 수 있다). */
export function useWarehouse(id: string | undefined) {
  return useQuery({
    queryKey: warehouseKeys.detail(id ?? ""),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/warehouse/{id}", { params: { path: { id: id! } } })),
    staleTime: STALE_MS,
    enabled: !!id,
  });
}

/** "W-MAIN 본사 창고"처럼 코드와 이름. 사용 중지된 창고는 표시한다. */
export function warehouseLabel(warehouse: Warehouse | null): string {
  if (!warehouse) return "";
  const name = [warehouse.warehouseCode, warehouse.warehouseName].filter(Boolean).join(" ");
  return warehouse.isActive === false ? `${name} (사용 중지)` : name;
}

export function useLocationList(query: LocationListQuery) {
  return useQuery({
    queryKey: warehouseKeys.locationList(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/warehouse/location", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}
