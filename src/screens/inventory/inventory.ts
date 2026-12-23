import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { inventoryKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import type { Tone } from "../common/DetailList";
import { booleanOf, formatQuantityUnit, pageOf } from "../common/lists";
import type { PageTab } from "../common/menu";
import { SUPPLIER_RETURN_REASONS } from "../delivery/returns";

export type StockBalance = components["schemas"]["StockBalanceResponse"];
export type StockTransaction = components["schemas"]["StockTransactionResponse"];
export type StockTransactionLine = components["schemas"]["StockTransactionLineResponse"];
export type LedgerLine = components["schemas"]["LedgerLineResponse"];
export type Cutover = components["schemas"]["CutoverResponse"];
export type StockQuery = NonNullable<operations["stockStock"]["parameters"]["query"]>;
export type WarehouseStockQuery = NonNullable<
  operations["stockStockByWarehouse"]["parameters"]["query"]
>;
export type TransactionQuery = NonNullable<
  operations["stockTransactionList"]["parameters"]["query"]
>;
export type StockCondition = NonNullable<StockBalance["stockCondition"]>;
export type TransactionType = NonNullable<StockTransaction["transactionType"]>;
export type StockGrouping = NonNullable<StockQuery["groupBy"]>;

/**
 * S-40 재고 목록, S-41 발주 입고(?documentId=), S-42 발주 없이 입고, S-43 위치 옮기기, S-44 검수 판정, S-48 처리 이력(상세는
 * /{id}), S-84 초기 재고 넣기.
 */
export const STOCK_PATH = "/stock";
export const RECEIPT_PATH = "/stock/receipt";
export const UNPLANNED_RECEIPT_PATH = "/stock/unplanned-receipt";
export const ISSUE_PATH = "/stock/issue";
export const TRANSFER_PATH = "/stock/transfer";
export const INSPECTION_PATH = "/stock/inspection";
export const TRANSACTIONS_PATH = "/stock/transactions";
/** S-83 재고 조정. 처리 상세(S-49)에서 원래 처리를 정해 연다. */
export const adjustmentPath = (id: string) => `${TRANSACTIONS_PATH}/${id}/adjustment`;
export const REPAIR_OUT_PATH = "/stock/repair-out";
export const REPAIR_IN_PATH = "/stock/repair-in";
export const DISPOSAL_PATH = "/stock/disposal";
export const OPENING_PATH = "/admin/opening";

/** 재고 상태 4종 (재고 원장 처리 규칙 2절). */
export const STOCK_CONDITIONS: { value: StockCondition; label: string }[] = [
  { value: "AVAILABLE", label: "정상" },
  { value: "INSPECTION", label: "검수 대기" },
  { value: "DEFECTIVE", label: "불량" },
  { value: "IN_REPAIR", label: "수리 중" },
];

export function conditionLabel(value: string | undefined): string {
  return STOCK_CONDITIONS.find((c) => c.value === value)?.label ?? value ?? "";
}

/**
 * 처리 유형 (재고 원장 처리 규칙 4절). 같은 처리를 처리 화면과 처리 이력·장비 이력에서 같은 이름으로 찾게, 화면 이름이
 * 다른 유형은 화면 이름을 쓴다(발주 없이 입고·위치 옮기기·처리 취소).
 */
const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  OPENING: "초기 재고",
  RECEIPT: "입고",
  UNPLANNED_RECEIPT: "발주 없이 입고",
  ISSUE: "출고",
  TRANSFER: "위치 옮기기",
  ADJUSTMENT: "재고 조정",
  CUSTOMER_RETURN: "고객 반품 입고",
  INSPECTION_RESULT: "검수 판정",
  SUPPLIER_RETURN: "공급사 반품 출고",
  REPAIR_OUT: "수리 출고",
  REPAIR_IN: "수리 입고",
  EXCHANGE: "교체",
  DISPOSAL: "폐기",
  LOAN_IN_RECEIPT: "차입 입고",
  LOAN_IN_REPAY: "차입 상환 출고",
  LOAN_IN_RETURN: "차입 반환 출고",
  TEMP_INSTALL: "임시 설치",
  LOAN_OUT_ISSUE: "대여 출고",
  LOAN_OUT_RETURN: "대여 회수 입고",
  LOAN_OUT_SETTLE: "현물 회수 입고",
  OWNERSHIP_TRANSFER: "소유 전환",
  REVERSAL: "처리 취소",
};
/**
 * 정정으로 다시 기록해 끝난 처리의 표시와 링크 글자. 그냥 취소한 처리("취소됨")와 구분한다. 정정한 처리는 원래 처리와 그때
 * 생긴 취소 처리가 가리킨다(correctedBy).
 */
export const CORRECTED_LABEL = "정정됨";
export const correctedLinkLabel = (transactionNo: string | undefined) =>
  `정정한 처리 ${transactionNo ?? ""} 보기`.replace("  ", " ");
/** 이 처리가 가리키는 원래 처리(relatedTransactionId)의 링크 글자: 취소 처리면 취소한 처리, 아니면 정정 전 처리. */
export const relatedLinkLabel = (type: TransactionType | undefined) =>
  type === "REVERSAL" ? "취소한 원래 처리 보기" : "정정 전 처리 보기";

export const TRANSACTION_TYPES = Object.entries(TRANSACTION_TYPE_LABELS).map(([value, label]) => ({
  value: value as TransactionType,
  label,
}));

export type UnplannedReason = components["schemas"]["UnplannedReceiptRequest"]["reasonCode"];

/** 발주 없이 입고 사유 (기능별 가이드 C4, 재고 원장 처리 규칙 #8·#12·#52). */
export const UNPLANNED_REASONS: { value: UnplannedReason; label: string }[] = [
  { value: "OVER_RECEIPT", label: "발주보다 많이 옴·잔량 마감 뒤 도착" },
  { value: "MIS_SHIPMENT", label: "다른 물건이 옴(오배송)" },
  { value: "FREE_REPLACEMENT", label: "무상 교체품" },
  { value: "SAMPLE", label: "샘플" },
  { value: "PRE_CUTOVER_RETURN", label: "기준일 이전 납품분 반품" },
  { value: "OTHER", label: "기타" },
];

/** 재고 조정 사유 (테이블 정의서 stock_transactions.reason_code). */
const ADJUSTMENT_REASONS: Record<string, string> = {
  COUNT_DIFF: "실사 차이",
  ERROR_CORRECTION: "오류 수정",
};

/** 처리 묶음의 사유 코드: 발주 없이 입고 사유, 재고 조정 사유, 공급사 반품 사유. */
export function reasonCodeLabel(value: string | undefined): string {
  return (
    UNPLANNED_REASONS.find((r) => r.value === value)?.label ??
    SUPPLIER_RETURN_REASONS.find((r) => r.value === value)?.label ??
    ADJUSTMENT_REASONS[value ?? ""] ??
    value ??
    ""
  );
}

export function transactionTypeLabel(value: string | undefined): string {
  return TRANSACTION_TYPE_LABELS[value as TransactionType] ?? value ?? "";
}

const TRANSACTION_STATUS_LABELS: Record<string, string> = {
  POSTED: "확정",
  DRAFT: "승인 대기",
  REJECTED: "반려됨",
  WITHDRAWN: "거둠",
};

/** 처리 묶음 상태. 승인이 필요한 처리(폐기)는 승인 대기 → 확정·반려 또는 요청한 사람이 거둠. */
export function transactionStatusLabel(value: string | undefined): string {
  return TRANSACTION_STATUS_LABELS[value ?? ""] ?? value ?? "";
}

/** 처리 묶음 상태의 뜻. */
export function transactionStatusTone(status: string | undefined): Tone {
  return status === "POSTED" ? "positive" : status === "DRAFT" ? "warning" : "neutral";
}

export function ownerLabel(ownerType: string | undefined, partnerName?: string): string {
  // 예정 배정은 아직 받지 않은 재고라 소유가 없다(ownerType null).
  if (!ownerType) return "—";
  return ownerType === "THIRD_PARTY" ? `타사(${partnerName ?? ""})` : "자사";
}

/** 수량 변화는 +3, −2처럼 부호를 붙인다. 0에는 붙이지 않는다. unit을 주면 "+3 EA"처럼 단위를 붙인다. */
export function signed(quantity: number | undefined, unit?: string): string {
  if (quantity === undefined) return "";
  const sign = quantity > 0 ? "+" : quantity < 0 ? "−" : "";
  return `${sign}${formatQuantityUnit(Math.abs(quantity), unit)}`;
}

function sortOf(search: URLSearchParams) {
  const sort = search.get("sort");
  return sort ? [sort] : undefined;
}

const GROUPINGS: StockGrouping[] = ["NONE", "PRODUCT", "LOCATION"];

/** 주소의 검색 조건 → 재고 목록 쿼리 (컨벤션 2절). */
export function toStockQuery(search: URLSearchParams): StockQuery {
  const groupBy = search.get("groupBy") as StockGrouping | null;
  return {
    keyword: search.get("keyword") || undefined,
    categoryId: search.get("categoryId") || undefined,
    warehouseId: search.get("warehouseId") || undefined,
    locationId: search.get("locationId") || undefined,
    productId: search.get("productId") || undefined,
    stockCondition: search
      .getAll("stockCondition")
      .filter((c): c is StockCondition => STOCK_CONDITIONS.some((x) => x.value === c)),
    includeZero: booleanOf(search.get("includeZero")),
    internalOnly: booleanOf(search.get("internalOnly")),
    groupBy: groupBy && GROUPINGS.includes(groupBy) ? groupBy : undefined,
    ...pageOf(search),
    sort: sortOf(search),
  };
}

/** 주소의 검색 조건 → 창고별 재고 쿼리. */
export function toWarehouseStockQuery(search: URLSearchParams): WarehouseStockQuery {
  return { keyword: search.get("keyword") || undefined, ...pageOf(search), sort: sortOf(search) };
}

/** 주소의 검색 조건 → 처리 이력 쿼리. 묶음 목록과 줄 목록이 같은 조건을 쓴다. */
export function toTransactionQuery(search: URLSearchParams): TransactionQuery {
  return {
    transactionType: search
      .getAll("transactionType")
      .filter((t): t is TransactionType => t in TRANSACTION_TYPE_LABELS),
    businessDateFrom: search.get("businessDateFrom") || undefined,
    businessDateTo: search.get("businessDateTo") || undefined,
    transactionNo: search.get("transactionNo") || undefined,
    productId: search.get("productId") || undefined,
    locationId: search.get("locationId") || undefined,
    equipmentId: search.get("equipmentId") || undefined,
    sourceId: search.get("sourceId") || undefined,
    ...pageOf(search),
    sort: sortOf(search),
  };
}

export function useStockList(query: StockQuery, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.stock(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/inventory/stock", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** 창고마다의 상태별 수량과 합계. 재고가 없는 창고도 0으로 온다. */
export function useWarehouseStockList(query: WarehouseStockQuery) {
  return useQuery({
    queryKey: inventoryKeys.stockByWarehouse(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/stock/warehouse", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useTransactionList(query: TransactionQuery, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.transactionList(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/stock-transaction", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTransactionLines(query: TransactionQuery, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.transactionLines(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/inventory/stock-transaction/line", { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTransaction(id: string, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.transaction(id),
    queryFn: async () =>
      unwrap(
        await api.GET("/api/v1/inventory/stock-transaction/{id}", { params: { path: { id } } }),
      ),
    retry: false,
    enabled: enabled && !!id,
  });
}

export function useCutover() {
  return useQuery({
    queryKey: inventoryKeys.cutover,
    queryFn: async () => unwrap(await api.GET("/api/v1/inventory/cutover")),
  });
}

/** "수리" 탭: 수리 보내기 | 수리 받기 (S-66, STOCK_OPERATE). */
export const REPAIR_TABS: PageTab[] = [
  { label: "수리 보내기", to: REPAIR_OUT_PATH },
  { label: "수리 받기", to: REPAIR_IN_PATH },
];

/** "입고" 메뉴의 탭: 발주 입고(S-41) | 발주 없이 입고(S-42). 둘 다 STOCK_OPERATE 화면이다. */
export const RECEIPT_TABS: PageTab[] = [
  { label: "발주 입고", to: RECEIPT_PATH },
  { label: "발주 없이 입고", to: UNPLANNED_RECEIPT_PATH },
];
