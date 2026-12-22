import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { changeHistoryKeys } from "../../api/invalidation";
import type { components, operations } from "../../api/schema";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { LOANS_PATH, approvalLabel, settlementLabel } from "../loan/loans";
import type { ApprovalStatus, SettlementMethod } from "../loan/loans";
import { PRODUCTS_PATH } from "../product/products";
import { TRADE_DOCUMENTS_PATH, documentStatusLabel, routeLabel } from "../project/projects";
import type { TradeDocumentStatus, TradeRoute } from "../project/projects";
import { formatQuantity, pageOf } from "../common/lists";
import { USERS_PATH } from "../user/users";
import { ROLES_PATH } from "../user/roles";

export type ChangeHistory = components["schemas"]["ChangeHistoryResponse"];
export type ChangeHistoryQuery = NonNullable<
  operations["changeHistoryList"]["parameters"]["query"]
>;
export type ChangeTargetType = NonNullable<ChangeHistory["targetType"]>;

/** S-94 변경 이력. */
export const CHANGES_PATH = "/admin/changes";

/** 이 대상의 변경 이력만 연다(대상 화면에서 거는 길). */
export const changesOf = (targetId: string) => `${CHANGES_PATH}?targetId=${targetId}`;
/** 그 프로젝트의 거래 문서·대차 문서·배정의 변경 이력(프로젝트 상세에서 연다). */
export const projectChangesOf = (projectId: string) => `${CHANGES_PATH}?projectId=${projectId}`;

export const TARGET_TYPES: { value: ChangeTargetType; label: string }[] = [
  { value: "TRADE_DOCUMENT", label: "거래 문서" },
  { value: "LOAN", label: "대차" },
  { value: "ALLOCATION", label: "배정" },
  { value: "EQUIPMENT", label: "장비" },
  { value: "WARRANTY", label: "보증" },
  { value: "PRODUCT", label: "제품" },
  { value: "PERIOD", label: "마감" },
  { value: "USER", label: "계정" },
  { value: "ROLE", label: "역할" },
];

export const targetTypeLabel = (v: ChangeTargetType | undefined) =>
  TARGET_TYPES.find((t) => t.value === v)?.label ?? v ?? "";

/** 주소의 검색 조건 → API 쿼리. 대상 종류는 여러 개를 고른다. */
export function toChangeQuery(search: URLSearchParams): ChangeHistoryQuery {
  const types = search
    .getAll("targetType")
    .filter((v): v is ChangeTargetType => TARGET_TYPES.some((t) => t.value === v));
  return {
    targetType: types.length ? types : undefined,
    targetId: search.get("targetId") || undefined,
    projectId: search.get("projectId") || undefined,
    keyword: search.get("keyword") || undefined,
    changedBy: search.get("changedBy") || undefined,
    changedFrom: search.get("changedFrom") || undefined,
    changedTo: search.get("changedTo") || undefined,
    ...pageOf(search),
  };
}

export function useChangeHistory(query: ChangeHistoryQuery) {
  return useQuery({
    queryKey: changeHistoryKeys.list(query),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/admin/change-history", { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

/** 대상을 여는 화면. 배정·마감은 한 건을 여는 화면이 없다. */
export function changeTargetPath(change: ChangeHistory): string | undefined {
  const id = change.targetId;
  if (!id) return undefined;
  switch (change.targetType) {
    case "TRADE_DOCUMENT":
      return `${TRADE_DOCUMENTS_PATH}/${id}`;
    case "LOAN":
      return `${LOANS_PATH}/${id}`;
    case "PRODUCT":
      return `${PRODUCTS_PATH}/${id}`;
    case "EQUIPMENT":
    case "WARRANTY":
      return `${EQUIPMENT_PATH}/${id}`;
    case "USER":
      return `${USERS_PATH}/${id}`;
    case "ROLE":
      return ROLES_PATH;
    default:
      return undefined;
  }
}

/** 바뀐 항목 이름. 장비는 이력 유형, 배정·마감은 동작이 항목으로 온다. */
const FIELD_LABELS: Record<string, string> = {
  documentNo: "문서 번호",
  documentDate: "문서 날짜",
  projectId: "프로젝트",
  partnerId: "거래처",
  note: "메모",
  status: "상태",
  productId: "제품",
  quantity: "수량",
  route: "경로",
  lineNote: "품목 메모",
  lineAdded: "품목 추가",
  lineRemoved: "품목 빼기",
  closedQuantity: "잔량 마감",
  openingFulfilledQuantity: "기준일 이전 처리 수량",
  dueDate: "기한",
  settlementMethod: "정산 방식",
  approvalStatus: "승인",
  itemCode: "Item Code",
  unit: "단위",
  productName: "제품명",
  serialManaged: "관리 방식",
  roleId: "역할",
  permissions: "권한",
  isActive: "사용 여부",
  SERIAL_CORRECTED: "시리얼 수정",
  SERIAL_CONFIRMED: "시리얼 확인",
  NOTE_CHANGED: "메모",
  FIELD_REPAIR: "현장 수리",
  period: "보증 기간",
  ALLOCATE: "배정",
  CHANGE: "배정 수량 바꿈",
  RELEASE: "배정 해제",
  MOVE_OUT: "배정 옮겨 보냄",
  MOVE_IN: "배정 옮겨 받음",
  CLOSE: "마감",
  REOPEN: "마감 해제",
};

/**
 * 이력 한 줄의 항목·전·후. 삭제·복구는 항목 이름만, 승인 상태가 같으면 "승인 다시 요청"이다. 역할의 권한은 쉼표로 이은 권한
 * 코드로 오고, permissionNames(코드 → 이름)가 있으면 이름으로 보인다.
 */
export function describeChange(
  change: ChangeHistory,
  permissionNames?: Map<string, string>,
): {
  item: string;
  before: string;
  after: string;
} {
  const field = change.field ?? "";
  if (field === "deleted") {
    return { item: change.newValue === "true" ? "삭제" : "되살리기", before: "—", after: "—" };
  }
  const text = (value: string | undefined) => {
    if (value == null || value === "") return "—";
    switch (field) {
      case "status":
        return documentStatusLabel(value as TradeDocumentStatus);
      case "route":
        return routeLabel(value as TradeRoute);
      case "settlementMethod":
        return settlementLabel(value as SettlementMethod);
      case "approvalStatus":
        return approvalLabel(value as ApprovalStatus);
      case "isActive":
        return value === "true" ? "사용" : "사용 중지";
      case "serialManaged":
        return value === "true" ? "한 대씩 시리얼로 관리" : "수량으로만 관리";
      case "permissions":
        return value
          .split(",")
          .map((code) => permissionNames?.get(code) ?? code)
          .join(", ");
      case "quantity":
      case "closedQuantity":
      case "openingFulfilledQuantity":
      case "ALLOCATE":
      case "CHANGE":
      case "RELEASE":
      case "MOVE_OUT":
      case "MOVE_IN":
        return formatQuantity(Number(value));
      default:
        return value;
    }
  };
  const again = field === "approvalStatus" && change.oldValue === change.newValue;
  const partner = field === "partnerId" && change.targetType === "LOAN" ? "상대 업체" : undefined;
  const line = change.lineNo ? `${change.lineNo}번 ` : "";
  return {
    item: again ? "승인 다시 요청" : line + (partner ?? FIELD_LABELS[field] ?? field),
    before: text(change.oldValue),
    after: text(change.newValue),
  };
}
