import { screen } from "@testing-library/react";
import { documentOf, equipmentForms } from "../../test-equipmentForms";

equipmentForms(
  [
    {
      name: "출고",
      path: "/stock/issue?documentId=doc",
      fields: [["위치", "A-01"]],
      equipment: "내보낼 장비",
      send: "출고",
    },
    {
      name: "위치 옮기기",
      path: "/stock/transfer",
      fields: [
        ["제품", "P-1"],
        ["출발 위치", "A-01"],
      ],
      equipment: "옮길 장비",
      send: "옮기기",
    },
    {
      name: "폐기 요청",
      path: "/stock/disposal",
      fields: [
        ["제품", "P-1"],
        ["위치", "A-01"],
      ],
      equipment: "폐기할 장비",
      send: "폐기 요청",
    },
    {
      name: "수리 보내기",
      path: "/stock/repair-out",
      fields: [
        ["제품", "P-1"],
        ["보낼 위치", "A-01"],
      ],
      equipment: "보낼 장비",
      send: "수리 보내기",
    },
    {
      name: "수리 받기",
      path: "/stock/repair-in",
      fields: [
        ["수리처", "A-01"],
        ["제품", "P-1"],
      ],
      equipment: "받을 장비",
      send: "수리 받기",
    },
    {
      name: "재고 조정",
      path: "/stock/transactions/tx/adjustment",
      before: async (ui) => {
        await ui.click(await screen.findByRole("button", { name: "줄 추가" }));
        await ui.type(screen.getByRole("textbox", { name: "1번 줄 늘리기·줄이기 수량" }), "-1");
      },
      fields: [
        ["제품", "P-1"],
        ["위치", "A-01"],
      ],
      equipment: "뺄 장비",
      send: "조정하기",
    },
  ],
  {
    "/project/trade-document/doc": documentOf("SALES"),
    // 마감한 달의 처리.
    "/inventory/stock-transaction/tx": {
      id: "tx",
      transactionNo: "ST-1",
      transactionType: "RECEIPT",
      businessDate: "2026-11-20",
      status: "POSTED",
      reversedBy: [],
      lines: [],
    },
    "/inventory/period-closing/2026-11": {
      period: "2026-11",
      status: "CLOSED",
      events: [],
      unfinishedCountNos: [],
    },
    // 재고가 나가는 위치는 재고 있는 위치 고르기다. 재고가 없어도 위치는 고른다.
    "/inventory/stock": { items: [], page: 1, size: 200, totalCount: 0 },
  },
);
