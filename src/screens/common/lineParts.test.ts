import { describe, expect, it, vi } from "vitest";
import { fillLineQuantities, overText } from "./lineParts";

describe("overText", () => {
  it("처음 넘은 한도로 '넣은 수 / 이름 한도'를 만들고, 넘지 않았으면 없다", () => {
    expect(overText(6, [["잔량", 5]])).toBe("6 / 잔량 5");
    expect(overText(5, [["잔량", 5]])).toBeUndefined();
    expect(
      overText(1200, [
        ["매출 잔량", 2000],
        ["발주 잔량", 1000],
      ]),
    ).toBe("1,200 / 발주 잔량 1,000");
    expect(overText(3, [])).toBeUndefined();
  });
});

describe("fillLineQuantities", () => {
  it("한도가 있는 줄만 그 수로 채우고, 한도가 없거나 0 이하인 줄은 건드리지 않는다", () => {
    const set = vi.fn();
    const lines = [{ max: 3 }, { max: undefined }, { max: 0 }, { max: 12 }];
    fillLineQuantities(lines, (line) => line.max, set);
    expect(set.mock.calls).toEqual([
      [lines[0], 0, "3"],
      [lines[3], 3, "12"],
    ]);
  });
});
