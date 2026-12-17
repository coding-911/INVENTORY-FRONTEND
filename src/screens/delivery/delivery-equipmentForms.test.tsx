import { screen } from "@testing-library/react";
import { documentOf, equipmentForms } from "../../test-equipmentForms";

const PURCHASE = documentOf("PURCHASE");

equipmentForms(
  [
    {
      name: "공급사 반품",
      path: "/stock/supplier-return?purchase=doc",
      before: async (ui) => {
        await ui.click(await screen.findByRole("combobox", { name: "품목" }));
        await ui.click(await screen.findByRole("option", { name: /1번 · P-1/ }));
      },
      fields: [["보낼 위치", "A-01"]],
      equipment: "보낼 장비",
      send: "공급사에 반품",
    },
  ],
  {
    "/project/trade-document": { items: [PURCHASE], page: 1, size: 20, totalCount: 1 },
    "/project/trade-document/doc": PURCHASE,
  },
);
