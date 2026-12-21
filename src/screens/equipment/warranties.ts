import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { warrantyKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { booleanOf, pageOf } from "../common/lists";
import {
  AT_CUSTOMER,
  EQUIPMENT_STATUSES,
  MIN_SERIAL_SEARCH,
  type EquipmentStatus,
} from "./equipment";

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
 * 보증을 가진 장비. 장비를 아는 화면은 넘긴다. status는 장비 상태, replacedBy는 이 장비를 대신한 장비의 시리얼(모르면 "")이고
 * 대신한 장비가 없으면 넘기지 않는다. 장비 응답에서는 {@link warrantyHolder}로 만든다.
 */
export interface WarrantyHolder {
  status?: string;
  replacedBy?: string;
}

/** 장비 응답(장비 목록·상세, 보증 목록의 equipment)의 상태와 대신한 장비로 만든 {@link WarrantyHolder}. */
export function warrantyHolder(
  e: { status?: string; replacedByEquipmentId?: string; replacedBySerialNo?: string } | undefined,
): WarrantyHolder {
  return {
    status: e?.status,
    replacedBy: e?.replacedByEquipmentId ? (e.replacedBySerialNo ?? "") : undefined,
  };
}

/**
 * 교체로 보증을 다른 장비에 넘긴 채인지. 교체로 회수한 장비를 다시 납품해 지금 고객에게 있으면 대신한 장비가 남아 있어도
 * 넘긴 것으로 보지 않는다(서버가 다시 납품할 때 넘긴 보증을 끊어 미확인으로 두므로, 보이는 보증은 그 고객에게 간 장비의 것이다). 장비 상세·보증 목록·거래처 상세가 이 판정 하나를 쓴다.
 */
export function warrantyPassedOn(holder: WarrantyHolder | undefined): boolean {
  if (!holder || AT_CUSTOMER.includes(holder.status ?? "")) return false;
  return holder.replacedBy !== undefined || holder.status === "REPLACED";
}

/** 보증을 다른 장비가 이어받았으면(교체) "SN-B가 이어받음". */
function inheritedLabel(holder: WarrantyHolder | undefined): string | undefined {
  if (!warrantyPassedOn(holder)) return undefined;
  return `${holder?.replacedBy || "새 장비"}가 이어받음`;
}

/** 교체로 보증을 넘겼거나 고객에게 없는 장비(재고·폐기 등)면 그 사실. 고객에게 있거나 장비를 모르면 없다. */
function awayLabel(holder: WarrantyHolder | undefined): string | undefined {
  const inherited = inheritedLabel(holder);
  if (inherited) return inherited;
  return holder && !AT_CUSTOMER.includes(holder.status ?? "") ? "고객에게 없음" : undefined;
}

/**
 * 보증 표시 상태. 만료일이 지났으면 만료, 오늘부터 30일 안이면 만료 임박(만료 알림과 같은 기간), 날짜를 모르면
 * 미확인. 장비(holder)를 주면 보증을 다른 장비가 이어받은(교체, 지금 고객에게 있으면 아님) 장비는 그 사실만 보인다. 고객에게 없는 장비(재고·폐기
 * 등)는 보증 중·만료 임박 대신 회색 "고객에게 없음"이다(만료 임박 경고를 내지 않는다). 미확인·만료는 보증 기록의
 * 사실이라 그대로 보인다(보증 목록의 보증 필터와 칩이 맞는다).
 */
export function warrantyState(
  w: Pick<Warranty, "status" | "endDate">,
  today: string,
  holder?: WarrantyHolder,
): { label: string; tone: Tone } {
  const inherited = inheritedLabel(holder);
  if (inherited) return { label: inherited, tone: "neutral" };
  if (w.status !== "CONFIRMED" || !w.endDate) return { label: "미확인", tone: "warning" };
  if (w.endDate < today) return { label: "만료", tone: "neutral" };
  const away = awayLabel(holder);
  if (away) return { label: away, tone: "neutral" };
  if (w.endDate <= addDays(today, NOTICE_DAYS)) return { label: "만료 임박", tone: "negative" };
  return { label: "보증 중", tone: "positive" };
}

/**
 * 장비 상세 머리 보조 줄의 보증 한 마디. "보증 중 ~2027-03-03(445일 남음)", "만료 2025-03-03", "보증 미확인", 고객에게
 * 없거나 이어받았으면 "보증 ~2027-03-03 · 고객에게 없음".
 */
export function warrantyBrief(
  w: Pick<Warranty, "status" | "endDate"> | undefined,
  today: string,
  holder: WarrantyHolder,
): string {
  const summary = w ?? {};
  const known = summary.status === "CONFIRMED" && !!summary.endDate;
  const away = awayLabel(holder);
  if (away) return `${known ? `보증 ~${summary.endDate}` : "보증 미확인"} · ${away}`;
  const state = warrantyState(summary, today, holder);
  if (!known) return "보증 미확인";
  if (state.label === "만료") return `보증 만료 ${summary.endDate}`;
  return `${state.label} ~${summary.endDate}(${daysBetween(today, summary.endDate!)}일 남음)`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** from부터 to까지의 날수(같은 날이면 0). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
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
    deliveredPartnerId: search.get("deliveredPartnerId") || undefined,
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
