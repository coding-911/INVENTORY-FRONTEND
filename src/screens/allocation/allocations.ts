import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { allocationKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { formatQuantity, pageOf } from "../common/lists";
import { LOANS_PATH } from "../loan/loans";
import { projectLabel, PROJECTS_PATH } from "../project/projects";

export type Allocation = components["schemas"]["AllocationResponse"];
export type AllocationEvent = components["schemas"]["AllocationEventResponse"];
export type AvailableAllocation = components["schemas"]["AvailableAllocationResponse"];
export type AvailableOwner = components["schemas"]["AvailableOwnerResponse"];
export type AvailableEquipment = components["schemas"]["AvailableEquipmentResponse"];
export type PlannedCandidate = components["schemas"]["PlannedCandidateResponse"];
export type TradeLineRef = components["schemas"]["TradeLineRef"];
export type AllocationSummary = components["schemas"]["AllocationSummary"];
export type AllocationListQuery = NonNullable<operations["allocationList"]["parameters"]["query"]>;
export type AllocationStatus = NonNullable<Allocation["status"]>;
export type AllocationSource = NonNullable<Allocation["sourceType"]>;
type EventAction = NonNullable<AllocationEvent["action"]>;

export const ALLOCATIONS_PATH = "/allocations";
export const ALLOCATION_NEW_PATH = "/allocations/new";

export const ALLOCATION_STATUSES: { value: AllocationStatus; label: string }[] = [
  { value: "ACTIVE", label: "활성" },
  { value: "CONSUMED", label: "소진·전환됨" },
  { value: "RELEASED", label: "해제" },
];

/** 보유 재고 배정, 검수 대기로 받은 예정 배정, 아직 받지 않은 발주 예정 배정 (규칙 #88). */
export const ALLOCATION_SOURCES: { value: AllocationSource; label: string }[] = [
  { value: "STOCK", label: "보유 재고" },
  { value: "RECEIVED", label: "검수 대기" },
  { value: "PLANNED", label: "발주 예정" },
];

const EVENT_ACTIONS: Record<EventAction, string> = {
  ALLOCATE: "배정",
  CHANGE: "수량 바꿈",
  RELEASE: "해제",
  CONSUME: "출고 소진",
  CONVERT: "전환",
  MOVE_OUT: "옮김",
  MOVE_IN: "옮겨 옴",
};

function labelOf<T extends string>(list: { value: T; label: string }[], value?: string): string {
  return list.find((x) => x.value === value)?.label ?? value ?? "";
}

export const allocationStatusLabel = (v?: string) => labelOf(ALLOCATION_STATUSES, v);
export const allocationStatusTone = (v?: string): Tone =>
  v === "ACTIVE" ? "active" : v === "CONSUMED" ? "positive" : "neutral";
export const allocationSourceLabel = (v?: string) => labelOf(ALLOCATION_SOURCES, v);

/**
 * 보유 재고 배정은 출고로 소진되고, 검수 대기·발주 예정 배정은 입고·검수로 전환되어 줄어든다(규칙 #88).
 * 서버는 둘 다 consumedQuantity·CONSUMED로 주니 화면 말을 출처로 고른다.
 */
const converts = (sourceType?: string) => sourceType === "RECEIVED" || sourceType === "PLANNED";
export const usedWord = (sourceType?: string) => (converts(sourceType) ? "전환" : "소진");
export const allocationStatusText = (a: { status?: string; sourceType?: string }) =>
  a.status === "CONSUMED"
    ? converts(a.sourceType)
      ? "전환됨"
      : "소진"
    : allocationStatusLabel(a.status);

const STAGE: Record<AllocationSource, number> = { PLANNED: 0, RECEIVED: 1, STOCK: 2 };

/** 옮김·전환 이력이 상대 배정으로 나간 것인지. 전환은 출처 단계(발주 예정 → 검수 대기 → 보유)로 가린다. */
export function eventGoesOut(e: AllocationEvent, sourceType?: AllocationSource): boolean {
  if (e.action === "MOVE_OUT") return true;
  const related = e.relatedAllocation?.sourceType;
  return e.action === "CONVERT" && !!related && !!sourceType && STAGE[related] > STAGE[sourceType];
}
export const eventActionLabel = (v?: string) => (v && EVENT_ACTIONS[v as EventAction]) ?? v ?? "";

/** 이력 수량. 수량 바꿈은 늘린 수량에 +를 붙인다(줄인 수량은 서버가 음수로 준다). */
export function eventQuantity(e: AllocationEvent): string {
  const q = e.quantity ?? 0;
  return `${e.action === "CHANGE" && q > 0 ? "+" : ""}${formatQuantity(q)}`;
}

/** 정렬할 수 있는 항목 (API "배정 목록"). 기본은 createdAt 내림차순. */
export const ALLOCATION_SORTABLE = ["createdAt", "itemCode", "projectCode"] as const;

/** 상태 조건이 없으면 서버가 활성만 준다. 화면도 활성을 고른 것으로 보여 준다. */
export const DEFAULT_STATUSES: AllocationStatus[] = ["ACTIVE"];

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toAllocationQuery(search: URLSearchParams): AllocationListQuery {
  const sort = search.get("sort");
  const status = search
    .getAll("status")
    .filter((v): v is AllocationStatus => ALLOCATION_STATUSES.some((s) => s.value === v));
  const source = search.get("sourceType");
  return {
    projectId: search.get("projectId") || undefined,
    loanDocumentId: search.get("loanDocumentId") || undefined,
    productId: search.get("productId") || undefined,
    sourceType: ALLOCATION_SOURCES.find((s) => s.value === source)?.value,
    status: status.length ? status : DEFAULT_STATUSES,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

type Target = Allocation["target"];

/** 배정 대상 이름: 프로젝트, 또는 "차입 상환 LN-…"(① 현물로 갚을 차입, 원장 규칙 13.5). */
export function targetLabel(target?: Target): string {
  return target?.type === "LOAN_REPAY"
    ? `차입 상환 ${target.loanDocument?.loanNo ?? ""}`.trim()
    : projectLabel(target?.project);
}

/** 배정 대상 화면: 프로젝트 상세 또는 대차 문서 상세(S-72). */
export function targetPath(target?: Target): string {
  return target?.type === "LOAN_REPAY"
    ? `${LOANS_PATH}/${target.loanDocument?.id}`
    : `${PROJECTS_PATH}/${target?.project?.id}`;
}

export function allocationPath(id: string): string {
  return `${ALLOCATIONS_PATH}/${id}`;
}

export function useAllocationList(query: AllocationListQuery, enabled = true) {
  return useQuery({
    queryKey: allocationKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/allocation", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 이력(events)이 함께 온다. */
export function useAllocation(id: string) {
  return useQuery({
    queryKey: allocationKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/allocation/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: !!id,
  });
}

/** 제품의 소유별 배정 가능 수량(자사 창고 정상 재고 − 활성 배정). */
export function useAvailable(productId: string | undefined) {
  return useQuery({
    queryKey: allocationKeys.available(productId ?? ""),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/allocation/available", {
          params: { query: { productId: productId! } },
        }),
      ),
    enabled: !!productId,
  });
}

/**
 * 배정할 수 있는 장비(자사 창고 정상 재고, 활성 배정 없음) 한 페이지. 위치 코드·시리얼 순.
 * serialNo는 3자 이상일 때만 보낸다(서버는 1~2자면 400).
 */
export function useAvailableEquipment(
  productId: string | undefined,
  params: { ownerType?: "OWN" | "THIRD_PARTY"; serialNo?: string; page?: number; size?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: allocationKeys.availableEquipment(productId ?? "", params),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/allocation/available/equipment", {
          params: { query: { productId: productId!, ...params } },
        }),
      ),
    enabled: enabled && !!productId,
  });
}

/** 소유 하나를 가리키는 값. 자사는 "OWN:", 타사는 "THIRD_PARTY:거래처 id". */
export function ownerKey(owner: { ownerType?: string; ownerPartner?: { id?: string } }): string {
  return `${owner.ownerType ?? ""}:${owner.ownerPartner?.id ?? ""}`;
}

/** 더 예정 배정할 수 있는 수량 = 발주 잔량 − 활성 예정 배정. */
export function plannableQuantity(c: PlannedCandidate): number {
  return Math.max(0, (c.remainingQuantity ?? 0) - (c.plannedAllocated ?? 0));
}

/** 발주 품목: "PO-001 · 2번". */
export function tradeLineLabel(line?: TradeLineRef): string {
  return line ? `${line.documentNo ?? ""} · ${line.lineNo ?? ""}번` : "";
}
