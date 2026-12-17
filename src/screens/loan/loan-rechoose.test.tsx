import { screen } from "@testing-library/react";
import { expect } from "vitest";
import { PARTNER, products, rechoose } from "../../test-rechoose";

rechoose(
  [
    {
      name: "S-72 정산 방식의 매출서",
      path: "/stock/loans/loan-1/settlement-method",
      label: "매출서",
      typed: "D-1",
      option: /^D-1/,
      before: async (ui) => ui.click(await screen.findByRole("radio", { name: /^현물/ })),
      expectKept: () =>
        expect(screen.getByRole("combobox", { name: "매출서" })).toHaveValue("D-1 · 2026-12-01"),
    },
  ],
  {
    "/loan/loan-1": {
      id: "loan-1",
      loanNo: "LN-1",
      direction: "IN",
      partner: PARTNER,
      settlementMethod: "RETURN_ORIGINAL",
      status: "OPEN",
      lines: [
        { id: "ll", lineNo: 1, product: products[0], quantity: 5, movedQuantity: 5 },
        { id: "l2", lineNo: 2, product: products[1], quantity: 5, movedQuantity: 5 },
      ],
      version: 1,
    },
  },
);
