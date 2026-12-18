import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-62 납품 현황의 제품·발주 문서 조건(U5-1 진행표, U5-7 처리 기록이 이 조건으로 연다).

const PO = "0195f0b2-0000-7000-8000-0000000000d2";
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let urls: URL[] = [];

const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/delivery", ({ request }) => {
    urls.push(new URL(request.url));
    return page([]);
  }),
  http.get("*/api/v1/product/:id", () => ok({ ...UPS, isActive: true })),
  http.get("*/api/v1/product", () => page([UPS])),
  http.get("*/api/v1/project", () => page([])),
  http.get("*/api/v1/project/trade-document/:id", () =>
    ok({ id: PO, tradeType: "PURCHASE", documentNo: "PO-1", status: "CONFIRMED", lines: [] }),
  ),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls = [];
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

describe("S-62 제품·발주 문서 조건", () => {
  it("주소의 제품 조건을 서버에 보내고 제품 칸에 보이며, 지우면 뺀다", async () => {
    const ui = userEvent.setup();
    const router = open(`/deliveries?productId=${UPS.id}`);
    const product = await screen.findByRole("combobox", { name: "제품" });
    await waitFor(() => expect(product).toHaveValue("0123 UPS"));
    expect(urls[0]!.searchParams.get("productId")).toBe(UPS.id);
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(router.state.location.search).not.toContain("productId"));
  });

  it("발주 문서 조건이면 그 문서의 직납 회차만 본다고 알리고, 모든 문서 보기로 뺀다", async () => {
    const ui = userEvent.setup();
    const router = open(`/deliveries?purchaseDocumentId=${PO}`);
    expect(
      await screen.findByText(/의 품목으로 현장 직납한 회차만 보고 있습니다/),
    ).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "PO-1" })).toHaveAttribute(
      "href",
      `/trade-documents/${PO}`,
    );
    expect(urls[0]!.searchParams.get("purchaseDocumentId")).toBe(PO);
    await ui.click(screen.getByRole("button", { name: "모든 문서 보기" }));
    await waitFor(() => expect(router.state.location.search).not.toContain("purchaseDocumentId"));
  });
});
