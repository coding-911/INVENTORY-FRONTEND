import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { equipmentKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { pageOf, useSearchText, type SearchText } from "../common/lists";
import type { Tone } from "../common/DetailList";
import { transactionTypeLabel } from "../inventory/inventory";

export type Equipment = components["schemas"]["EquipmentResponse"];
export type EquipmentEvent = components["schemas"]["EquipmentEventResponse"];
export type EquipmentQuery = NonNullable<operations["equipmentList"]["parameters"]["query"]>;
export type EquipmentStatus = NonNullable<Equipment["status"]>;

/** S-45 장비 목록, S-46 장비 상세(/{id}), S-85 기준일 전 납품 장비 등록. */
export const EQUIPMENT_PATH = "/equipment";
export const PRE_CUTOVER_PATH = "/admin/pre-cutover-delivery";

/** 처리(원장)가 아닌 장비 이력 유형. 처리 유형은 처리 이력의 이름을 쓴다. */
const EVENT_LABELS: Record<string, string> = {
  SERIAL_CONFIRMED: "시리얼 확인",
  SERIAL_CORRECTED: "시리얼 수정",
  NOTE_CHANGED: "메모 수정",
  PRE_CUTOVER_DELIVERY: "기준일 전 납품 등록",
  DIRECT_DELIVERY: "현장 직납",
  DIRECT_DELIVERY_CANCELLED: "직납 취소",
  FIELD_REPAIR: "현장 수리",
};

export function eventLabel(eventType: string | undefined): string {
  return EVENT_LABELS[eventType ?? ""] ?? transactionTypeLabel(eventType);
}

/** 시리얼 검색어는 3자부터 (API "장비 목록", 시리얼 인덱스가 3글자 조각으로 찾는다). */
export const MIN_SERIAL_SEARCH = 3;

/** 장비 상태 (테이블 정의서 5.1). */
const STATUS_LABELS: Record<EquipmentStatus, string> = {
  IN_STOCK: "정상 재고",
  INSPECTION: "검수 대기",
  DEFECTIVE: "불량",
  IN_REPAIR: "수리 중",
  ISSUED: "출고",
  DELIVERED: "납품 완료",
  TEMP_INSTALLED: "임시 설치",
  LOANED_OUT: "대여 중",
  LOST: "분실",
  REPLACED: "교체됨",
  DISPOSED: "폐기",
  RETURNED_TO_SUPPLIER: "공급사 반품",
  TRANSFERRED_OUT: "타사로 이전·상환됨",
  RECEIPT_CANCELLED: "입고 취소",
};
export const EQUIPMENT_STATUSES = Object.entries(STATUS_LABELS).map(([value, label]) => ({
  value: value as EquipmentStatus,
  label,
}));

export function equipmentStatusLabel(value: string | undefined): string {
  return STATUS_LABELS[value as EquipmentStatus] ?? value ?? "";
}

const STATUS_TONES: Record<EquipmentStatus, Tone> = {
  IN_STOCK: "positive",
  INSPECTION: "active",
  DEFECTIVE: "negative",
  IN_REPAIR: "warning",
  ISSUED: "active",
  DELIVERED: "positive",
  TEMP_INSTALLED: "active",
  LOANED_OUT: "active",
  LOST: "negative",
  REPLACED: "neutral",
  DISPOSED: "neutral",
  RETURNED_TO_SUPPLIER: "neutral",
  TRANSFERRED_OUT: "neutral",
  RECEIPT_CANCELLED: "neutral",
};

export function equipmentStatusTone(value: string | undefined): Tone {
  return STATUS_TONES[value as EquipmentStatus] ?? "neutral";
}

/** 재고 상태 → 그 상태 재고에 있는 장비의 상태. */
export const STATUS_OF_CONDITION: Record<string, EquipmentStatus> = {
  AVAILABLE: "IN_STOCK",
  INSPECTION: "INSPECTION",
  DEFECTIVE: "DEFECTIVE",
  IN_REPAIR: "IN_REPAIR",
};

/** 미확인 시리얼 장비는 시리얼 대신 "미확인"으로 보인다. */
export function serialLabel(serialNo: string | undefined | null): string {
  return serialNo ?? "미확인";
}

/**
 * 목록의 시리얼 검색 칸(주소의 serialNo). 서버는 1~2자를 받지 않는다(시리얼 인덱스가 3글자 조각으로 찾는다). "검색"은 check가
 * 막고, 다른 칸을 바꿔 짧은 글자가 주소에 들어가면 목록은 시리얼을 빼고 찾는다. 두 때 모두 칸에 알린다(tooShort).
 */
export function useSerialSearch(): SearchText & { tooShort: boolean; check: () => boolean } {
  const [search] = useSearchParams();
  const serialNo = useSearchText("serialNo");
  const [refused, setRefused] = useState<string>();
  const value = serialNo.text.trim();
  const short = value !== "" && value.length < MIN_SERIAL_SEARCH;
  return {
    ...serialNo,
    tooShort: short && (value === refused || value === search.get("serialNo")?.trim()),
    check: () => {
      setRefused(value);
      return !short;
    },
  };
}

/** 주소의 검색 조건 → 장비 목록 쿼리. 시리얼 검색어가 3자보다 짧으면 넣지 않는다. */
export function toEquipmentQuery(search: URLSearchParams): EquipmentQuery {
  const serialNo = search.get("serialNo")?.trim();
  const sort = search.get("sort");
  return {
    serialNo: serialNo && serialNo.length >= MIN_SERIAL_SEARCH ? serialNo : undefined,
    status: search.getAll("status").filter((s): s is EquipmentStatus => s in STATUS_LABELS),
    serialStatus: (search.get("serialStatus") as EquipmentQuery["serialStatus"]) || undefined,
    productId: search.get("productId") || undefined,
    locationId: search.get("locationId") || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useEquipmentList(query: EquipmentQuery, enabled = true) {
  return useQuery({
    queryKey: equipmentKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/equipment", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useEquipment(id: string) {
  return useQuery({
    queryKey: equipmentKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/equipment/{id}", { params: { path: { id } } })),
    retry: false,
  });
}
