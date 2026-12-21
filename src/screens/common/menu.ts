import type { Permission, VisibleRule } from "../../auth/can";
import { permits } from "../../auth/can";
import { CHANGES_PATH } from "../admin/changes";
import { INTEGRITY_PATH } from "../admin/integrity";
import { REVIEWS_PATH, reviewsTitle } from "../admin/reviews";
import { ALLOCATION_NEW_PATH, ALLOCATIONS_PATH } from "../allocation/allocations";
import { COST_CHANGES_PATH } from "../cost/costChanges";
import { CURRENCIES_PATH } from "../cost/currencies";
import { OPENING_COSTS_PATH, UNPLANNED_COSTS_PATH } from "../cost/prices";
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
import { DELETED_LOANS_PATH, LOAN_NEW_PATH, LOANS_PATH } from "../loan/loans";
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
 * 메뉴 (docs/screens/screen-list.md 3절). 왼쪽 메뉴는 승인·확인 + 바로가기 + 홈 + 목록 화면 그룹 5개다. 목록 화면은 모두 메뉴에
 * 바로 있고, 이름은 화면 제목과 같다. 입고·출고 같은 처리 화면은 가는 곳이 아니라 하는 일이라 바로가기·"모든 처리"·문서 상세에서
 * 연다.
 */
export interface PageTab extends VisibleRule {
  label: string;
  /** 화면 제목. 탭 이름(label)이 짧아 제목과 다를 때만 둔다. */
  title?: string;
  to: string;
  /** 이 탭(과 메뉴)을 강조할 다른 주소. 흐름 안에서만 여는 화면. */
  paths?: string[];
}

/** 메뉴 한 줄. 화면 하나이거나, 탭으로 이어진 화면 묶음(보이는 첫 탭으로 간다). */
export type MenuEntry = PageTab | { label: string; tabs: PageTab[] };

export interface MenuGroup {
  key: string;
  label: string;
  entries: MenuEntry[];
  /** 접고 편 것을 저장한 적이 없을 때 펼쳐 둔다. */
  openByDefault?: boolean;
}

/** "변경 이력"의 탭: 전체 S-94 | 금액 S-87. */
export const CHANGE_TABS: PageTab[] = [
  { label: "전체", title: "변경 이력", to: CHANGES_PATH, need: "AUDIT_VIEW" },
  { label: "금액", title: "금액 변경 이력", to: COST_CHANGES_PATH, need: "COST_VIEW" },
];

/** "처음 시작"의 탭: 운영을 시작할 때 한 번 넣는 것. S-84 | S-84-cost | S-85. */
export const START_TABS: PageTab[] = [
  { label: "초기 재고", to: OPENING_PATH, need: "STOCK_ADJUST" },
  { label: "초기 단가", to: OPENING_COSTS_PATH, need: "COST_VIEW" },
  { label: "기준일 전 납품 장비", to: PRE_CUTOVER_PATH, need: "STOCK_ADJUST" },
];

export const MENU_GROUPS: MenuGroup[] = [
  {
    key: "project",
    label: "프로젝트",
    openByDefault: true,
    entries: [
      { label: "프로젝트", to: PROJECTS_PATH },
      { label: "거래 문서", to: TRADE_DOCUMENTS_PATH, paths: [DELETED_DOCUMENTS_PATH] },
      { label: "배정 현황", to: ALLOCATIONS_PATH },
      { label: "납품 현황", to: DELIVERIES_PATH },
    ],
  },
  {
    key: "stock",
    label: "재고",
    openByDefault: true,
    entries: [
      { label: "재고", to: STOCK_PATH },
      { label: "장비", to: EQUIPMENT_PATH },
      { label: "보증", to: WARRANTY_PATH },
      { label: "대차", to: LOANS_PATH, paths: [DELETED_LOANS_PATH] },
      { label: "처리 이력", to: TRANSACTIONS_PATH },
      { label: "재고 실사", to: STOCK_COUNTS_PATH },
      {
        label: "재고 평가액",
        to: VALUATION_PATH,
        need: "COST_VIEW",
        paths: [UNPLANNED_COSTS_PATH],
      },
    ],
  },
  {
    key: "master",
    label: "기준 정보",
    entries: [
      { label: "제품", to: PRODUCTS_PATH },
      { label: "품목군", to: CATEGORIES_PATH, need: "MASTER_MANAGE" },
      { label: "구성 묶음", to: BUNDLES_PATH },
      { label: "거래처", to: PARTNERS_PATH },
      { label: "창고·위치", to: WAREHOUSES_PATH },
    ],
  },
  {
    key: "admin",
    label: "관리",
    entries: [
      // 화면은 모두 열지만 메뉴에는 마감·조정할 사람과 금액 담당(마감하면 그 달 금액이 잠긴다)에게만 둔다.
      { label: "월 마감", to: CLOSING_PATH, anyOf: ["CLOSING", "STOCK_ADJUST", "COST_VIEW"] },
      { label: "정합성 점검", to: INTEGRITY_PATH, need: "AUDIT_VIEW" },
      { label: "변경 이력", tabs: CHANGE_TABS },
    ],
  },
  {
    key: "settings",
    label: "설정",
    entries: [
      { label: "사용자", to: USERS_PATH, need: "USER_MANAGE" },
      { label: "역할", to: ROLES_PATH, need: "USER_MANAGE" },
      { label: "통화", to: CURRENCIES_PATH, need: "MASTER_MANAGE" },
      { label: "처음 시작", tabs: START_TABS },
    ],
  },
];

/** S-96 삭제된 문서의 탭: 거래 문서와 대차 문서. */
export const DELETED_TABS: PageTab[] = [
  { label: "거래 문서", to: DELETED_DOCUMENTS_PATH },
  { label: "대차 문서", to: DELETED_LOANS_PATH },
];

export interface Shortcut extends VisibleRule {
  key: string;
  label: string;
  to: string;
  paths?: string[];
  /**
   * 같은 탭 줄에 있는 다른 바로가기의 주소. 그 바로가기를 꺼 둔 사람이 탭으로 그 화면에 가도 이 줄을 강조한다
   * (그 화면의 바로가기도 켜 두었으면 그쪽을 강조한다).
   */
  siblings?: string[];
  /** "모든 처리" 대화상자에서 묶는 이름. */
  group: string;
  /** 저장한 바로가기가 없을 때 이 권한이 있으면 처음부터 넣는다. */
  byDefault?: Permission;
}

/** 처리 화면 전부. 바로가기로 둘 수 있고 "모든 처리"에 모두 보인다. 순서대로 보인다. */
export const SHORTCUTS: Shortcut[] = [
  {
    key: "document",
    label: "거래 문서 만들기",
    to: TRADE_DOCUMENT_NEW_PATH,
    group: "문서",
    need: "DOCUMENT_MANAGE",
    byDefault: "DOCUMENT_MANAGE",
  },
  {
    key: "loan",
    label: "대차 만들기",
    to: LOAN_NEW_PATH,
    group: "문서",
    need: "STOCK_OPERATE",
  },
  {
    key: "receipt",
    label: "입고",
    to: RECEIPT_PATH,
    paths: [UNPLANNED_RECEIPT_PATH],
    group: "들어오고 나가기",
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  {
    key: "inspection",
    label: "검수 판정",
    to: INSPECTION_PATH,
    group: "들어오고 나가기",
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  {
    key: "issue",
    label: "출고",
    to: ISSUE_PATH,
    paths: [BUNDLE_ISSUE_PATH, DIRECT_DELIVERY_PATH],
    group: "들어오고 나가기",
    need: "STOCK_OPERATE",
    byDefault: "STOCK_OPERATE",
  },
  {
    key: "allocate",
    label: "배정하기",
    to: ALLOCATION_NEW_PATH,
    group: "창고 안",
    need: "STOCK_OPERATE",
  },
  {
    key: "transfer",
    label: "위치 옮기기",
    to: TRANSFER_PATH,
    group: "창고 안",
    need: "STOCK_OPERATE",
  },
  // 반품·교체 세 화면이 바로가기 하나이던 때 저장한 "return"은 고객 반품이 이어받는다.
  {
    key: "return",
    label: "고객 반품",
    to: CUSTOMER_RETURN_PATH,
    siblings: [EXCHANGE_PATH, SUPPLIER_RETURN_PATH],
    group: "반품·교체·수리·폐기",
    need: "STOCK_OPERATE",
  },
  {
    key: "exchange",
    label: "교체해 주기",
    to: EXCHANGE_PATH,
    siblings: [CUSTOMER_RETURN_PATH, SUPPLIER_RETURN_PATH],
    group: "반품·교체·수리·폐기",
    need: "STOCK_OPERATE",
  },
  {
    key: "supplierReturn",
    label: "공급사 반품",
    to: SUPPLIER_RETURN_PATH,
    siblings: [CUSTOMER_RETURN_PATH, EXCHANGE_PATH],
    group: "반품·교체·수리·폐기",
    need: "STOCK_OPERATE",
  },
  {
    key: "repair",
    label: "수리",
    to: REPAIR_OUT_PATH,
    paths: [REPAIR_IN_PATH],
    group: "반품·교체·수리·폐기",
    need: "STOCK_OPERATE",
  },
  {
    key: "disposal",
    label: "폐기 요청",
    to: DISPOSAL_PATH,
    group: "반품·교체·수리·폐기",
    need: "STOCK_OPERATE",
  },
];

/** 승인·확인 대기함: 모두에게 오는 일이라 바로가기 위에 늘 둔다. 이름은 권한에 따라 다르다(reviewsTitle). */
export const REVIEWS = { to: REVIEWS_PATH };

export const HOME = { label: "홈", to: "/" };

export function visibleTabs(permissions: string[], tabs: PageTab[]): PageTab[] {
  return tabs.filter((t) => permits(permissions, t));
}

export interface VisibleEntry {
  label: string;
  to: string;
  /** 이 줄을 강조할 주소. */
  paths: string[];
}

const titleOf = (tab: PageTab) => tab.title ?? tab.label;

/**
 * 그룹에서 볼 수 있는 메뉴 줄. 탭 묶음은 보이는 첫 탭으로 가고, 보이는 탭이 없으면 빠진다. 보이는 탭이 하나뿐이면 탭 줄이 없어
 * 묶음 이름을 볼 곳이 없으므로 그 화면의 제목을 쓴다.
 */
export function visibleEntries(permissions: string[], group: MenuGroup): VisibleEntry[] {
  return group.entries.flatMap((entry) => {
    const tabs = visibleTabs(permissions, "tabs" in entry ? entry.tabs : [entry]);
    if (!tabs[0]) return [];
    return [
      {
        label: "tabs" in entry && tabs.length === 1 ? titleOf(tabs[0]) : entry.label,
        to: tabs[0].to,
        paths: tabs.flatMap((t) => [t.to, ...(t.paths ?? [])]),
      },
    ];
  });
}

/**
 * 목록 화면(메뉴의 줄과 그 탭)이면 그 화면의 제목. 처리·상세 화면과 홈은 undefined. canApprove는 대기함의 이름을 정한다
 * (목록 화면인지만 볼 때는 주지 않아도 된다).
 */
export function listTitle(pathname: string, canApprove = false): string | undefined {
  if (pathname === REVIEWS.to) return reviewsTitle(canApprove);
  if (DELETED_TABS.some((t) => t.to === pathname)) return "삭제된 문서";
  for (const entry of MENU_GROUPS.flatMap((g) => g.entries)) {
    const tab = ("tabs" in entry ? entry.tabs : [entry]).find((t) => t.to === pathname);
    if (tab) return titleOf(tab);
  }
  return undefined;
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
 * "입고"가 있으면 그것). candidates는 [고유 값, 주소들]. 길이가 같으면 먼저 온 후보가 이긴다.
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
