import { screen } from "@testing-library/react";
import { expect } from "vitest";
import { choose, rechoose } from "../../test-rechoose";
import { daysBefore, today } from "../common/work";

rechoose(
  [
    {
      name: "S-84 초기 재고의 위치 → 상태",
      path: "/admin/opening",
      label: "위치",
      typed: "A-01",
      option: /^A-01/,
      fill: (ui) => choose(ui, "상태", /^불량$/),
      expectKept: () =>
        expect(screen.getByRole("combobox", { name: "상태" })).toHaveTextContent("불량"),
    },
  ],
  { "/inventory/cutover": { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 } },
);
