import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// 피킹 리스트(FD9), 실사표(OP2).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김출고",
  permissions: ["STOCK_OPERATE"],
  mustChangePassword: false,
};
const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[]) => ok({ items, page: 1, size: 200, totalCount: items.length });

const UPS = { id: "p-ups", itemCode: "01230850", productName: "UPS 3kVA", unit: "EA" };
const CABLE = { id: "p-cable", itemCode: "C-100", productName: "케이블", unit: "M" };
const DOC = {
  id: "doc-1",
  documentNo: "SO-2026-0007",
  documentDate: "2026-12-01",
  partner: { id: "pa", partnerName: "한빛전자" },
  project: { id: "pj", projectCode: "P-1", projectName: "데이터센터" },
  lines: [
    { id: "l1", lineNo: 1, product: UPS, route: "WAREHOUSE", remainingQuantity: 2 },
    { id: "l2", lineNo: 2, product: CABLE, route: "WAREHOUSE", remainingQuantity: 30 },
    // 현장 직납과 다 내보낸 품목은 꺼내지 않는다.
    { id: "l3", lineNo: 3, product: CABLE, route: "DIRECT", remainingQuantity: 5 },
    { id: "l4", lineNo: 4, product: UPS, route: "WAREHOUSE", remainingQuantity: 0 },
  ],
};
const COUNT = {
  id: "sc-1",
  countNo: "SC-20261222-001",
  baseDate: "2026-12-22",
  status: "IN_PROGRESS",
  assignee: { id: "u2", name: "박실사" },
  scopes: [{ warehouse: { id: "w", warehouseName: "본사 창고" } }],
  bookHidden: true,
  lines: [
    {
      id: "c2",
      product: CABLE,
      serialManaged: false,
      location: { id: "lb", locationCode: "B-01" },
      stockCondition: "AVAILABLE",
      ownerType: "OWN",
      bookQuantity: null,
      serials: [],
    },
    {
      id: "c1",
      product: UPS,
      serialManaged: true,
      location: { id: "la", locationCode: "A-01" },
      stockCondition: "AVAILABLE",
      ownerType: "OWN",
      bookQuantity: null,
      serials: [],
    },
  ],
};
let stockUrls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok(params.id === UPS.id ? { ...UPS, serialManaged: true } : { ...CABLE, serialManaged: false }),
  ),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const url = new URL(request.url);
    stockUrls.push(url);
    return url.searchParams.get("productId") === UPS.id
      ? page([
          { location: { id: "la", locationCode: "A-01", locationName: "선반" }, quantity: 3 },
          { location: { id: "lb", locationCode: "B-02", locationName: "랙" }, quantity: 1 },
        ])
      : page([]);
  }),
  http.get("*/api/v1/inventory/stock-count/:id", () => ok(COUNT)),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  stockUrls = [];
  vi.restoreAllMocks();
});
afterAll(() => server.close());

function open(path: string) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

describe("피킹 리스트(FD9)", () => {
  it("창고 경유 잔량만 제품·수량·재고 있는 위치와 찍고, 시리얼 제품은 수량만큼 빈칸을 둔다", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    open("/print/picking?documentId=doc-1");
    const table = await screen.findByRole("table", { name: "피킹 리스트" });
    expect(screen.getByRole("heading", { name: "피킹 리스트 · SO-2026-0007" })).toBeInTheDocument();
    expect(screen.getByText("한빛전자")).toBeInTheDocument();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(await within(rows[0]!).findByText("A-01 선반 (3 EA)")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("B-02 랙 (1 EA)")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("2 EA")).toBeInTheDocument();
    expect(await within(rows[0]!).findByLabelText("시리얼 2개 적는 칸")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("자사 창고 재고 없음")).toBeInTheDocument();
    expect(within(rows[1]!).queryByLabelText(/시리얼/)).not.toBeInTheDocument();
    // 출고가 꺼내는 재고: 자사 창고의 자사 소유 정상 재고.
    const url = stockUrls.find((u) => u.searchParams.get("productId") === UPS.id)!;
    expect(url.searchParams.get("internalOnly")).toBe("true");
    expect(url.searchParams.get("stockCondition")).toBe("AVAILABLE");
    expect(url.searchParams.get("ownerType")).toBe("OWN");

    await userEvent.setup().click(screen.getByRole("button", { name: "인쇄" }));
    expect(print).toHaveBeenCalled();
  });

  it("출고 화면에서 고른 문서의 피킹 리스트를 새 탭으로 연다", async () => {
    server.use(
      http.get("*/api/v1/project/trade-document", () => page([])),
      http.get("*/api/v1/inventory/period-closing", () =>
        ok({ cutoverDate: "2026-01-01", items: [], page: 1, size: 200, totalCount: 0 }),
      ),
      http.get("*/api/v1/inventory/cutover", () => ok({ cutoverDate: "2026-01-01", locked: true })),
    );
    open("/stock/issue?documentId=doc-1");
    const link = await screen.findByRole("link", { name: "피킹 리스트 인쇄(새 탭)" });
    expect(link).toHaveAttribute("href", "/print/picking?documentId=doc-1");
    expect(link).toHaveAttribute("target", "_blank");
  });
});

describe("실사표(OP2)", () => {
  it("위치 순으로 제품·상태·소유를 찍고 장부 수량은 찍지 않으며, 센 수량·시리얼은 빈칸이다", async () => {
    open("/print/stock-count/sc-1");
    const table = await screen.findByRole("table", { name: "실사표" });
    expect(screen.getByText("박실사")).toBeInTheDocument();
    const head = within(table)
      .getAllByRole("columnheader")
      .map((c) => c.textContent);
    expect(head).toEqual(["위치", "제품", "상태 · 소유", "센 수량", "시리얼", "메모"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText("A-01")).toBeInTheDocument();
    expect(within(rows[0]!).getByLabelText("시리얼 적는 칸")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("B-01")).toBeInTheDocument();
    // 장부에 없던 것을 적을 빈 줄 5개.
    expect(rows).toHaveLength(2 + 5);
    expect(screen.queryByText("장부")).not.toBeInTheDocument();
  });
});
