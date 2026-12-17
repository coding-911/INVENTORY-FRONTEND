import type { Permission, VisibleRule } from "../../auth/can";
import { permits } from "../../auth/can";
import { CHANGES_PATH } from "../admin/changes";
import { INTEGRITY_PATH } from "../admin/integrity";
import { REVIEWS_PATH } from "../admin/reviews";
import { ALLOCATION_NEW_PATH, ALLOCATIONS_PATH } from "../allocation/allocations";
import { COST_CHANGES_PATH } from "../cost/costChanges";
import { CURRENCIES_PATH } from "../cost/currencies";
import { VALUATION_PATH } from "../cost/valuation";
import { BUNDLE_ISSUE_PATH, DELIVERIES_PATH, DIRECT_DELIVERY_PATH } from "../delivery/deliveries";
import { CUSTOMER_RETURN_PATH, EXCHANGE_PATH, SUPPLIER_RETURN_PATH } from "../delivery/returns";
import { EQUIPMENT_PATH, PRE_CUTOVER_PATH } from "../equipment/equipment";
import { WARRANTY_PATH } from "../equipment/warranties";
import { CLOSING_PATH } from "../inventory/closing";
import {
  DISPOSAL_PATH,
  INSPECTION_PATH,
  ISSUE_PATH,
  OPENING_PATH,
  RECEIPT_PATH,
  REPAIR_IN_PATH,
  REPAIR_OUT_PATH,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  TRANSFER_PATH,
  UNPLANNED_RECEIPT_PATH,
} from "../inventory/inventory";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { DELETED_LOANS_PATH, LOANS_PATH } from "../loan/loans";
import { PARTNERS_PATH } from "../partner/partners";
import { CATEGORIES_PATH } from "../product/categories";
import { BUNDLES_PATH } from "../product/bundles";
import { PRODUCTS_PATH } from "../product/products";
import {
  DELETED_DOCUMENTS_PATH,
  PROJECTS_PATH,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
} from "../project/projects";
import { ROLES_PATH } from "../user/roles";
import { USERS_PATH } from "../user/users";
import { WAREHOUSES_PATH } from "../warehouse/warehouses";

/**
 * 메뉴와 탭 (docs/screens/screen-list.md 3절). 왼쪽 메뉴는 승인·확인 + 바로가기 + 홈 + 큰 메뉴 4개다. 큰 메뉴(허브)
 * 안의 화면은 탭이고, 탭마다 주소가 따로 있다. 메뉴는 보이는 첫 탭으로 가고, 보이는 탭이 없으면 숨긴다.
 * 입고·출고 같은 처리 화면은 메뉴에 두지 않고 바로가기·재고 머리·문서 상세에서 연다.
 */
export interface PageTab extends VisibleRule {
  label: string;
  to: string;
  /** 이 탭(과 메뉴)을 강조할 다른 주소. 흐름 안에서만 여는 화면. */
  paths?: string[];
}

export interface Hub {
  label: string;
  tabs: PageTab[];
}

export const PROJECT_HUB: Hub = {
  label: "프로젝트",
  tabs: [
    { label: "프로젝트", to: PROJECTS_PATH },
    { label: "거래 문서", to: TRADE_DOCUMENTS_PATH, paths: [DELETED_DOCUMENTS_PATH] },
    { label: "배정", to: ALLOCATIONS_PATH },
    { label: "납품", to: DELIVERIES_PATH },
  ],
};

export const STOCK_HUB: Hub = {
  label: "재고",
  tabs: [
    { label: "재고", to: STOCK_PATH },
    { label: "장비", to: EQUIPMENT_PATH },
    { label: "보증", to: WARRANTY_PATH },
    { label: "대차", to: LOANS_PATH, paths: [DELETED_LOANS_PATH] },
    { label: "처리 이력", to: TRANSACTIONS_PATH },
    { label: "실사", to: STOCK_COUNTS_PATH },
    { label: "금액", to: VALUATION_PATH, need: "COST_VIEW" },
  ],
};

export const MASTER_HUB: Hub = {
  label: "기준 정보",
  tabs: [
    { label: "제품", to: PRODUCTS_PATH },
    { label: "품목군", to: CATEGORIES_PATH, need: "MASTER_MANAGE" },
    { label: "구성 묶음", to: BUNDLES_PATH },
    { label: "거래처", to: PARTNERS_PATH },
    { label: "창고·위치", to: WAREHOUSES_PATH },
  ],
};

/** 관리: 권한이 하나라도 있는 사람만 본다. 월 마감 화면은 모두 열지만 탭은 마감·조정할 사람에게만. */
export const ADMIN_HUB: Hub = {
  label: "관리",
  tabs: [
    { label: "월 마감", to: CLOSING_PATH, anyOf: ["CLOSING", "STOCK_ADJUST"] },
    { label: "정합성 점검", to: INTEGRITY_PATH, need: "AUDIT_VIEW" },
    { label: "변경 이력", to: CHANGES_PATH, need: "AUDIT_VIEW" },
    { label: "금액 변경 이력", to: COST_CHANGES_PATH, need: "COST_VIEW" },
    { label: "사용자", to: USERS_PATH, need: "USER_MANAGE" },
    { label: "역할", to: ROLES_PATH, need: "USER_MANAGE" },
    { label: "통화", to: CURRENCIES_PATH, need: "MASTER_MANAGE" },
    { label: "초기 재고", to: OPENING_PATH, need: "STOCK_ADJUST" },
    { label: "기준일 전 납품 장비", to: PRE_CUTOVER_PATH, need: "STOCK_ADJUST" },
  ],
};

/** S-96 삭제된 문서의 탭: 거래 문서와 대차 문서. */
export const DELETED_TABS: PageTab[] = [
  { label: "거래 문서", to: DELETED_DOCUMENTS_PATH },
  { label: "대차 문서", to: DELETED_LOANS_PATH },
];

export const HUBS: Hub[] = [PROJECT_HUB, STOCK_HUB, MASTER_HUB, ADMIN_HUB];

export interface Shortcut extends VisibleRule {
  key: string;
  label: string;
  to: string;
  paths?: string[];
  /** 저장한 바로가기가 없을 때 이 권한이 있으면 처음부터 넣는다. */
  byDefault?: Permission;
}

/** 바로가기로 둘 수 있는 처리 화면. 순서대로 보인다. */
export const SHORTCUTS: Shortcut[] = [
  {
    key: "receipt",
    label: "입고",
    to: RECEIPT_PATH,
    paths: [UNPLANNED_RECEIPT_PATH],
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  {
    key: "inspection",
    label: "검수",
    to: INSPECTION_PATH,
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  { key: "transfer", label: "위치 옮기기", to: TRANSFER_PATH, need: "STOCK_OPERATE" },
  {
    key: "issue",
    label: "출고",
    to: ISSUE_PATH,
    paths: [BUNDLE_ISSUE_PATH, DIRECT_DELIVERY_PATH],
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  { key: "allocate", label: "배정하기", to: ALLOCATION_NEW_PATH, need: "STOCK_OPERATE" },
  {
    key: "repair",
    label: "수리",
    to: REPAIR_OUT_PATH,
    paths: [REPAIR_IN_PATH],
    need: "STOCK_OPERATE",
  },
  { key: "disposal", label: "폐기 요청", to: DISPOSAL_PATH, need: "STOCK_OPERATE" },
  {
    key: "return",
    label: "반품·교체",
    to: CUSTOMER_RETURN_PATH,
    paths: [EXCHANGE_PATH, SUPPLIER_RETURN_PATH],
    need: "STOCK_OPERATE",
  },
  {
    key: "document",
    label: "거래 문서 만들기",
    to: TRADE_DOCUMENT_NEW_PATH,
    need: "DOCUMENT_MANAGE",
    byDefault: "DOCUMENT_MANAGE",
  },
];

/** 승인·확인 대기함: 모두에게 오는 일이라 바로가기 위에 늘 둔다. */
export const REVIEWS = { label: "승인·확인", to: REVIEWS_PATH };

export const HOME = { label: "홈", to: "/" };

export function visibleTabs(permissions: string[], tabs: PageTab[]): PageTab[] {
  return tabs.filter((t) => permits(permissions, t));
}

/** 저장한 바로가기가 없을 때의 기본값: 권한으로 정한다. */
export function defaultShortcutKeys(permissions: string[]): string[] {
  return SHORTCUTS.filter(
    (s) => permits(permissions, s) && !!s.byDefault && permissions.includes(s.byDefault),
  ).map((s) => s.key);
}

function under(pathname: string, path: string): boolean {
  return path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * 주소가 가장 길게 맞는 것(/stock/transactions는 재고가 아니라 처리 이력, /stock/receipt는 바로가기
 * "입고"가 있으면 그것). candidates는 [고유 값, 주소들].
 */
export function bestMatch<T>(pathname: string, candidates: [T, string[]][]): T | undefined {
  let best: T | undefined;
  let bestLength = -1;
  for (const [value, paths] of candidates) {
    for (const path of paths) {
      if (under(pathname, path) && path.length > bestLength) {
        best = value;
        bestLength = path.length;
      }
    }
  }
  return best;
}
