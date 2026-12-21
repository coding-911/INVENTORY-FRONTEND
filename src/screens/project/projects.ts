import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { comparisonKeys, projectKeys, tradeDocumentKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { booleanOf, formatQuantity, pageOf } from "../common/lists";
import type { Tone } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";

export type Project = components["schemas"]["ProjectResponse"];
export type ProjectProgress = components["schemas"]["ProjectProgressResponse"];
export type ProgressItem = components["schemas"]["ProgressItem"];
export type ProgressState = NonNullable<ProgressItem["state"]>;
export type ProjectStatus = NonNullable<Project["status"]>;
export type ProjectListQuery = NonNullable<operations["projectList"]["parameters"]["query"]>;
export type TradeDocument = components["schemas"]["TradeDocumentResponse"];
export type TradeLine = components["schemas"]["TradeLineResponse"];
export type TradeType = NonNullable<TradeDocument["tradeType"]>;
export type TradeDocumentStatus = NonNullable<TradeDocument["status"]>;
export type TradeRoute = NonNullable<TradeLine["route"]>;
export type TradeDocumentListQuery = NonNullable<
  operations["tradeDocumentList"]["parameters"]["query"]
>;
export type Comparison = components["schemas"]["PurchaseSalesComparisonResponse"];
export type ComparisonItem = components["schemas"]["ComparisonItemResponse"];
export type ComparisonLine = components["schemas"]["ComparisonLineResponse"];
export type ComparisonResult = NonNullable<ComparisonItem["result"]>;
export type ComparisonQuery = NonNullable<
  operations["purchaseSalesComparisonCompare"]["parameters"]["query"]
>;

/** S-30 프로젝트 목록 주소. 상세는 PROJECTS_PATH/{id}, 매입·매출 비교(S-35)는 comparisonPath. */
export const PROJECTS_PATH = "/projects";
/** S-32 거래 문서 목록 주소. 등록은 TRADE_DOCUMENT_NEW_PATH, 상세는 /{id}, 수정은 /{id}/edit. */
export const TRADE_DOCUMENTS_PATH = "/trade-documents";
export const TRADE_DOCUMENT_NEW_PATH = `${TRADE_DOCUMENTS_PATH}/new`;
/** S-96 삭제된 문서 주소. 대차 문서는 대차 묶음에서 더한다. */
export const DELETED_DOCUMENTS_PATH = "/deleted-documents";

export const comparisonPath = (projectId: string) => `${PROJECTS_PATH}/${projectId}/comparison`;

export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "ACTIVE", label: "진행 중" },
  { value: "COMPLETED", label: "완료" },
  { value: "CANCELLED", label: "취소" },
];

export const TRADE_TYPES: { value: TradeType; label: string }[] = [
  { value: "PURCHASE", label: "발주서" },
  { value: "SALES", label: "매출서" },
  { value: "PRE_ORDER", label: "선발주" },
];

/** 입고하는 문서 구분: 발주서·선발주. */
export const PURCHASE_SIDE: TradeType[] = ["PURCHASE", "PRE_ORDER"];

export const DOCUMENT_STATUSES: { value: TradeDocumentStatus; label: string }[] = [
  { value: "DRAFT", label: "작성 중" },
  { value: "CONFIRMED", label: "확정" },
  { value: "COMPLETED", label: "완료" },
  { value: "CANCELLED", label: "취소" },
];

export const ROUTES: { value: TradeRoute; label: string }[] = [
  { value: "WAREHOUSE", label: "창고 경유" },
  { value: "DIRECT", label: "현장 직납" },
];

/** 상태·구분·경로의 뜻 (도움말, conventions 5절). 선발주는 원장 규칙 #64. */
export const PROJECT_STATUS_HELP: Record<ProjectStatus, string> = {
  ACTIVE: "진행 중인 프로젝트입니다. 거래 문서를 넣을 수 있습니다.",
  COMPLETED: "끝난 프로젝트입니다. 모든 문서가 완료·취소됐을 때 완료할 수 있습니다.",
  CANCELLED: "진행하지 않은 프로젝트입니다. 모든 문서가 취소됐을 때 취소할 수 있습니다.",
};

export const DOCUMENT_STATUS_HELP: Record<TradeDocumentStatus, string> = {
  DRAFT: "아직 확정하지 않은 문서입니다. 입고·출고에 쓸 수 없고 진행표 숫자에 넣지 않습니다.",
  CONFIRMED: "확정한 문서입니다. 입고·출고·직납에 쓸 수 있습니다.",
  COMPLETED: "모든 품목을 처리했거나 잔량을 마감한 문서입니다.",
  CANCELLED: "취소한 문서입니다. 처리에 쓸 수 없고 기록으로만 남습니다.",
};

export const TRADE_TYPE_HELP: Record<TradeType, string> = {
  PURCHASE: "공급사에 내는 발주입니다. 창고로 입고하거나 현장으로 직납받습니다.",
  SALES: "고객에게 파는 문서입니다. 창고에서 출고하거나 현장으로 직납합니다.",
  PRE_ORDER:
    "고객 주문이 확정되기 전에 공급사에 먼저 내는 발주입니다. 입고·잔량·마감은 발주서와 같고, 고객이 정해지면 매출서를 만들어 연결합니다.",
};

export const ROUTE_HELP: Record<TradeRoute, string> = {
  WAREHOUSE: "우리 창고로 입고하고, 창고에서 출고합니다.",
  DIRECT: GLOSSARY.direct,
};

/** 진행표 확인 칸의 뜻. 모자람·발주 잔량은 수량을 함께 보인다. */
export const PROGRESS_STATE_HELP: Record<ProgressState, string> = {
  DONE: "매출 수량을 모두 납품했고 남은 발주도 없습니다.",
  IN_PROGRESS:
    "납품할 것이 남았고, 남은 수량은 이 프로젝트의 배정과 남은 직납 발주로 채워져 있습니다.",
  SHORT:
    "남은 납품을 채울 것이 모자랍니다. 창고 경유는 남은 납품에서 이 프로젝트의 배정(보유·검수 대기·예정)을, 직납은 남은 직납에서 이 프로젝트의 남은 직납 발주를 빼서 셉니다(다른 프로젝트의 발주로 직납할 것은 모자람으로 보입니다).",
  PURCHASE_LEFT:
    "납품은 끝났지만 발주에서 아직 받지 않은 수량이 있습니다. 더 받지 않을 것이면 잔량을 마감하세요.",
  NO_SALES: "이 제품의 확정한 매출서가 없습니다. 발주·배정만 있습니다.",
};

/** 진행표 확인 칸의 칩 글자와 뜻. */
export function progressStateChip(item: ProgressItem): { label: string; tone: Tone } {
  switch (item.state) {
    case "DONE":
      return { label: "완료", tone: "positive" };
    case "SHORT":
      return { label: `모자람 ${formatQuantity(item.shortage)}`, tone: "warning" };
    case "PURCHASE_LEFT":
      return {
        label: `발주 잔량 ${formatQuantity(item.purchase?.remaining)}`,
        tone: "warning",
      };
    case "NO_SALES":
      return { label: "매출 없음", tone: "neutral" };
    default:
      return { label: "진행", tone: "active" };
  }
}

function labelOf<T extends string>(list: { value: T; label: string }[], value: T | undefined) {
  return list.find((x) => x.value === value)?.label ?? value ?? "";
}

/** 비교 결과 구분 (#101). 차이 수량은 미판매(매입 > 매출)·부족(매출 > 매입)으로 따로 보여 준다. */
export const COMPARISON_RESULTS: { value: ComparisonResult; label: string }[] = [
  { value: "MATCH", label: "일치" },
  { value: "QUANTITY_DIFF", label: "수량 차이" },
  { value: "PURCHASE_ONLY", label: "매입에만" },
  { value: "SALES_ONLY", label: "매출에만" },
];

export const projectStatusLabel = (v: ProjectStatus | undefined) => labelOf(PROJECT_STATUSES, v);

/** 상태 칩의 뜻 (components.md 상태 칩). */
export function projectStatusTone(v: ProjectStatus | undefined): Tone {
  return v === "ACTIVE" ? "active" : v === "COMPLETED" ? "positive" : "negative";
}

export function documentStatusTone(v: TradeDocumentStatus | undefined): Tone {
  switch (v) {
    case "CONFIRMED":
      return "active";
    case "COMPLETED":
      return "positive";
    case "CANCELLED":
      return "negative";
    default:
      return "neutral";
  }
}

export const comparisonResultTone = (v: ComparisonResult | undefined): Tone =>
  v === "MATCH" ? "positive" : "warning";
export const comparisonResultLabel = (v: ComparisonResult | undefined) =>
  labelOf(COMPARISON_RESULTS, v);

/** 매입 쪽(발주서·선발주)인지. 비교·비교 복사는 매입 쪽과 매출을 맞댄다. */
export const isPurchaseSide = (tradeType: TradeType | undefined) => tradeType !== "SALES";
export const tradeTypeLabel = (v: TradeType | undefined) => labelOf(TRADE_TYPES, v);
export const documentStatusLabel = (v: TradeDocumentStatus | undefined) =>
  labelOf(DOCUMENT_STATUSES, v);
export const routeLabel = (v: TradeRoute | undefined) => labelOf(ROUTES, v);

/** "P-2026-000001 서울 데이터센터"처럼 코드와 이름. */
export function projectLabel(
  project: { projectCode?: string; projectName?: string } | undefined | null,
): string {
  return project ? `${project.projectCode ?? ""} ${project.projectName ?? ""}`.trim() : "";
}

/** 매입(발주서·선발주)은 공급사, 매출은 고객사를 먼저 보여 준다. 서버는 구분을 검사하지 않는다. */
export function preferredRole(tradeType: TradeType): "SUPPLIER" | "CUSTOMER" {
  return tradeType === "SALES" ? "CUSTOMER" : "SUPPLIER";
}

/** 처리된 수량 = 기준일 이전 처리 + 처리 + 마감. 줄일 수 있는 하한이다(원장 규칙 11.2). */
export function processedOf(line: TradeLine): number {
  return (
    (line.openingFulfilledQuantity ?? 0) +
    (line.fulfilledQuantity ?? 0) +
    (line.closedQuantity ?? 0)
  );
}

/** 정렬할 수 있는 항목 (API "프로젝트 목록"). 기본은 createdAt 내림차순. */
export const PROJECT_SORTABLE = ["projectCode", "projectName", "createdAt"] as const;
export type ProjectSortField = (typeof PROJECT_SORTABLE)[number];

/** 정렬할 수 있는 항목 (API "거래 문서 목록"). 기본은 documentDate 내림차순. */
export const DOCUMENT_SORTABLE = ["documentDate", "documentNo", "createdAt"] as const;
export type DocumentSortField = (typeof DOCUMENT_SORTABLE)[number];

function oneOf<T extends string>(list: { value: T }[], value: string | null): T | undefined {
  return list.find((x) => x.value === value)?.value;
}

function manyOf<T extends string>(list: { value: T }[], values: string[]): T[] {
  return values.filter((v): v is T => list.some((x) => x.value === v));
}

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). */
export function toProjectQuery(search: URLSearchParams): ProjectListQuery {
  const sort = search.get("sort");
  return {
    keyword: search.get("keyword") || undefined,
    customerId: search.get("customerId") || undefined,
    partnerId: search.get("partnerId") || undefined,
    tradeType: oneOf(TRADE_TYPES, search.get("tradeType")),
    status: manyOf(PROJECT_STATUSES, search.getAll("status")),
    includeStock: booleanOf(search.get("includeStock")),
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

/** 주소의 검색 조건 → API 쿼리 (컨벤션 2절). productId는 재고 평가액의 단가 모름에서 넘어온다(그 제품이 든 문서). */
export function toDocumentQuery(search: URLSearchParams): TradeDocumentListQuery {
  const sort = search.get("sort");
  return {
    projectId: search.get("projectId") || undefined,
    partnerId: search.get("partnerId") || undefined,
    productId: search.get("productId") || undefined,
    tradeType: manyOf(TRADE_TYPES, search.getAll("tradeType")),
    status: manyOf(DOCUMENT_STATUSES, search.getAll("status")),
    documentNo: search.get("documentNo") || undefined,
    documentDateFrom: search.get("documentDateFrom") || undefined,
    documentDateTo: search.get("documentDateTo") || undefined,
    hasRemaining: booleanOf(search.get("hasRemaining")),
    priceMissing: search.get("priceMissing") === "true" || undefined,
    ...pageOf(search),
    sort: sort ? [sort] : undefined,
  };
}

export function useProjectList(query: ProjectListQuery, enabled = true) {
  return useQuery({
    queryKey: projectKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/project", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 연결된 거래 문서(documents)가 함께 온다. */
export function useProject(id: string) {
  return useQuery({
    queryKey: projectKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/project/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: !!id,
  });
}

export function useTradeDocumentList(query: TradeDocumentListQuery, enabled = true) {
  return useQuery({
    queryKey: tradeDocumentKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/project/trade-document", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 품목·잔량이 함께 온다. 삭제된 문서도 온다(deletedAt). */
export function useTradeDocument(id: string, enabled = true) {
  return useQuery({
    queryKey: tradeDocumentKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/project/trade-document/{id}", { params: { path: { id } } })),
    retry: false,
    enabled: enabled && !!id,
  });
}

/**
 * S-31 진행표: 제품별 발주·입고·매출·납품·배정과 모자람 (API "프로젝트 진행", Q1·Q2). 확정·완료 문서만 세고 작성 중 문서는
 * 개수만 온다. documents는 문서별 수량·처리 합으로 문서 표의 "처리" 열에 쓴다. 금액은 없어 누구나 본다.
 */
export function useProjectProgress(projectId: string) {
  return useQuery({
    queryKey: projectKeys.progress(projectId),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/dashboard/project/{projectId}/progress", {
          params: { path: { projectId } },
        }),
      ),
    enabled: !!projectId,
  });
}

/**
 * 거래 문서 목록 주소: 한 프로젝트의 한 제품, 고른 구분. 진행표 숫자가 연다. 진행표는 확정·완료 문서만 세므로 목록도
 * 그 상태로 연다(작성 중·취소 문서는 빼고).
 */
export function documentsOf(projectId: string, productId: string, types: TradeType[]): string {
  const search = new URLSearchParams({ projectId, productId });
  for (const t of types) search.append("tradeType", t);
  search.append("status", "CONFIRMED");
  search.append("status", "COMPLETED");
  return `${TRADE_DOCUMENTS_PATH}?${search}`;
}

/** S-35 매입·매출 비교. 수량은 잔량 마감한 수량을 뺀 값이다. */
export function useComparison(projectId: string, query: ComparisonQuery) {
  return useQuery({
    queryKey: comparisonKeys.detail(projectId, query),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/project/{id}/purchase-sales-comparison", {
          params: { path: { id: projectId }, query },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}
