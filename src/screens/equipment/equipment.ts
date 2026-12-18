import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { equipmentKeys, warehouseKeys } from "../../api/invalidation";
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

/** 장비 상태의 뜻(상태 칩의 description). 전이는 재고 원장 처리 규칙 6절. */
const STATUS_HELP: Record<EquipmentStatus, string> = {
  IN_STOCK: "창고에 있고 쓸 수 있는 장비입니다. 배정하고 출고할 수 있습니다.",
  INSPECTION:
    "입고·반품·수리로 들어와 아직 검수 판정 전인 장비입니다. 정상으로 판정해야 출고할 수 있습니다.",
  DEFECTIVE: "불량으로 판정된 장비입니다. 수리 보내기·공급사 반품·폐기를 할 수 있습니다.",
  IN_REPAIR: "수리처에 보낸 장비입니다. 수리 받기로 돌아오면 검수 대기가 됩니다.",
  ISSUED: "창고에서 출고했고 아직 납품 완료가 아닌 장비입니다.",
  DELIVERED: "고객에게 납품한 장비입니다.",
  TEMP_INSTALLED: "정산 전에 고객 현장에 임시로 설치한 장비입니다(빌린 장비 포함).",
  LOANED_OUT: "다른 업체에 빌려준 장비입니다. 회수하면 검수 대기가 됩니다.",
  LOST: "실사에서 실물이 없어 장부에서 뺀 장비입니다. 나중에 찾으면 실사 조정으로 되살립니다.",
  REPLACED: "수리처가 다른 시리얼로 바꿔 보내 끝난 장비입니다. 보증은 새 장비가 이어받습니다.",
  DISPOSED: "폐기해 끝난 장비입니다.",
  RETURNED_TO_SUPPLIER: "공급사에 반품해 끝난 장비입니다.",
  TRANSFERRED_OUT: "빌려준 장비를 그 업체로 넘기거나 빌린 장비를 돌려줘 끝난 장비입니다.",
  RECEIPT_CANCELLED: "입고나 직납을 취소해 없던 것이 된 장비입니다.",
};

export function equipmentStatusHelp(value: string | undefined): string | undefined {
  return STATUS_HELP[value as EquipmentStatus];
}

/** 고객에게 나가 있는 장비 상태. 현장 수리를 기록하고, 보증 만료 임박을 알린다(만료 알림과 같은 범위). */
export const AT_CUSTOMER: readonly string[] = ["DELIVERED", "TEMP_INSTALLED"];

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
    deliveredPartnerId: search.get("deliveredPartnerId") || undefined,
    projectId: search.get("projectId") || undefined,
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
    enabled: !!id,
  });
}

/**
 * 고객에게 납품한 날: 납품 완료가 된 마지막 이력의 날짜. 처리 취소로 되돌린 출고와 취소한 직납은 빼고, 납품한 적이 없으면
 * undefined. 이력은 처리 날짜순이다.
 */
export function deliveredDateOf(events: EquipmentEvent[] | undefined): string | undefined {
  let last: EquipmentEvent | undefined;
  for (const event of events ?? []) {
    if (event.toStatus === "DELIVERED" && !event.transaction?.reversed) last = event;
    else if (
      event.eventType === "DIRECT_DELIVERY_CANCELLED" &&
      !!last?.source?.id &&
      last.source.id === event.source?.id
    ) {
      last = undefined;
    }
  }
  return last?.businessDate;
}

/** 고객에게 납품한 적이 있는지(납품 완료가 된 이력). 있으면 시리얼 수정에 RECORD_CORRECT가 필요하다(INV-61). */
export function everDelivered(events: EquipmentEvent[] | undefined): boolean {
  return (events ?? []).some((event) => event.toStatus === "DELIVERED");
}

/** 주소의 위치 id로 필터 칸에 보일 위치. 위치를 고치면 위치 목록과 함께 지운다(afterLocationChange). */
export function useLocationOf(id: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKeys.locations, "detail", id ?? ""],
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/warehouse/location/{id}", { params: { path: { id: id! } } })),
    retry: false,
    enabled: !!id,
  });
}
