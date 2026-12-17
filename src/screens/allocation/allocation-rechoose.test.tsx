import { screen } from "@testing-library/react";
import { expect } from "vitest";
import { PARTNER, rechoose } from "../../test-rechoose";

rechoose(
  [
    {
      name: "S-51 배정하기의 제품 → 소유",
      path: "/allocations/new?productId=C-1",
      label: "제품",
      option: /^C-1/,
      fill: async (ui) =>
        ui.click(await screen.findByRole("radio", { name: "타사(버티브) 고르기" })),
      expectKept: () =>
        expect(screen.getByRole("radio", { name: "타사(버티브) 고르기" })).toBeChecked(),
    },
  ],
  {
    "/allocation/available": {
      productId: "C-1",
      availableQuantity: 5,
      owners: [
        { ownerType: "OWN", stockQuantity: 3, allocatedQuantity: 0, availableQuantity: 3 },
        {
          ownerType: "THIRD_PARTY",
          ownerPartner: PARTNER,
          stockQuantity: 2,
          allocatedQuantity: 0,
          availableQuantity: 2,
        },
      ],
    },
  },
);
