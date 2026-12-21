import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { allocationKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";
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

/** 검수 대기·발주 예정 배정은 수량을 줄이기만 한다(늘리려면 새로 배정한다). 보유 재고 배정만 늘릴 수 있다. */
export const onlyShrinks = converts;

type StatusSubject = { status?: string; sourceType?: string; events?: AllocationEvent[] };

/** 남은 수량을 모두 다른 대상으로 옮겨 끝났는지. 서버 상태는 해제지만 마지막 이력이 옮김이다(AL10). */
const movedOut = (a: StatusSubject) =>
  a.status !== "ACTIVE" && a.events?.at(-1)?.action === "MOVE_OUT";

/** 상태 칩 글자. 상세는 이력을 알아 옮겨서 끝난 배정을 "옮김"으로 보인다. 목록은 이력이 없어 서버 상태대로다. */
export const allocationStatusText = (a: StatusSubject) =>
  movedOut(a)
    ? "옮김"
    : a.status === "CONSUMED"
      ? converts(a.sourceType)
        ? "전환됨"
        : "소진"
      : allocationStatusLabel(a.status);

/**
 * 상태 칩의 뜻(StatusChip.description). 목록은 이력(events)이 없어 "해제"가 푼 것인지 옮겨서 끝난 것인지 모르므로 둘 다
 * 말한다.
 */
export function allocationStatusHelp(a: StatusSubject): string {
  if (movedOut(a)) return "남은 수량을 모두 다른 대상으로 옮겨 끝난 배정입니다.";
  if (a.status === "CONSUMED")
    return converts(a.sourceType) ? GLOSSARY.convert : "출고해 배정한 수량을 모두 쓴 배정입니다.";
  if (a.status === "RELEASED")
    return a.events
      ? "남은 수량을 풀어 끝난 배정입니다. 다시 쓰려면 새로 배정합니다."
      : "남은 수량을 풀었거나 다른 대상으로 모두 옮겨 끝난 배정입니다. 다시 쓰려면 새로 배정합니다.";
  return "남은 수량이 이 대상 몫으로 잡혀 있습니다.";
}

/** 출처의 뜻(배정 상세 "출처" 칸의 hint). */
const SOURCE_HELP: Record<AllocationSource, string> = {
  STOCK: "자사 창고의 정상 재고에서 잡은 배정입니다. 출고하면 그만큼 소진됩니다.",
  RECEIVED:
    "검수 대기 재고에서 잡은 배정입니다. 검수에서 정상으로 판정하면 보유 재고 배정으로 전환됩니다.",
  PLANNED: GLOSSARY.planned,
};
export const allocationSourceHelp = (v?: string): string | undefined =>
  SOURCE_HELP[v as AllocationSource];

const STAGE: Record<AllocationSource, number> = { PLANNED: 0, RECEIVED: 1, STOCK: 2 };

/** 옮김·전환 이력이 상대 배정으로 나간 것인지. 전환은 출처 단계(발주 예정 → 검수 대기 → 보유)로 가린다. */
export function eventGoesOut(e: AllocationEvent, sourceType?: AllocationSource): boolean {
  if (e.action === "MOVE_OUT") return true;
  const related = e.relatedAllocation?.sourceType;
  return e.action === "CONVERT" && !!related && !!sourceType && STAGE[related] > STAGE[sourceType];
}
export const eventActionLabel = (v?: string) => (v && EVENT_ACTIONS[v as EventAction]) ?? v ?? "";

/**
 * 처리 취소로 되돌린 소진·전환 이력(서버는 음수로 준다). transaction은 취소된 원래 처리다(그 처리 상세에 취소 처리 링크가
 * 있다).
 */
export const eventReverted = (e: AllocationEvent) =>
  (e.action === "CONSUME" || e.action === "CONVERT") && (e.quantity ?? 0) < 0;

/** 이력 수량. 수량 바꿈은 늘린 수량에 +를 붙인다(줄인 수량은 서버가 음수로 준다). 되돌림은 되돌린 수량이다. */
export function eventQuantity(e: AllocationEvent): string {
  const q = e.quantity ?? 0;
  if (eventReverted(e)) return formatQuantity(-q);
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
