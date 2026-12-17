import { describe, expect, it } from "vitest";
import { formatAmount, plainAmount } from "./prices";

describe("금액 표시", () => {
  it("통화의 소수 자릿수까지 0으로 채우고, 더 자세한 소수는 자르지 않는다", () => {
    expect(formatAmount("1234.5000", 2)).toBe("1,234.50");
    expect(formatAmount("12", 2)).toBe("12.00");
    expect(formatAmount("12.2575", 2)).toBe("12.2575");
    expect(formatAmount("-1234567.00", 0)).toBe("-1,234,567");
    expect(formatAmount("", 2)).toBe("");
  });

  it("입력 칸에는 쉼표와 소수 끝의 0이 없는 값을 넣는다", () => {
    expect(plainAmount("1234567.5000")).toBe("1234567.5");
    expect(plainAmount("-4500000.00")).toBe("-4500000");
    expect(plainAmount(undefined)).toBe("");
  });
});
