import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { deliveryKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { formatQuantity, pageOf } from "../common/lists";
import type { PageTab } from "../common/menu";
import { ISSUE_PATH } from "../inventory/inventory";

export type Delivery = components["schemas"]["DeliveryResponse"];
export type DeliveryLine = components["schemas"]["DeliveryLineResponse"];
export type DeliverySummaryLine = components["schemas"]["DeliverySummaryLine"];
export type DeliveryListQuery = NonNullable<operations["deliveryList"]["parameters"]["query"]>;
export type DeliveryRoute = NonNullable<Delivery["route"]>;
export type DeliveryStatus = NonNullable<Delivery["status"]>;

/** S-62 납품 현황(/{id}는 회차 상세), S-61 현장 직납, S-63 구성 묶음 납품. */
export const DELIVERIES_PATH = "/deliveries";
export const DIRECT_DELIVERY_PATH = "/stock/direct-delivery";
export const BUNDLE_ISSUE_PATH = "/stock/bundle-issue";
export const deliveryPath = (id: string) => `${DELIVERIES_PATH}/${id}`;

/** 출고 화면의 탭: 창고 출고 S-60 | 구성 묶음 S-63 | 현장 직납 S-61. */
export const ISSUE_TABS: PageTab[] = [
  { label: "창고 출고", to: ISSUE_PATH },
  { label: "구성 묶음", to: BUNDLE_ISSUE_PATH },
  { label: "현장 직납", to: DIRECT_DELIVERY_PATH },
];

export const DELIVERY_ROUTES: { value: DeliveryRoute; label: string }[] = [
  { value: "WAREHOUSE", label: "창고 출고" },
  { value: "DIRECT", label: "현장 직납" },
];

/** 작성 중(DRAFT)은 아직 만드는 곳이 없어 필터에 두지 않는다. */
export const DELIVERY_STATUSES: { value: DeliveryStatus; label: string }[] = [
  { value: "POSTED", label: "납품" },
  { value: "CANCELLED", label: "취소" },
];

function labelOf<T extends string>(list: { value: T; label: string }[], value?: string): string {
  return list.find((x) => x.value === value)?.label ?? value ?? "";
}

export const deliveryRouteLabel = (v?: string) => labelOf(DELIVERY_ROUTES, v);

/** 구성 묶음 납품이면 "GXE3 ×2"처럼 묶음 코드와 세트 수(S-63). */
export function deliveryBundleLabel(d: Delivery): string | undefined {
  return d.bundle ? `${d.bundle.bundleCode} ×${formatQuantity(d.bundleSetQuantity)}` : undefined;
}
export const deliveryStatusLabel = (v?: string) =>
  v === "DRAFT" ? "작성 중" : labelOf(DELIVERY_STATUSES, v);
export const deliveryStatusTone = (v?: string): Tone =>
  v === "POSTED" ? "positive" : v === "CANCELLED" ? "negative" : "active";

/** 정렬할 수 있는 항목 (API "납품 현황"). 기본은 납품일 최신순. */
export const DELIVERY_SORTABLE = ["deliveryDate", "deliveryNo"] as const;

/** 상태 조건이 없으면 서버가 납품(POSTED)만 준다. 화면도 그것을 고른 것으로 보인다. */
export const DEFAULT_DELIVERY_STATUSES: DeliveryStatus[] = ["POSTED"];

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toDeliveryQuery(search: URLSearchParams): DeliveryListQuery {
  const sort = search.get("sort");
  const route = search.get("route");
  const status = search
    .getAll("status")
    .filter((v): v is DeliveryStatus => DELIVERY_STATUSES.some((s) => s.value === v));
  return {
    projectId: search.get("projectId") || undefined,
    salesDocumentId: search.get("salesDocumentId") || undefined,
    purchaseDocumentId: search.get("purchaseDocumentId") || undefined,
    productId: search.get("productId") || undefined,
    customerId: search.get("customerId") || undefined,
    route: DELIVERY_ROUTES.find((r) => r.value === route)?.value,
    status: status.length ? status : DEFAULT_DELIVERY_STATUSES,
    deliveryDateFrom: search.get("deliveryDateFrom") || undefined,
    deliveryDateTo: search.get("deliveryDateTo") || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useDeliveryList(query: DeliveryListQuery, enabled = true) {
  return useQuery({
    queryKey: deliveryKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/delivery", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 줄과 반품 기록이 함께 온다. */
export function useDelivery(id: string) {
  return useQuery({
    queryKey: deliveryKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/delivery/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: !!id,
  });
}

/** 회차의 품목을 한 줄로: "UPS 3kVA 외 2" (같은 제품 여러 줄은 하나로 센다). */
export function deliveryItemsLabel(lines: DeliveryLine[] | undefined): string {
  const names = [...new Set((lines ?? []).map((l) => l.product?.productName ?? ""))];
  if (names.length === 0) return "";
  return names.length === 1 ? names[0]! : `${names[0]} 외 ${names.length - 1}`;
}

export const deliveryQuantity = (lines: DeliveryLine[] | undefined) =>
  (lines ?? []).reduce((sum, l) => sum + (l.quantity ?? 0), 0);

/** 회차 줄에서 고객이 돌려준 수량의 합. 진행표의 "납품"은 보낸 수량에서 이것을 뺀다. */
export const deliveryReturned = (lines: DeliveryLine[] | undefined) =>
  (lines ?? []).reduce((sum, l) => sum + (l.returnedQuantity ?? 0), 0);
