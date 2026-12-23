import { GLOSSARY } from "../common/glossary";
import type { StockBalance, StockCondition, StockQuery } from "./inventory";
import { STOCK_PATH } from "./inventory";

/** 상태 열의 뜻. 검수 대기만 뜻이 필요하다. */
export const CONDITION_HINTS: Partial<Record<StockCondition, string>> = {
  INSPECTION: GLOSSARY.received,
};

/** 제품 행을 펼쳐 읽는 재고 줄 수. 넘으면 위치별 보기로 보낸다. */
export const EXPAND_SIZE = 200;

/** 펼친 제품 행의 한 줄: 한 위치·한 소유의 상태별 수량. */
export interface LocationStock {
  key: string;
  location?: StockBalance["location"];
  warehouse?: StockBalance["warehouse"];
  ownerType?: StockBalance["ownerType"];
  ownerPartner?: StockBalance["ownerPartner"];
  quantities: Partial<Record<StockCondition, number>>;
}

/**
 * 재고 줄(제품·위치·상태·소유) → 위치별 줄. 같은 위치라도 소유가 다르면 다른 줄이다(타사 소유는 칩으로 보인다). 창고 이름,
 * 위치 코드 순이고 같은 위치면 자사가 먼저다. 창고가 없는 위치(수리처 등)는 뒤에 둔다.
 */
export function foldByLocation(rows: StockBalance[]): LocationStock[] {
  const byKey = new Map<string, LocationStock>();
  for (const row of rows) {
    const key = [row.location?.id ?? "", row.ownerType ?? "", row.ownerPartner?.id ?? ""].join("|");
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        location: row.location,
        warehouse: row.warehouse,
        ownerType: row.ownerType,
        ownerPartner: row.ownerPartner,
        quantities: {},
      };
      byKey.set(key, entry);
    }
    if (row.stockCondition) {
      entry.quantities[row.stockCondition] =
        (entry.quantities[row.stockCondition] ?? 0) + (row.quantity ?? 0);
    }
  }
  return [...byKey.values()].sort(
    (a, b) =>
      Number(!a.warehouse) - Number(!b.warehouse) ||
      (a.warehouse?.warehouseName ?? "").localeCompare(b.warehouse?.warehouseName ?? "", "ko") ||
      (a.location?.locationCode ?? "").localeCompare(b.location?.locationCode ?? "", "ko") ||
      Number(a.ownerType === "THIRD_PARTY") - Number(b.ownerType === "THIRD_PARTY") ||
      (a.ownerPartner?.partnerName ?? "").localeCompare(b.ownerPartner?.partnerName ?? "", "ko"),
  );
}

/** "본사 창고 · 1층 선반". 창고가 없는 위치(수리처·고객 현장)는 위치 이름만. */
export function placeLabel(stock: Pick<LocationStock, "warehouse" | "location">): string {
  return [
    stock.warehouse?.warehouseName,
    stock.location?.locationName ?? stock.location?.locationCode,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 펼친 행의 조회: 목록과 같은 필터에 이 제품, 묶지 않은 재고 줄 200개. */
export function expandQuery(query: StockQuery, productId: string): StockQuery {
  return {
    ...query,
    productId,
    groupBy: "NONE",
    page: 1,
    size: EXPAND_SIZE,
    sort: undefined,
  };
}

/** 창고별 보기의 주소 값(groupBy). 화면에만 있고 서버에는 제품별(PRODUCT)로 묻는다. */
export const BY_WAREHOUSE = "WAREHOUSE";

/** 창고별 보기의 창고 목록. */
export const STOCK_WAREHOUSES_PATH = `${STOCK_PATH}?groupBy=${BY_WAREHOUSE}`;

/** 창고별 보기에서 한 창고의 재고. */
export const warehouseStockPath = (warehouseId: string) =>
  `${STOCK_WAREHOUSES_PATH}&warehouseId=${warehouseId}`;

/** 위치별 보기에서 이 제품을 모두 보는 주소. 지금 필터는 두고 정렬·쪽은 뺀다. */
export function locationViewPath(search: URLSearchParams, productId: string): string {
  const next = new URLSearchParams(search);
  next.set("groupBy", "LOCATION");
  next.set("productId", productId);
  next.delete("sort");
  next.delete("page");
  return `${STOCK_PATH}?${next}`;
}

/**
 * 제품별 보기에서 배정·배정 가능과 상태별 수량이 다른 기준이 되는 필터(위치·창고·상태·자사 창고만)가 걸렸는지. 제품을 고르는
 * 필터(검색어·품목군·제품)는 같은 제품 전체를 보이므로 해당하지 않는다.
 */
export function narrowsQuantities(query: StockQuery): boolean {
  return (
    !!query.warehouseId ||
    !!query.locationId ||
    (query.stockCondition?.length ?? 0) > 0 ||
    query.internalOnly === true
  );
}
