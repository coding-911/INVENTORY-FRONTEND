import type { Permission } from "../../auth/can";
import { INTEGRITY_PATH } from "../admin/integrity";
import { REVIEWS_PATH } from "../admin/reviews";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { CURRENCIES_PATH } from "../cost/currencies";
import { EQUIPMENT_PATH, PRE_CUTOVER_PATH } from "../equipment/equipment";
import { CLOSING_PATH } from "../inventory/closing";
import {
  INSPECTION_PATH,
  ISSUE_PATH,
  OPENING_PATH,
  RECEIPT_PATH,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  TRANSFER_PATH,
  UNPLANNED_RECEIPT_PATH,
} from "../inventory/inventory";
import { STOCK_COUNTS_PATH } from "../inventory/stockCounts";
import { PARTNERS_PATH } from "../partner/partners";
import { CATEGORIES_PATH } from "../product/categories";
import { PRODUCTS_PATH } from "../product/products";
import { DELETED_DOCUMENTS_PATH, PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import { ROLES_PATH } from "../user/roles";
import { USERS_PATH } from "../user/users";
import { WAREHOUSES_PATH } from "../warehouse/warehouses";

/**
 * 왼쪽 메뉴 (docs/screens/screen-list.md 3절). 업무로 묶고, 권한이 없는 항목은 숨긴다. paths는 이
 * 항목을 강조할 주소들이다(탭으로 묶은 화면, 흐름 안에서만 여는 화면 포함). 등록·상세처럼 아래 주소는
 * 앞부분이 같으면 함께 강조된다.
 */
export interface MenuItem {
  label: string;
  to: string;
  paths?: string[];
  need?: Permission | Permission[];
  /** 이 중 하나라도 있으면 보인다. 화면은 모두 열 수 있고 메뉴만 일할 사람에게 보일 때 쓴다(월 마감). */
  anyOf?: Permission[];
}

export interface MenuGroup {
  label: string;
  items: MenuItem[];
}

export const TOP_ITEMS: MenuItem[] = [
  { label: "홈", to: "/" },
  { label: "승인·확인", to: REVIEWS_PATH },
];

export const MENU_GROUPS: MenuGroup[] = [
  {
    label: "프로젝트",
    items: [
      { label: "프로젝트", to: PROJECTS_PATH },
      { label: "거래 문서", to: TRADE_DOCUMENTS_PATH, paths: [DELETED_DOCUMENTS_PATH] },
      { label: "배정", to: ALLOCATIONS_PATH },
    ],
  },
  {
    label: "창고",
    items: [
      { label: "재고", to: STOCK_PATH },
      { label: "장비", to: EQUIPMENT_PATH },
      { label: "처리 이력", to: TRANSACTIONS_PATH },
      { label: "실사", to: STOCK_COUNTS_PATH },
    ],
  },
  {
    label: "입출고 처리",
    items: [
      {
        label: "입고",
        to: RECEIPT_PATH,
        paths: [UNPLANNED_RECEIPT_PATH],
        need: "STOCK_OPERATE",
      },
      { label: "검수", to: INSPECTION_PATH, need: "STOCK_OPERATE" },
      { label: "위치 옮기기", to: TRANSFER_PATH, need: "STOCK_OPERATE" },
      { label: "출고", to: ISSUE_PATH, need: "STOCK_OPERATE" },
    ],
  },
  {
    label: "기준 정보",
    items: [
      { label: "제품", to: PRODUCTS_PATH, paths: [CATEGORIES_PATH] },
      { label: "거래처", to: PARTNERS_PATH },
      { label: "창고·위치", to: WAREHOUSES_PATH },
    ],
  },
  {
    label: "관리",
    items: [
      { label: "월 마감", to: CLOSING_PATH, anyOf: ["CLOSING", "STOCK_ADJUST"] },
      { label: "정합성 점검", to: INTEGRITY_PATH, need: "AUDIT_VIEW" },
    ],
  },
  {
    label: "설정",
    items: [
      { label: "사용자·역할", to: USERS_PATH, paths: [ROLES_PATH], need: "USER_MANAGE" },
      { label: "통화", to: CURRENCIES_PATH, need: "MASTER_MANAGE" },
      {
        label: "처음 시작",
        to: OPENING_PATH,
        paths: [PRE_CUTOVER_PATH],
        need: "STOCK_ADJUST",
      },
    ],
  },
];

function under(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** 지금 주소에 맞는 메뉴 항목. 앞부분이 가장 길게 맞는 항목(/stock/transactions는 재고가 아니라 처리 이력). */
export function activeItem(pathname: string): MenuItem | undefined {
  let best: MenuItem | undefined;
  let bestLength = -1;
  for (const item of [...TOP_ITEMS, ...MENU_GROUPS.flatMap((g) => g.items)]) {
    for (const path of [item.to, ...(item.paths ?? [])]) {
      if (under(pathname, path) && path.length > bestLength) {
        best = item;
        bestLength = path.length;
      }
    }
  }
  return best;
}
