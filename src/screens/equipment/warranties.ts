import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { warrantyKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { booleanOf, pageOf } from "../common/lists";
import { EQUIPMENT_STATUSES, MIN_SERIAL_SEARCH, type EquipmentStatus } from "./equipment";

export type Warranty = components["schemas"]["WarrantyResponse"];
export type WarrantyChange = components["schemas"]["WarrantyChange"];
export type WarrantyQuery = NonNullable<operations["warrantyList"]["parameters"]["query"]>;
export type WarrantyBasis = NonNullable<components["schemas"]["WarrantyUpdateRequest"]["basis"]>;

/** S-47 보증 목록. 만료 알림(여러 대)을 누르면 만료 30일 안 목록으로 온다. */
export const WARRANTY_PATH = "/warranty";

/** 만료 알림이 보는 기간(#95). */
export const NOTICE_DAYS = 30;
export const EXPIRING_PATH = `${WARRANTY_PATH}?expiringWithinDays=${NOTICE_DAYS}`;

/** 만료 임박 필터에서 고를 수 있는 날수. 서버는 0~366을 받는다. */
export const EXPIRING_CHOICES = [30, 60, 90, 180];

const BASIS_LABELS: Record<WarrantyBasis, string> = {
  DELIVERY: "납품일",
  MANUFACTURER: "제조사 출고일",
  PURCHASE: "구매일",
  MANUAL: "직접 지정",
};
export const WARRANTY_BASES = Object.entries(BASIS_LABELS).map(([value, label]) => ({
  value: value as WarrantyBasis,
  label,
}));
export function basisLabel(value: string | undefined): string {
  return BASIS_LABELS[value as WarrantyBasis] ?? value ?? "";
}

export function warrantyStatusLabel(status: string | undefined): string {
  return status === "CONFIRMED" ? "확인됨" : "미확인";
}

/**
 * 보증 표시 상태. 만료일이 지났으면 만료, 오늘부터 30일 안이면 만료 임박(만료 알림과 같은 기간), 날짜를 모르면
 * 미확인.
 */
export function warrantyState(
  w: Pick<Warranty, "status" | "endDate">,
  today: string,
): { label: string; tone: Tone } {
  if (w.status !== "CONFIRMED" || !w.endDate) return { label: "미확인", tone: "warning" };
  if (w.endDate < today) return { label: "만료", tone: "neutral" };
  if (w.endDate <= addDays(today, NOTICE_DAYS)) return { label: "만료 임박", tone: "negative" };
  return { label: "보증 중", tone: "positive" };
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 주소의 검색 조건 → 보증 목록 쿼리. 시리얼 검색어가 3자보다 짧으면 넣지 않는다. */
export function toWarrantyQuery(search: URLSearchParams): WarrantyQuery {
  const serialNo = search.get("serialNo")?.trim();
  const sort = search.get("sort");
  const status = search.get("status");
  const expiring = Number(search.get("expiringWithinDays"));
  return {
    serialNo: serialNo && serialNo.length >= MIN_SERIAL_SEARCH ? serialNo : undefined,
    status: status === "CONFIRMED" || status === "UNKNOWN" ? status : undefined,
    expiringWithinDays:
      search.get("expiringWithinDays") && expiring >= 0 && expiring <= 366 ? expiring : undefined,
    endDateFrom: search.get("endDateFrom") || undefined,
    endDateTo: search.get("endDateTo") || undefined,
    equipmentStatus: search
      .getAll("equipmentStatus")
      .filter((s): s is EquipmentStatus => EQUIPMENT_STATUSES.some((e) => e.value === s)),
    projectId: search.get("projectId") || undefined,
    inherited: booleanOf(search.get("inherited")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useWarrantyList(query: WarrantyQuery) {
  return useQuery({
    queryKey: warrantyKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/equipment/warranty", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useWarranty(equipmentId: string) {
  return useQuery({
    queryKey: warrantyKeys.detail(equipmentId),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/equipment/{id}/warranty", {
          params: { path: { id: equipmentId } },
        }),
      ),
    retry: false,
  });
}
