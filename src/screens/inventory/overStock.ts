import { formatQuantity } from "../common/lists";
import { conditionLabel, type StockCondition } from "./inventory";
import { useLocationStock, type StockOwner } from "./StockLocationPicker";

/** 위치 재고와 견줄 수량 줄. 시리얼 줄은 그 위치의 장비만 고르므로 productId 없이 넘긴다. */
export interface StockLine {
  productId?: string;
  locationId?: string;
  stockCondition?: StockCondition;
  /** 타사 소유 재고면 그 업체. 없으면 자사다. */
  ownerPartnerId?: string;
  quantity: string;
}

const quantityOf = (line: StockLine) => {
  const n = Number(line.quantity);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * 같은 제품·위치·상태·소유인 줄(그 줄 포함)의 수량 합. 같은 재고에서 나가는 줄이 둘이면 줄마다 따로 견주어서는 합이 재고를
 * 넘어도 보이지 않는다. 제품이나 위치를 아직 고르지 않은 줄은 그 줄 수량만 준다.
 */
export function sameStockTotal(lines: readonly StockLine[], index: number): number {
  const line = lines[index];
  if (!line) return 0;
  if (!line.productId || !line.locationId) return quantityOf(line);
  return lines
    .filter(
      (l) =>
        l.productId === line.productId &&
        l.locationId === line.locationId &&
        l.stockCondition === line.stockCondition &&
        l.ownerPartnerId === line.ownerPartnerId,
    )
    .reduce((sum, l) => sum + quantityOf(l), 0);
}

/**
 * 수량 줄에 넣은 수가 고른 위치의 재고(그 상태·소유)보다 많으면 그 까닭("6 / 이 위치 정상 재고 5"). total(같은 제품·위치·
 * 상태인 줄의 합, `sameStockTotal`)이 그 줄 수량보다 크면 합계로 견준다("합계 6 / 이 위치 정상 재고 5"). 재고 있는 위치
 * 고르기와 같은 조회를 읽는다. 막지는 않는다: 읽어 둔 재고가 그새 바뀌었을 수 있어 마지막 검사는 서버가 한다. 시리얼 줄은
 * 그 위치의 장비만 고르므로 보지 않는다.
 */
export function useOverStock({
  productId,
  stockCondition,
  owner,
  locationId,
  quantity,
  total,
}: {
  productId?: string;
  stockCondition: StockCondition;
  owner?: StockOwner;
  locationId?: string;
  quantity: string;
  total?: number;
}) {
  const { byLocation, loaded } = useLocationStock(productId, stockCondition, owner);
  const wanted = Number(quantity);
  if (!loaded || !locationId || !Number.isFinite(wanted) || wanted <= 0) return undefined;
  const stock = byLocation.get(locationId)?.quantity ?? 0;
  const sum = Math.max(total ?? 0, wanted);
  if (sum <= stock) return undefined;
  const limit = `이 위치 ${conditionLabel(stockCondition)} 재고 ${formatQuantity(stock)}`;
  return sum > wanted
    ? `합계 ${formatQuantity(sum)} / ${limit}`
    : `${formatQuantity(wanted)} / ${limit}`;
}
