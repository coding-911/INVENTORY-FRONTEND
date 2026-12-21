import { describe, expect, it } from "vitest";
import { sameStockTotal, type StockLine } from "./overStock";

const line = (extra: Partial<StockLine>): StockLine => ({
  productId: "p1",
  locationId: "a",
  stockCondition: "AVAILABLE",
  quantity: "3",
  ...extra,
});

describe("sameStockTotal", () => {
  it("같은 제품·위치·상태인 줄의 수량을 더한다", () => {
    const lines = [line({}), line({}), line({ quantity: "2" })];
    expect(sameStockTotal(lines, 0)).toBe(8);
    expect(sameStockTotal(lines, 2)).toBe(8);
  });

  it("제품·위치·상태 가운데 하나라도 다르면 더하지 않는다", () => {
    const lines = [
      line({}),
      line({ productId: "p2" }),
      line({ locationId: "b" }),
      line({ stockCondition: "DEFECTIVE" }),
    ];
    expect(sameStockTotal(lines, 0)).toBe(3);
  });

  it("비었거나 숫자가 아닌 수량은 0으로 세고, 제품이나 위치를 고르지 않은 줄은 그 줄만 본다", () => {
    expect(sameStockTotal([line({}), line({ quantity: "" }), line({ quantity: "x" })], 0)).toBe(3);
    const unpicked = [line({ productId: undefined }), line({ productId: undefined })];
    expect(sameStockTotal(unpicked, 0)).toBe(3);
    expect(sameStockTotal([line({ locationId: undefined }), line({})], 0)).toBe(3);
    expect(sameStockTotal([], 0)).toBe(0);
  });
});
