import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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

const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  projectCode: "P-2026-000001",
  projectName: "본관",
};
const CABLE = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "Q1", productName: "케이블" };
const SERVER = { id: "0195f0b2-0000-7000-8000-0000000000f3", itemCode: "S1", productName: "서버" };
type Line = { lineNo: number; product: typeof CABLE; quantity: number; returnedQuantity: number };
const delivery = (no: string, route: string, lines: Line[]) => ({
  id: `0195f0b2-0000-7000-8000-0000000001e${no.slice(-1)}`,
  deliveryNo: no,
  status: "POSTED",
  deliveryDate: "2026-12-19",
  route,
  project: PROJECT,
  lines,
});
const WAREHOUSE_DL = delivery("DL-1", "WAREHOUSE", [
  { lineNo: 1, product: CABLE, quantity: 4, returnedQuantity: 0 },
  { lineNo: 2, product: SERVER, quantity: 1, returnedQuantity: 0 },
]);
const DIRECT_DL = delivery("DL-2", "DIRECT", [
  { lineNo: 1, product: CABLE, quantity: 3, returnedQuantity: 1 },
]);
/** 서버처럼 제품 조건이 있으면 그 제품 품목이 있는 회차만 준다. */
const wants = (d: typeof WAREHOUSE_DL, request: Request) => {
  const productId = new URL(request.url).searchParams.get("productId");
  return !productId || d.lines.some((l) => l.product.id === productId);
};

/** 목록 줄마다 [납품 번호, 품목, 수량]. */
async function rowsOf(table: HTMLElement) {
  const heads = within(table)
    .getAllByRole("columnheader")
    .map((h) => h.textContent);
  const at = (name: string) => heads.indexOf(name);
  const rows = (await within(table).findAllByRole("row")).slice(1);
  return rows.map((row) => {
    const cells = within(row)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    return [cells[at("납품 번호")], cells[at("품목")], cells[at("수량")]];
  });
}

/** 보낸 수량 − 반품: 진행표의 "납품"과 같은 기준. */
const netSum = (rows: (string | null | undefined)[][]) =>
  rows.reduce((sum, [, , qty]) => {
    const [, sent, returned] = /^(\d+)(?: \(반품 (\d+)\))?$/.exec(qty ?? "")!;
    return sum + Number(sent) - Number(returned ?? 0);
  }, 0);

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
  http.get("*/api/v1/project/:id", () => ok({ ...PROJECT, status: "ACTIVE" })),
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

  it("진행표가 연 제품 조건이면 그 제품의 품목·수량만 보여 진행표 납품과 합이 같고, 조건 빼기로 제품만 뺀다", async () => {
    // 창고 출고 한 회차에 케이블 4개와 서버 1대를 같이 보냈고, 케이블 3개는 현장 직납했다(반품 1).
    // 진행표 케이블 줄: 납품 = 4 + 3 − 1 = 6, 서버 줄: 납품 = 1.
    const progressDelivered = { [CABLE.id]: 6, [SERVER.id]: 1 };
    server.use(
      http.get("*/api/v1/delivery", ({ request }) => {
        urls.push(new URL(request.url));
        return page([WAREHOUSE_DL, DIRECT_DL].filter((d) => wants(d, request)));
      }),
      http.get("*/api/v1/product/:id", ({ params }) =>
        ok({ ...(params.id === SERVER.id ? SERVER : CABLE), isActive: true }),
      ),
    );
    const ui = userEvent.setup();
    const router = open(`/deliveries?projectId=${PROJECT.id}&productId=${CABLE.id}`);
    expect(
      await screen.findByText(
        "한 제품(Q1 케이블)만 보고 있습니다. 품목과 수량은 이 제품 것만 셉니다.",
      ),
    ).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "납품 회차 목록" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads.slice(3, 6)).toEqual(["경로", "품목", "수량"]);
    const cable = await rowsOf(table);
    expect(cable).toEqual([
      ["DL-1", "케이블", "4"],
      ["DL-2", "케이블", "3 (반품 1)"],
    ]);
    expect(netSum(cable)).toBe(progressDelivered[CABLE.id]);

    await ui.click(screen.getByRole("button", { name: "조건 빼기" }));
    await waitFor(() => expect(router.state.location.search).toBe(`?projectId=${PROJECT.id}`));
    // 제품 조건이 없으면 회차 전체를 센다.
    await waitFor(async () =>
      expect(await rowsOf(table)).toEqual([
        ["DL-1", "케이블 외 1", "5"],
        ["DL-2", "케이블", "3 (반품 1)"],
      ]),
    );
    expect(screen.queryByText(/만 보고 있습니다/)).not.toBeInTheDocument();
  });

  it("서버 줄의 납품 1을 누른 목록은 서버 한 대만 센다", async () => {
    server.use(
      http.get("*/api/v1/delivery", ({ request }) => {
        urls.push(new URL(request.url));
        return page([WAREHOUSE_DL, DIRECT_DL].filter((d) => wants(d, request)));
      }),
      http.get("*/api/v1/product/:id", () => ok({ ...SERVER, isActive: true })),
    );
    open(`/deliveries?projectId=${PROJECT.id}&productId=${SERVER.id}`);
    const table = await screen.findByRole("table", { name: "납품 회차 목록" });
    await waitFor(async () => expect(await rowsOf(table)).toEqual([["DL-1", "서버", "1"]]));
    expect(await screen.findByText(/^한 제품\(S1 서버\)만 보고 있습니다/)).toBeInTheDocument();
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
