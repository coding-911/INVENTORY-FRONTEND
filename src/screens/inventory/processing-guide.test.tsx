import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { describeChange } from "../admin/changes";
import { reasonCodeLabel, TRANSACTION_TYPES, transactionTypeLabel } from "./inventory";

// 처리 화면의 안내(U5-21)와 처리 이름(U5-22): 머리의 목적 한 줄, 입고 상태의 뜻과 풀릴 예정 배정, 화면과 같은 처리 이름.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "WAREHOUSE", name: "창고" },
  permissions: ["STOCK_OPERATE"],
  mustChangePassword: false,
};
const CABLE = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "09990001",
  productName: "전원 케이블",
  serialManaged: false,
  isActive: true,
};
const DOC_ID = "0195f0b2-0000-7000-8000-0000000003d1";
const LINE = "0195f0b2-0000-7000-8000-0000000003e1";
const OTHER_LINE = "0195f0b2-0000-7000-8000-0000000003e9";
const DOC = {
  id: DOC_ID,
  tradeType: "PURCHASE",
  status: "CONFIRMED",
  documentNo: "PO-001",
  documentDate: "2026-12-01",
  partner: { id: "0195f0b2-0000-7000-8000-0000000000d1", partnerName: "버티브" },
  project: { id: "0195f0b2-0000-7000-8000-0000000000e9", projectCode: "P-1", projectName: "서울" },
  lines: [
    {
      id: LINE,
      lineNo: 1,
      product: { id: CABLE.id, itemCode: CABLE.itemCode, productName: CABLE.productName },
      route: "WAREHOUSE",
      quantity: 10,
      fulfilledQuantity: 4,
      remainingQuantity: 6,
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

/** 그 발주 품목에 걸린 예정 배정. */
let plannedOn = { tradeLineId: LINE, plannedAllocated: 3 };
let availableCalls = 0;

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/product/:id", () => ok(CABLE)),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/allocation/available", () => {
    availableCalls++;
    return ok({
      productId: CABLE.id,
      availableQuantity: 0,
      owners: [],
      plannedCandidates: [
        {
          tradeLine: { id: plannedOn.tradeLineId, lineNo: 1, documentNo: "PO-001" },
          remainingQuantity: 6,
          plannedAllocated: plannedOn.plannedAllocated,
        },
      ],
    });
  }),
  // 목적 한 줄만 보는 화면은 목록이 비어 있어도 된다.
  http.get("*/api/v1/*", () => page([])),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  plannedOn = { tradeLineId: LINE, plannedAllocated: 3 };
  availableCalls = 0;
});
afterAll(() => server.close());

function open(path: string) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

describe("처리 화면 머리의 목적 한 줄", () => {
  it.each([
    {
      screen: "S-41 발주 입고",
      path: "/stock/receipt",
      purpose: /^확정된 발주서·선발주에서 받은 물건을 창고에 넣습니다/,
    },
    {
      screen: "S-42 발주 없이 입고",
      path: "/stock/unplanned-receipt",
      purpose: /^발주 없이 들어온 물건.*검수 대기로 넣습니다.*발주 잔량은 바뀌지 않습니다/,
    },
    {
      screen: "S-60 창고 출고",
      path: "/stock/issue",
      purpose: /^확정된 매출서의 창고 경유 품목을 창고 재고에서 고객사로 내보냅니다/,
    },
    {
      screen: "S-44 검수 판정(검수 대기)",
      path: "/stock/inspection",
      purpose: /^검수 대기 재고를 정상·불량으로 판정합니다/,
    },
    {
      screen: "S-44 검수 판정(정상 → 불량)",
      path: "/stock/inspection?from=AVAILABLE",
      purpose: /^보관 중 고장 난 정상 재고를 사유와 함께 불량으로 바꿉니다/,
    },
    {
      screen: "S-43 위치 옮기기",
      path: "/stock/transfer",
      purpose: /^자사 창고 안에서 재고를 다른 위치로 옮깁니다/,
    },
    {
      screen: "S-68 폐기 요청",
      path: "/stock/disposal",
      purpose: /^자사 창고의 자사 소유 불량 재고를 폐기해 달라고 승인자에게 요청합니다/,
    },
    {
      screen: "S-63 구성 묶음",
      path: "/stock/bundle-issue",
      purpose: /^확정된 매출서의 구성품 품목을 구성 묶음 세트 단위로 창고에서 고객사로/,
    },
    {
      screen: "S-61 현장 직납",
      path: "/stock/direct-delivery",
      purpose: /^공급사가 고객사로 바로 보낸 물건을.*창고 재고는 바뀌지 않습니다/,
    },
    {
      screen: "S-64 고객 반품",
      path: "/stock/customer-return",
      purpose: /^고객사에 납품한 물건을 돌려받아 검수 대기로 넣습니다/,
    },
    {
      screen: "S-67 교체해 주기",
      path: "/stock/exchange",
      purpose: /^고객사에 납품한 장비를 회수하고 같은 제품의 다른 장비를 보내 주는 것을/,
    },
    {
      screen: "S-65 공급사 반품",
      path: "/stock/supplier-return",
      purpose: /^발주로 받은 물건이나 발주 없이 입고한 물건을.*공급사에 돌려보냅니다/,
    },
    {
      screen: "S-66 수리 보내기",
      path: "/stock/repair-out",
      purpose: /^자사 창고의 정상·불량 재고를 수리처로 보냅니다/,
    },
    {
      screen: "S-66 수리 받기",
      path: "/stock/repair-in",
      purpose: /^수리처의 수리 중 재고를 자사 창고에 검수 대기로 받습니다/,
    },
  ])("$screen", async ({ path, purpose }) => {
    open(path);
    const heading = await screen.findByRole("heading", { level: 1 });
    // 목적은 머리(제목과 같은 header) 안 보조 줄에 하나만 있다. 따로 띄운 안내 상자로 두지 않는다.
    const meta = within(heading.closest("header")!).getByText(purpose);
    expect(meta).toBeVisible();
    expect(screen.getAllByText(purpose)).toHaveLength(1);
    expect(meta.closest(".MuiAlert-root")).toBeNull();
  });

  it("같은 탭 묶음에서 탭을 바꾸면 그 탭의 한 줄로 바뀐다", async () => {
    const ui = userEvent.setup();
    open("/stock/customer-return");
    await screen.findByRole("heading", { level: 1 });
    const header = () => screen.getByRole("heading", { level: 1 }).closest("header")!;
    expect(await within(header()).findByText(/^고객사에 납품한 물건을 돌려받아/)).toBeVisible();

    await ui.click(screen.getByRole("tab", { name: "교체해 주기" }));
    expect(await within(header()).findByText(/^고객사에 납품한 장비를 회수하고/)).toBeVisible();
    expect(within(header()).queryByText(/^고객사에 납품한 물건을 돌려받아/)).toBeNull();

    await ui.click(screen.getByRole("tab", { name: "공급사 반품" }));
    expect(await within(header()).findByText(/^발주로 받은 물건이나 발주 없이/)).toBeVisible();
    expect(within(header()).queryByText(/^고객사에 납품한 장비를 회수하고/)).toBeNull();
  });
});

describe("S-41 입고 상태", () => {
  async function openLine() {
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const line = await screen.findByRole("rowgroup", { name: "1번 품목" });
    return { line, condition: within(line).getByRole("combobox", { name: "상태" }) };
  }

  it("고르는 목록에 이름과 그 상태로 받으면 달라지는 것을 함께 보이고, 고른 칸에는 이름만 보인다", async () => {
    const ui = userEvent.setup();
    const { condition } = await openLine();
    expect(condition).toHaveTextContent(/^검수 대기$/);

    await ui.click(condition);
    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getByRole("option", { name: /^정상/ })).toHaveTextContent(
      "정상검수 없이 바로 배정·출고할 수 있습니다",
    );
    expect(within(listbox).getByRole("option", { name: /^검수 대기/ })).toHaveTextContent(
      "검수 대기검수 판정을 거쳐야 배정·출고할 수 있습니다",
    );
    expect(within(listbox).getByRole("option", { name: /^불량/ })).toHaveTextContent(
      /이 품목의 예정 배정이 받은 수량만큼 풀립니다/,
    );
    await ui.click(within(listbox).getByRole("option", { name: /^정상/ }));
    expect(condition).toHaveTextContent(/^정상$/);
    // 불량을 고르기 전에는 예정 배정을 읽지 않는다.
    expect(availableCalls).toBe(0);
  });

  it("예정 배정이 걸린 품목에서 불량을 고르면 풀릴 수를 경고한다", async () => {
    const ui = userEvent.setup();
    const { line, condition } = await openLine();
    await ui.click(condition);
    await ui.click(await screen.findByRole("option", { name: /^불량/ }));
    expect(condition).toHaveTextContent(/^불량$/);

    // 수량을 넣기 전에는 걸린 예정 배정 수를, 넣으면 그중 풀릴 수(받은 불량 수와 예정 배정 중 적은 것)를 보인다.
    expect(await within(line).findByText("예정 배정 3개 중 받은 수량만큼 풀립니다")).toBeVisible();
    expect(condition).toHaveAccessibleDescription("예정 배정 3개 중 받은 수량만큼 풀립니다");
    await ui.type(within(line).getByLabelText("받은 수량"), "2");
    expect(condition).toHaveAccessibleDescription("예정 배정 2개가 풀립니다");
    await ui.clear(within(line).getByLabelText("받은 수량"));
    await ui.type(within(line).getByLabelText("받은 수량"), "5");
    expect(condition).toHaveAccessibleDescription("예정 배정 3개가 풀립니다");

    // 다른 상태로 바꾸면 경고가 사라진다.
    await ui.click(condition);
    await ui.click(await screen.findByRole("option", { name: /^검수 대기/ }));
    expect(within(line).queryByText(/예정 배정 \d+개/)).not.toBeInTheDocument();
    expect(condition).not.toHaveAccessibleDescription(/예정 배정/);
  });

  it("그 품목에 예정 배정이 없으면 불량을 골라도 경고하지 않는다", async () => {
    plannedOn = { tradeLineId: OTHER_LINE, plannedAllocated: 4 };
    const ui = userEvent.setup();
    const { line, condition } = await openLine();
    await ui.click(condition);
    await ui.click(await screen.findByRole("option", { name: /^불량/ }));
    await ui.type(within(line).getByLabelText("받은 수량"), "2");
    await expect.poll(() => availableCalls).toBe(1);
    expect(within(line).queryByText(/예정 배정 \d+개/)).not.toBeInTheDocument();
  });
});

describe("처리 이름", () => {
  it("처리 화면이 있는 유형은 화면 이름으로 부른다", () => {
    expect(transactionTypeLabel("UNPLANNED_RECEIPT")).toBe("발주 없이 입고");
    expect(transactionTypeLabel("TRANSFER")).toBe("위치 옮기기");
    expect(transactionTypeLabel("REVERSAL")).toBe("처리 취소");
    // 처리 이력 유형 필터에서 이름이 겹치지 않는다.
    const labels = TRANSACTION_TYPES.map((t) => t.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("낯선 말 대신 흔한 말을 쓴다", () => {
    expect(reasonCodeLabel("OTHER")).toBe("기타");
    expect(describeChange({ field: "deleted", newValue: "false" }).item).toBe("되살리기");
    expect(describeChange({ field: "deleted", newValue: "true" }).item).toBe("삭제");
  });
});
