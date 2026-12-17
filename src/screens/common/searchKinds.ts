import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import {
  equipmentKeys,
  inventoryKeys,
  loanKeys,
  partnerKeys,
  productKeys,
  projectKeys,
  stockCountKeys,
  tradeDocumentKeys,
} from "../../api/invalidation";
import type { components } from "../../api/schema";
import { EQUIPMENT_PATH, equipmentStatusLabel, MIN_SERIAL_SEARCH } from "../equipment/equipment";
import {
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionTypeLabel,
} from "../inventory/inventory";
import { STOCK_COUNTS_PATH, stockCountStatusLabel } from "../inventory/stockCounts";
import { directionLabel, LOANS_PATH, loanStatusLabel } from "../loan/loans";
import { formatBizNo, PARTNERS_PATH, roleLabels } from "../partner/partners";
import { PRODUCTS_PATH } from "../product/products";
import {
  documentStatusLabel,
  projectLabel,
  PROJECTS_PATH,
  projectStatusLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
} from "../project/projects";
import { formatQuantity } from "./lists";

// 어디서든 검색(GlobalSearch)이 묻는 목록과 결과 정리. 따로 검색 API를 두지 않고 목록 API를 종류마다 한 번씩 부른다.

type Schemas = components["schemas"];

/** 이보다 짧으면 찾지 않는다. */
export const MIN_SEARCH = 2;
/** 종류마다 보이는 줄 수. */
const ROWS = 3;
/** 종류마다 받는 줄 수. 똑같은 것이 이름에 그 글자가 든 다른 것에 밀려 빠지지 않게 보이는 것보다 많이 받아 앞으로 옮긴다. */
const FETCHED = 50;

export interface SearchRow {
  /** 같은 이름의 다른 줄과 겹치지 않는 값. */
  key: string;
  /** 묶음 머리에 보이는 종류. */
  kind: string;
  to: string;
  title: string;
  /** 비슷한 것과 구별하는 한 줄. "모두 보기" 줄은 없다. */
  note?: string;
  /** 친 글자와 번호·이름이 똑같다. */
  exact: boolean;
}

export interface SearchGroup {
  kind: string;
  rows: SearchRow[];
  total: number;
  /** 받은 것 중 똑같은 것의 수. 보이는 줄보다 많을 수 있다. */
  exactCount: number;
  /** 받은 것 말고 똑같은 것이 더 있을 수 없다. */
  sure: boolean;
  /** 보인 것 말고도 더 있으면 같은 조건의 목록으로 가는 줄. */
  more?: SearchRow;
}

interface Found {
  items?: unknown[];
  totalCount?: number;
}

export interface SearchKind {
  label: string;
  /** 이 글자로 찾을 것이 있을 수 있는 목록인지. */
  canMatch: (text: string) => boolean;
  query: (text: string) => {
    queryKey: readonly unknown[];
    queryFn: (context: { signal: AbortSignal }) => Promise<Found>;
  };
  group: (text: string, found: Found) => SearchGroup;
}

// 서버가 대소문자를 가리지 않으므로(ILIKE) 똑같은지도 가리지 않고 본다.
const same = (value: string | undefined, text: string) =>
  !!value && value.trim().toLowerCase() === text.toLowerCase();
const join = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");
/** 목록마다 정해진 묶음 크기의 첫 쪽. */
const firstPage = { page: 1, size: FETCHED };

/**
 * 서버가 매기는 번호("ST-20261031-000001")에 들어 있을 수 있는 글자인지. 매긴 번호로만 찾는 목록은 다른 글자로 묻지 않는다.
 * 거꾸로 "ST-"로 시작한다고 다른 목록을 빼지는 않는다. 거래 문서번호와 시리얼은 사람이 마음대로 넣어 같은 글자로 시작할 수 있다.
 */
const inNumber = (prefix: string) => {
  const part = new RegExp(`^(?:${prefix[0]}?${prefix[1]}(?=-|$))?[\\d-]*$`, "i");
  return (text: string) => part.test(text);
};

function kindOf<T extends { id?: string }>(kind: {
  label: string;
  path: string;
  /** 목록 화면 주소의 검색어 이름. */
  param: string;
  canMatch?: (text: string) => boolean;
  query: (text: string) => {
    queryKey: readonly unknown[];
    queryFn: (context: { signal: AbortSignal }) => Promise<{ items?: T[]; totalCount?: number }>;
  };
  title: (item: T) => string;
  note: (item: T) => string;
  exact: (item: T, text: string) => boolean;
  /** 겹칠 수 없는 번호가 똑같은지. */
  unique?: (item: T, text: string) => boolean;
  /** 번호순으로 받는다. 똑같은 것들이 이어져 있어, 다른 것이 뒤따르면 더는 없다. */
  ordered?: boolean;
}): SearchKind {
  const { label, path } = kind;
  return {
    label,
    canMatch: kind.canMatch ?? (() => true),
    query: kind.query,
    group: (text, found) => {
      const all = ((found.items ?? []) as T[]).map((item) => ({
        key: `${path}/${item.id}`,
        kind: label,
        to: `${path}/${item.id}`,
        title: kind.title(item),
        note: kind.note(item),
        exact: kind.exact(item, text),
      }));
      const total = found.totalCount ?? all.length;
      const exactCount = all.filter((r) => r.exact).length;
      const passed = !!kind.ordered && exactCount > 0 && !all.at(-1)!.exact;
      const unique = ((found.items ?? []) as T[]).some((item) => kind.unique?.(item, text));
      const sure = total <= all.length || passed || unique;
      const rows = all.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, ROWS);
      return {
        kind: label,
        rows,
        total,
        exactCount,
        sure,
        more:
          total > rows.length
            ? {
                key: path,
                kind: label,
                to: `${path}?${new URLSearchParams({ [kind.param]: text })}`,
                title: `${label}에서 ${formatQuantity(total)}건 모두 보기`,
                exact: false,
              }
            : undefined,
      };
    },
  };
}

/** 묶음 순서. 번호·시리얼은 짧은 것이 앞에 오게 번호순으로 받아, 똑같은 것이 뒤에 더 붙은 것에 밀리지 않게 한다. */
const KINDS: SearchKind[] = [
  kindOf<Schemas["ProjectResponse"]>({
    label: "프로젝트",
    path: PROJECTS_PATH,
    param: "keyword",
    query: (keyword) => {
      const query = { keyword, ...firstPage };
      return {
        queryKey: projectKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/project", { params: { query }, signal })),
      };
    },
    title: projectLabel,
    note: (p) => join(p.customer?.partnerName, projectStatusLabel(p.status)),
    exact: (p, text) =>
      same(p.projectCode, text) || same(p.projectName, text) || same(projectLabel(p), text),
    unique: (p, text) => same(p.projectCode, text),
  }),
  kindOf<Schemas["TradeDocumentResponse"]>({
    label: "거래 문서",
    path: TRADE_DOCUMENTS_PATH,
    param: "documentNo",
    query: (documentNo) => {
      const query = { documentNo, ...firstPage, sort: ["documentNo,asc"] };
      return {
        queryKey: tradeDocumentKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/project/trade-document", { params: { query }, signal })),
      };
    },
    title: (d) => d.documentNo ?? "",
    note: (d) =>
      join(
        tradeTypeLabel(d.tradeType),
        d.partner?.partnerName,
        projectLabel(d.project),
        documentStatusLabel(d.status),
      ),
    exact: (d, text) => same(d.documentNo, text),
    ordered: true,
  }),
  kindOf<Schemas["EquipmentResponse"]>({
    label: "장비",
    path: EQUIPMENT_PATH,
    param: "serialNo",
    canMatch: (text) => text.length >= MIN_SERIAL_SEARCH,
    query: (serialNo) => {
      const query = { serialNo, ...firstPage, sort: ["serialNo,asc"] };
      return {
        queryKey: equipmentKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/equipment", { params: { query }, signal })),
      };
    },
    title: (e) => e.serialNo ?? "",
    note: (e) =>
      join(
        `${e.product?.itemCode ?? ""} ${e.product?.productName ?? ""}`.trim(),
        equipmentStatusLabel(e.status),
        projectLabel(e.project) || e.currentLocation?.locationName,
      ),
    exact: (e, text) => same(e.serialNo, text),
    ordered: true,
  }),
  kindOf<Schemas["LoanDocumentResponse"]>({
    label: "대차",
    path: LOANS_PATH,
    param: "loanNo",
    canMatch: inNumber("LN"),
    query: (loanNo) => {
      const query = { loanNo, ...firstPage };
      return {
        queryKey: loanKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/loan", { params: { query }, signal })),
      };
    },
    title: (l) => l.loanNo ?? "",
    note: (l) =>
      join(
        directionLabel(l.direction),
        l.partner?.partnerName,
        projectLabel(l.project),
        loanStatusLabel(l.status),
      ),
    exact: (l, text) => same(l.loanNo, text),
    unique: (l, text) => same(l.loanNo, text),
  }),
  kindOf<Schemas["StockTransactionResponse"]>({
    label: "처리 이력",
    path: TRANSACTIONS_PATH,
    param: "transactionNo",
    canMatch: inNumber("ST"),
    query: (transactionNo) => {
      const query = { transactionNo, ...firstPage };
      return {
        queryKey: inventoryKeys.transactionList(query),
        queryFn: async ({ signal }) =>
          unwrap(
            await api.GET("/api/v1/inventory/stock-transaction", { params: { query }, signal }),
          ),
      };
    },
    title: (t) => t.transactionNo ?? "",
    note: (t) =>
      join(
        transactionTypeLabel(t.transactionType),
        t.businessDate,
        t.counterpartyPartner?.partnerName,
        transactionStatusLabel(t.status),
      ),
    exact: (t, text) => same(t.transactionNo, text),
    unique: (t, text) => same(t.transactionNo, text),
  }),
  kindOf<Schemas["StockCountResponse"]>({
    label: "재고 실사",
    path: STOCK_COUNTS_PATH,
    param: "countNo",
    canMatch: inNumber("SC"),
    query: (countNo) => {
      const query = { countNo, ...firstPage };
      return {
        queryKey: stockCountKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/inventory/stock-count", { params: { query }, signal })),
      };
    },
    title: (c) => c.countNo ?? "",
    note: (c) =>
      join(
        c.baseDate && `기준일 ${c.baseDate}`,
        c.assignee?.name && `담당 ${c.assignee.name}`,
        stockCountStatusLabel(c.status),
      ),
    exact: (c, text) => same(c.countNo, text),
    unique: (c, text) => same(c.countNo, text),
  }),
  kindOf<Schemas["ProductResponse"]>({
    label: "제품",
    path: PRODUCTS_PATH,
    param: "keyword",
    query: (keyword) => {
      const query = { keyword, ...firstPage };
      return {
        queryKey: productKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/product", { params: { query }, signal })),
      };
    },
    title: (p) => `${p.itemCode ?? ""} ${p.productName ?? ""}`.trim(),
    note: (p) =>
      join(p.category?.name, p.manufacturer, p.modelName, p.isActive === false && "사용 중지"),
    exact: (p, text) =>
      same(p.itemCode, text) || same(p.productName, text) || same(p.modelName, text),
    unique: (p, text) => same(p.itemCode, text),
  }),
  kindOf<Schemas["PartnerResponse"]>({
    label: "거래처",
    path: PARTNERS_PATH,
    param: "keyword",
    query: (keyword) => {
      const query = { keyword, ...firstPage };
      return {
        queryKey: partnerKeys.list(query),
        queryFn: async ({ signal }) =>
          unwrap(await api.GET("/api/v1/partner", { params: { query }, signal })),
      };
    },
    title: (p) => p.partnerName ?? "",
    note: (p) =>
      join(roleLabels(p.roles), formatBizNo(p.businessRegNo), p.isActive === false && "사용 중지"),
    // 사업자등록번호는 서버처럼 하이픈을 빼고 맞춘다.
    exact: (p, text) =>
      same(p.partnerName, text) || same(p.businessRegNo, text.replaceAll("-", "")),
    unique: (p, text) => same(p.businessRegNo, text.replaceAll("-", "")),
  }),
];

/** 이 글자로 물을 목록. 짧으면 아무것도 묻지 않는다. */
export function searchKinds(text: string): SearchKind[] {
  return text.length < MIN_SEARCH ? [] : KINDS.filter((k) => k.canMatch(text));
}

/**
 * 목록 하나의 조회. 캐시 키는 목록 화면과 같은 꼴이라 처리 뒤의 무효화가 여기에도 걸린다. 실패하면 거듭 부르지 않고(다 올 때까지
 * 결과를 못 보인다) 인터넷이 끊겨 있어도 바로 실패해 알린다.
 */
export function searchQuery(kind: SearchKind, text: string) {
  return {
    ...kind.query(text),
    staleTime: 10_000,
    retry: false,
    networkMode: "always" as const,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  };
}

/** 찾은 것이 있는 묶음만. 똑같은 것이 있는 묶음이 먼저다. 못 읽은 목록(undefined)은 뺀다. */
export function searchGroups(
  kinds: SearchKind[],
  text: string,
  found: (Found | undefined)[],
): SearchGroup[] {
  const hasExact = (group: SearchGroup) => group.rows.some((r) => r.exact);
  return kinds
    .flatMap((kind, i) => (found[i] ? [kind.group(text, found[i])] : []))
    .filter((group) => group.rows.length > 0)
    .sort((a, b) => Number(hasExact(b)) - Number(hasExact(a)));
}

/**
 * 결과가 오기 전에 누른 Enter가 열 것: 번호·이름이 똑같은 것이 하나뿐일 때만. 없으면(등록되지 않은 시리얼) 찾은 것이 하나여도 열지
 * 않는다. 스캔한 것으로 알고 다른 장비를 처리하게 된다. 여럿이거나(같은 시리얼의 다른 제품, 거래처가 다른 같은 문서번호) 받은 줄 밖에
 * 더 있을 수 있으면 보고 고르게 둔다.
 */
export function onlyMatch(groups: SearchGroup[]): SearchRow | undefined {
  const count = groups.reduce((sum, g) => sum + g.exactCount, 0);
  if (count !== 1 || !groups.every((g) => g.sure)) return undefined;
  return groups.flatMap((g) => g.rows).find((r) => r.exact);
}
