import { screen } from "@testing-library/react";
import { expect } from "vitest";
import { choose, documents, rechoose } from "../../test-rechoose";

rechoose(
  [
    {
      name: "S-61 직납의 발주 문서 → 발주 품목",
      path: "/stock/direct-delivery?documentId=sales",
      label: "발주 문서",
      typed: "D-1",
      option: /D-1/,
      fill: (ui) => choose(ui, "발주 품목", /^2번/),
      expectKept: () =>
        expect(screen.getByRole("combobox", { name: "발주 품목" })).toHaveDisplayValue(/^2번/),
    },
    {
      name: "S-61 차입 직납의 차입 문서 → 대차 품목",
      path: "/stock/direct-delivery?documentId=sales",
      label: "차입 문서",
      typed: "LN-7",
      option: /LN-7/,
      before: async (ui) => ui.click(await screen.findByRole("radio", { name: "차입" })),
      fill: (ui) => choose(ui, "대차 품목", /^2\./),
      expectKept: () =>
        expect(screen.getByRole("combobox", { name: "대차 품목" })).toHaveDisplayValue(/^2\./),
    },
  ],
  {
    "/project/trade-document/sales": {
      ...documents[0],
      id: "sales",
      tradeType: "SALES",
      // 직납 발주는 매출과 같은 프로젝트에서 찾는다.
      project: { id: "P-1", projectCode: "P-1", projectName: "현장" },
      lines: [documents[0]!.lines[0]],
    },
  },
);
