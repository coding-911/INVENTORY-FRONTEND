import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { toLoanQuery } from "../loan/loans";

// S-22 제품 상세의 사용 현황(U5-12).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const P1 = "0195f0b2-0000-7000-8000-0000000000b1";
const PRODUCT = {
  id: P1,
  itemCode: "01230850",
  productName: "UPS 3kVA",
  category: { id: "0195f0b2-0000-7000-8000-0000000000c1", code: "UPS", name: "UPS" },
  unit: "EA",
  serialManaged: true,
  isActive: true,
  hasHistory: true,
  createdAt: "2026-12-01T01:00:00Z",
  updatedAt: "2026-12-01T01:00:00Z",
  version: 2,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const count = (totalCount: number) => ok({ items: [], page: 1, size: 1, totalCount });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let stock: unknown[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", () => count(0)),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ items: stock, page: 1, size: 1, totalCount: stock.length });
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return count(2);
  }),
  http.get("*/api/v1/allocation", ({ request }) => {
    urls.push(new URL(request.url));
    return count(3);
  }),
  http.get("*/api/v1/loan", ({ request }) => {
    urls.push(new URL(request.url));
    return count(1);
  }),
  http.get("*/api/v1/product/bundle", ({ request }) => {
    urls.push(new URL(request.url));
    return count(4);
  }),
  http.get("*/api/v1/product/:id/change", () => count(0)),
  http.get("*/api/v1/product/:id", () => ok(PRODUCT)),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
  stock = [];
});
afterAll(() => server.close());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const sent = (path: string) => urls.find((u) => u.pathname === path)!.searchParams;

describe("S-22 제품 사용 현황 (U5-12)", () => {
  it("재고·문서·배정·대차·묶음 수를 보이고, 숫자는 그 제품 조건의 목록으로 간다", async () => {
    stock = [
      {
        product: { id: P1, itemCode: "01230850", productName: "UPS 3kVA" },
        quantity: 9,
        conditionQuantities: { AVAILABLE: 6, INSPECTION: 3, DEFECTIVE: 1 },
        allocatedQuantity: 4,
        allocatableQuantity: 2,
      },
    ];
    open(`/products/${P1}`);
    const summary = await screen.findByLabelText("사용 현황");
    const link = async (name: string) => within(summary).findByRole("link", { name });

    expect(await link("6 EA")).toHaveAttribute("href", `/stock?productId=${P1}`);
    expect(await link("3 EA")).toBeInTheDocument();
    expect(await link("2 EA")).toBeInTheDocument();
    expect(await link("2건")).toHaveAttribute(
      "href",
      `/trade-documents?productId=${P1}&status=DRAFT&status=CONFIRMED`,
    );
    expect(await link("3건")).toHaveAttribute("href", `/allocations?productId=${P1}`);
    expect(await link("1건")).toHaveAttribute("href", `/stock/loans?productId=${P1}&status=OPEN`);
    expect(await link("4건")).toHaveAttribute("href", `/bundles?productId=${P1}`);

    // 건수만 읽는다.
    expect(sent("/api/v1/inventory/stock").get("groupBy")).toBe("PRODUCT");
    expect(sent("/api/v1/inventory/stock").get("productId")).toBe(P1);
    expect(sent("/api/v1/project/trade-document").getAll("status")).toEqual(["DRAFT", "CONFIRMED"]);
    expect(sent("/api/v1/allocation").getAll("status")).toEqual(["ACTIVE"]);
    expect(sent("/api/v1/loan").getAll("status")).toEqual(["OPEN"]);
    expect(sent("/api/v1/product/bundle").get("size")).toBe("1");
  });

  it("재고가 없으면 0이고, 읽지 못한 수는 '—'다", async () => {
    server.use(
      http.get("*/api/v1/loan", () =>
        HttpResponse.json(
          { status: 500, code: "INTERNAL_ERROR", message: "오류", data: null },
          { status: 500 },
        ),
      ),
    );
    open(`/products/${P1}`);
    const summary = await screen.findByLabelText("사용 현황");
    expect(await within(summary).findAllByRole("link", { name: "0 EA" })).toHaveLength(3);
    const loans = within(summary).getByText("열린 대차").closest("div")!;
    expect(loans).toHaveTextContent("열린 대차—");
  });

  it("사용 중지 대화상자는 막는 수를 먼저 보인다", async () => {
    me = { ...ME, permissions: ["MASTER_MANAGE"] };
    stock = [
      {
        product: { id: P1 },
        quantity: 9,
        conditionQuantities: { AVAILABLE: 9 },
        allocatableQuantity: 9,
      },
    ];
    open(`/products/${P1}`);
    const summary = await screen.findByLabelText("사용 현황");
    await within(summary).findByRole("link", { name: "4건" });
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "01230850 사용 중지" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 사용 중지" });
    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent("아래가 남아 있으면 사용 중지할 수 없습니다");
    expect(
      within(alert)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["남은 재고 9", "진행 중인 거래 문서 2", "활성 배정 3", "열린 대차 1"]);
    // 최종 판단은 서버라 버튼은 막지 않는다.
    expect(within(dialog).getByRole("button", { name: "사용 중지" })).toBeEnabled();
  });
});

describe("대차 목록 주소", () => {
  it("제품 조건을 읽는다", () => {
    expect(toLoanQuery(new URLSearchParams(`productId=${P1}&status=OPEN`))).toMatchObject({
      productId: P1,
      status: ["OPEN"],
    });
  });
});
