import { screen } from "@testing-library/react";
import { expect } from "vitest";
import { choose, rechoose } from "../../test-rechoose";
import { daysBefore, today } from "../common/work";

rechoose(
  [
    {
      name: "S-85 기준일 전 납품의 프로젝트 → 매출서",
      path: "/admin/pre-cutover-delivery",
      label: "프로젝트",
      typed: "P-1",
      option: /^P-1/,
      fill: (ui) => choose(ui, "매출서 (선택)", /D-1/),
      expectKept: () =>
        expect(screen.getByRole("combobox", { name: "매출서 (선택)" })).toHaveDisplayValue(/^D-1 /),
    },
  ],
  { "/inventory/cutover": { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 } },
);
