import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { costChangeKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { pageOf } from "../common/lists";
import { TRANSACTIONS_PATH } from "../inventory/inventory";
import { LOANS_PATH } from "../loan/loans";
import { PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  EXTRA_COST_BASES,
  extraCostTypeLabel,
  LOAN_FEE_BASES,
  type ExtraCostType,
} from "./extraCosts";
import {
  formatAmount,
  LINE_PRICE_BASES,
  OPENING_COST_BASES,
  taxTypeLabel,
  UNPLANNED_COST_BASES,
  type TaxType,
} from "./prices";

export type CostChange = components["schemas"]["CostChangeResponse"];
export type CostChangeQuery = NonNullable<operations["costChangeList"]["parameters"]["query"]>;
export type CostTargetType = NonNullable<CostChangeQuery["targetType"]>;

/** S-87 금액 변경 이력 (변경 이력의 탭). */
export const COST_CHANGES_PATH = "/admin/cost-changes";

/** 그 프로젝트·거래 문서·대상의 금액 변경 이력만 연다. */
export const costChangesOf = (
  key: "projectId" | "tradeDocumentId" | "targetId",
  id: string,
): string => `${COST_CHANGES_PATH}?${key}=${id}`;

export const COST_TARGET_TYPES: { value: CostTargetType; label: string }[] = [
  { value: "LINE_PRICE", label: "품목 단가" },
  { value: "EXTRA_COST", label: "부대비용" },
  { value: "LOAN_FEE", label: "대여료" },
  { value: "OPENING_COST", label: "초기 재고 단가" },
  { value: "UNPLANNED_RECEIPT_COST", label: "발주 없이 입고 단가" },
];

export const costTargetLabel = (v: string | undefined) =>
  COST_TARGET_TYPES.find((t) => t.value === v)?.label ?? v ?? "";

/** 주소의 검색 조건 → API 쿼리. */
export function toCostChangeQuery(search: URLSearchParams): CostChangeQuery {
  const type = search.get("targetType");
  return {
    targetType: COST_TARGET_TYPES.find((t) => t.value === type)?.value,
    targetId: search.get("targetId") || undefined,
    tradeDocumentId: search.get("tradeDocumentId") || undefined,
    projectId: search.get("projectId") || undefined,
    changedFrom: search.get("changedFrom") || undefined,
    changedTo: search.get("changedTo") || undefined,
    ...pageOf(search),
  };
}

export function useCostChanges(query: CostChangeQuery) {
  return useQuery({
    queryKey: costChangeKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/cost/change", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/** 대상을 보는 화면: 품목 단가는 거래 문서, 부대비용은 프로젝트, 대여료는 대차, 초기 재고·발주 없이 입고 단가는 그 처리. */
export function costChangePath(change: CostChange): string | undefined {
  const id = change.link?.id;
  if (!id) return undefined;
  switch (change.link?.type) {
    case "TRADE_DOCUMENT":
      return `${TRADE_DOCUMENTS_PATH}/${id}`;
    case "PROJECT":
      return `${PROJECTS_PATH}/${id}`;
    case "LOAN":
      return `${LOANS_PATH}/${id}`;
    case "STOCK_TRANSACTION":
      return `${TRANSACTIONS_PATH}/${id}`;
    default:
      return undefined;
  }
}

const FIELD_LABELS: Record<string, string> = {
  unitPrice: "단가",
  unitCost: "평가 단가",
  amount: "금액",
  currency: "통화",
  exchangeRate: "환율",
  exchangeRateDate: "환율 기준일",
  taxType: "과세 구분",
  attributionBasis: "귀속 기준",
  attributionDate: "귀속일",
  costType: "종류",
  costDate: "비용 발생일",
  tradeDocumentId: "연결 거래 문서",
  loanDocumentId: "연결 대차",
};

const BASES = [
  ...LINE_PRICE_BASES,
  ...OPENING_COST_BASES,
  ...UNPLANNED_COST_BASES,
  ...EXTRA_COST_BASES,
  ...LOAN_FEE_BASES,
];
/** 그 통화로 적힌 금액. 값 옆에 통화를 붙인다(환율은 통화가 아니다). */
const MONEY_FIELDS = ["unitPrice", "unitCost", "amount"];
const AMOUNT_FIELDS = [...MONEY_FIELDS, "exchangeRate"];

export interface CostChangeRow {
  item: string;
  before: string;
  after: string;
}

/**
 * 이력 한 건(한 번에 한 대상을 바꾼 것)의 항목·전·후 줄들. 값은 서버가 남긴 그대로(금액은 끝의 0을 뺀 표기, 날짜는
 * yyyy-MM-dd)라 이름만 바꾼다. 단가·금액은 그때의 통화를 붙인다(CO10: 통화만 바꾼 변경과 금액을 바꾼 변경을 함께 읽게).
 * 연결 문서는 id라 "연결"로만 보이고, 문서는 대상 링크에서 본다. 처음 넣으면 전이, 비우거나 지우면 후가 비어 있다.
 */
export function describeCostChange(change: CostChange): CostChangeRow[] {
  const note =
    change.targetType === "OPENING_COST" || change.targetType === "UNPLANNED_RECEIPT_COST"
      ? "평가 근거"
      : "메모";
  return (change.fields ?? []).map((f) => {
    const field = f.field ?? "";
    return {
      item: field === "note" ? note : (FIELD_LABELS[field] ?? field),
      before: valueText(field, f.oldValue, change.currencyBefore),
      after: valueText(field, f.newValue, change.currencyAfter),
    };
  });
}

function valueText(field: string, value: string | undefined, currency: string | undefined): string {
  if (value == null || value === "") return "—";
  if (MONEY_FIELDS.includes(field)) return `${formatAmount(value)} ${currency ?? ""}`.trim();
  if (AMOUNT_FIELDS.includes(field)) return formatAmount(value);
  switch (field) {
    case "taxType":
      return taxTypeLabel(value as TaxType);
    case "attributionBasis":
      return BASES.find((b) => b.value === value)?.label ?? value;
    case "costType":
      return extraCostTypeLabel(value as ExtraCostType);
    case "tradeDocumentId":
    case "loanDocumentId":
      return "연결";
    default:
      return value;
  }
}
