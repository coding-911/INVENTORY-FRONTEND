import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { approverHandler, layoutHandlers } from "../../test-handlers";

// 장비 고르기가 있는 처리 폼이 모두 지키는 것: 같은 제품·위치를 다시 골라도 고른 장비가 남고, 시리얼을 서버에서 찾는
// 동안에는 보내지 않는다.

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 200, totalCount });

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김재고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "재고" },
  permissions: ["STOCK_OPERATE", "STOCK_ADJUST"],
  mustChangePassword: false,
};
const UPS = { id: "p-ups", itemCode: "P-1", productName: "UPS", serialManaged: true };
const PDU = { id: "p-pdu", itemCode: "P-2", productName: "PDU", serialManaged: true };
const place = (locationCode: string) => ({
  id: `l-${locationCode}`,
  locationCode,
  locationName: "선반",
  locationType: "INTERNAL",
  isActive: true,
});
const PLACES = [place("A-01"), place("B-01")];
const DOC = {
  id: "doc",
  documentNo: "D-1",
  documentDate: "2026-12-01",
  tradeType: "SALES",
  status: "CONFIRMED",
  partner: { id: "pt", partnerName: "고객사" },
  lines: [
    {
      id: "line",
      lineNo: 1,
      product: UPS,
      route: "WAREHOUSE",
      quantity: 5,
      fulfilledQuantity: 0,
      remainingQuantity: 5,
    },
  ],
};
const loanOf = (direction: "IN" | "OUT", movedQuantity: number) => ({
  id: "loan",
  loanNo: "LN-1",
  direction,
  partner: { id: "pt", partnerName: "버티브" },
  settlementMethod: "IN_KIND",
  status: "OPEN",
  approval: { status: "APPROVED" },
  lines: [{ id: "ll", lineNo: 1, product: UPS, quantity: 5, movedQuantity, settledQuantity: 0 }],
  changes: [],
  settlements: [],
  version: 1,
});
const CLOSED_TRANSACTION = {
  id: "tx",
  transactionNo: "ST-1",
  transactionType: "RECEIPT",
  businessDate: "2026-11-20",
  status: "POSTED",
  reversedBy: [],
  lines: [],
};
const PICKED = { id: "e1", serialNo: "SN-001", status: "IN_STOCK", ownerType: "OWN" };

let loan = loanOf("OUT", 0);
let tradeType = "SALES";

const server = setupServer(
  ...layoutHandlers,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/product", ({ request }) => {
    const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
    return page([UPS, PDU].filter((p) => p.itemCode.includes(keyword)));
  }),
  http.get("*/api/v1/product/:id", ({ params }) => ok([UPS, PDU].find((p) => p.id === params.id))),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
    return page(PLACES.filter((l) => l.locationCode.includes(keyword)));
  }),
  // 목록은 200대에서 잘렸고, 목록에 없는 시리얼을 물으면 답하지 않는다(찾는 중에 멈춘다).
  http.get("*/api/v1/equipment", ({ request }) =>
    new URL(request.url).searchParams.get("serialNo") ? new Promise(() => {}) : page([PICKED], 300),
  ),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/project/trade-document", () => page([{ ...DOC, tradeType }])),
  http.get("*/api/v1/project/trade-document/:id", () => ok({ ...DOC, tradeType })),
  http.get("*/api/v1/loan/:id", () => ok(loan)),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(CLOSED_TRANSACTION)),
  http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
    ok({ period: params.period, status: "CLOSED", events: [], unfinishedCountNos: [] }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

type UI = ReturnType<typeof userEvent.setup>;

/**
 * 검색해서 고른다. 고른 값과 다시 열었을 때 목록의 항목이 서로 다른 조회에서 온 것이 되게, 검색한 목록(한 건)이 온 뒤에
 * 누른다.
 */
async function search(ui: UI, label: string, keyword: string) {
  await ui.type(screen.getByRole("combobox", { name: label }), keyword);
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await ui.click(screen.getByRole("option", { name: new RegExp(`^${keyword}`) }));
}

/** 고른 칸을 다시 열어 같은 것을 또 누른다. */
async function chooseAgain(ui: UI, label: string, keyword: string) {
  // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
  await new Promise((r) => setTimeout(r, 350));
  await ui.click(screen.getByRole("combobox", { name: label }));
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
  await ui.click(screen.getByRole("option", { name: new RegExp(`^${keyword}`) }));
}

interface Case {
  name: string;
  path: string;
  /** 장비를 정하는 칸과 검색어. 순서대로 고른다. */
  fields: [label: string, keyword: string][];
  equipment: string;
  send: string;
  before?: (ui: UI) => Promise<void>;
  setUp?: () => void;
}

const CASES: Case[] = [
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
    name: "공급사 반품",
    path: "/stock/supplier-return?purchase=doc",
    setUp: () => (tradeType = "PURCHASE"),
    before: async (ui) => {
      await ui.click(await screen.findByRole("combobox", { name: "품목" }));
      await ui.click(await screen.findByRole("option", { name: /1번 · P-1/ }));
    },
    fields: [["보낼 위치", "A-01"]],
    equipment: "보낼 장비",
    send: "공급사에 반품",
  },
  {
    name: "재고 조정",
    path: "/stock/transactions/tx/adjustment",
    before: async (ui) => {
      await ui.click(await screen.findByRole("button", { name: "행 추가" }));
      await ui.type(screen.getByRole("textbox", { name: "1번 행 늘리기·줄이기 수량" }), "-1");
    },
    fields: [
      ["제품", "P-1"],
      ["위치", "A-01"],
    ],
    equipment: "뺄 장비",
    send: "조정하기",
  },
  {
    name: "대여 출고",
    path: "/stock/loans/loan/issue",
    setUp: () => (loan = loanOf("OUT", 0)),
    fields: [["출발 위치", "A-01"]],
    equipment: "장비",
    send: "내보내기",
  },
  {
    name: "대차 정산",
    path: "/stock/loans/loan/settle",
    setUp: () => (loan = loanOf("IN", 5)),
    fields: [
      ["동급 모델 (보내는 제품)", "P-2"],
      ["나가는 위치", "A-01"],
    ],
    equipment: "장비",
    send: "승인 요청",
  },
];

describe("장비 고르기가 있는 폼", () => {
  it.each(CASES)(
    "$name: 같은 제품·위치를 다시 골라도 장비가 남고, 시리얼을 찾는 동안 보내지 않는다",
    async ({ path, fields, equipment, send, before, setUp }) => {
      setUp?.();
      render(
        <QueryClientProvider client={createQueryClient()}>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
        </QueryClientProvider>,
      );
      const ui = userEvent.setup();
      await before?.(ui);
      await screen.findByRole("combobox", { name: fields[0]![0] });
      for (const [label, keyword] of fields) await search(ui, label, keyword);

      const box = await screen.findByRole("combobox", { name: equipment });
      await waitFor(() => expect(box).toBeEnabled());
      await ui.click(box);
      await screen.findByRole("option", { name: "SN-001" });
      await ui.keyboard("SN-001{Enter}");
      const main = within(screen.getByRole("main"));
      expect(await main.findByText("SN-001")).toBeInTheDocument();
      for (const [label, keyword] of fields) {
        await chooseAgain(ui, label, keyword);
        expect(main.getByText("SN-001")).toBeInTheDocument();
      }

      const button = main.getByRole("button", { name: send });
      expect(button).toBeEnabled();
      await ui.type(screen.getByRole("combobox", { name: equipment }), "SN-002{Enter}");
      expect(await main.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
      await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
      // 막힌 동안에도 Tab이 건너뛰지 않는다.
      expect(button).toBeEnabled();
      button.focus();
      expect(button).toHaveFocus();
    },
    15_000,
  );
});
