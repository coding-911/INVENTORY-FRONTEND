import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { today } from "../common/work";

// S-60 창고 출고.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: true,
  isActive: true,
};
const CABLE = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "09990001",
  productName: "전원 케이블",
  serialManaged: false,
  isActive: true,
};
const ref = (p: typeof UPS) => ({ id: p.id, itemCode: p.itemCode, productName: p.productName });
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" },
  isActive: true,
};
const E1 = { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-001", status: "IN_STOCK" };
const E2 = { id: "0195f0b2-0000-7000-8000-00000000e002", serialNo: "SN-000", status: "IN_STOCK" };
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000e9",
  projectCode: "P-1",
  projectName: "서울",
};
const OTHER = {
  id: "0195f0b2-0000-7000-8000-0000000000ea",
  projectCode: "P-2",
  projectName: "부산",
};
// E1은 이 문서의 프로젝트, E2는 다른 프로젝트에 배정돼 있다.
const ALLOCATIONS = [
  {
    id: "0195f0b2-0000-7000-8000-0000000000f1",
    target: { type: "PROJECT", project: PROJECT },
    equipment: { id: E1.id },
  },
  {
    id: "0195f0b2-0000-7000-8000-0000000000f2",
    target: { type: "PROJECT", project: OTHER },
    equipment: { id: E2.id },
  },
];
const TX = "0195f0b2-0000-7000-8000-0000000000aa";

const DOC_ID = "0195f0b2-0000-7000-8000-0000000004d1";
const LINE_CABLE = "0195f0b2-0000-7000-8000-0000000004e1";
const LINE_UPS = "0195f0b2-0000-7000-8000-0000000004e2";
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "서울병원" };
const DOC = {
  id: DOC_ID,
  tradeType: "SALES",
  status: "CONFIRMED",
  documentNo: "SO-001",
  documentDate: "2026-12-01",
  partner: CUSTOMER,
  project: PROJECT,
  lines: [
    {
      id: LINE_CABLE,
      lineNo: 1,
      product: ref(CABLE),
      route: "WAREHOUSE",
      quantity: 10,
      fulfilledQuantity: 4,
      remainingQuantity: 6,
    },
    {
      id: LINE_UPS,
      lineNo: 2,
      product: ref(UPS),
      route: "WAREHOUSE",
      quantity: 2,
      fulfilledQuantity: 0,
      remainingQuantity: 2,
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000004e3",
      lineNo: 3,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 1,
      remainingQuantity: 1,
    },
  ],
};
const RESULT = {
  delivery: {
    id: "0195f0b2-0000-7000-8000-0000000005a1",
    deliveryNo: "DL-20261204-000001",
    salesDocument: { id: DOC_ID, documentNo: "SO-001" },
    customer: CUSTOMER,
    deliveryDate: "2026-12-04",
    route: "WAREHOUSE",
    status: "POSTED",
    transactionId: TX,
    lines: [],
  },
  transaction: { id: TX, transactionNo: "ST-20261204-000001", transactionType: "ISSUE" },
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let posts: { body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return page([DOC]);
  }),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([E2, E1]);
  }),
  http.get("*/api/v1/allocation", ({ request }) => {
    urls.push(new URL(request.url));
    return page(ALLOCATIONS);
  }),
);

function capture(respond?: () => Response) {
  server.use(
    http.post("*/api/v1/delivery/issue", async ({ request }) => {
      posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
      return respond ? respond() : ok(RESULT, 201);
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
  posts = [];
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

async function pick(
  ui: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  label: string,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-60 창고 출고", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/issue");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("매출 문서 상세의 출고 버튼으로 그 문서를 연다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/trade-documents/${DOC_ID}`);
    await userEvent.setup().click(await screen.findByRole("link", { name: "매출 SO-001 출고" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/issue"));
    expect(router.state.location.search).toBe(`?documentId=${DOC_ID}`);
    expect(await screen.findByRole("group", { name: "1번 품목" })).toBeInTheDocument();
  });

  it("확정 매출 문서 중 잔량이 남은 것을 찾고, 수량 품목만 보낸 뒤 납품 번호를 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open("/stock/issue");
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "출고할 문서" });
    await ui.click(await within(pending).findByRole("link", { name: "SO-001" }));
    const search = urls.find((u) => u.pathname.endsWith("/trade-document"))!.searchParams;
    expect(search.getAll("tradeType")).toEqual(["SALES"]);
    expect(search.getAll("status")).toEqual(["CONFIRMED"]);
    expect(search.get("hasRemaining")).toBe("true");
    expect(search.get("route")).toBe("WAREHOUSE");

    const cable = await screen.findByRole("group", { name: "1번 품목" });
    expect(screen.getByRole("group", { name: "2번 품목" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "3번 품목" })).not.toBeInTheDocument();
    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.type(screen.getByLabelText("납품 장소"), "본관 3층");
    await ui.click(screen.getByRole("button", { name: "출고" }));

    expect(
      await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "처리 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      tradeDocumentId: DOC_ID,
      place: "본관 3층",
      lines: [{ tradeLineId: LINE_CABLE, locationId: A01.id, quantity: 4 }],
    });
  });

  it("시리얼 제품은 그 위치의 정상 장비를 고르고, 고른 수가 수량이다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("group", { name: "2번 품목" });
    expect(within(ups).queryByLabelText("내보낼 수량")).not.toBeInTheDocument();
    expect(within(ups).getByRole("combobox", { name: "내보낼 장비" })).toBeDisabled();
    await pick(ui, ups, "위치", /^A-01/);
    // 이 프로젝트에 배정된 장비가 앞에 오고, 다른 프로젝트에 배정된 장비는 고를 수 없다.
    await ui.click(within(ups).getByRole("combobox", { name: "내보낼 장비" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "SN-001이 프로젝트 배정",
      "SN-000P-2 부산 배정",
    ]);
    expect(options[1]).toHaveAttribute("aria-disabled", "true");
    const allocation = urls.find((u) => u.pathname.endsWith("/allocation"))!.searchParams;
    expect(allocation.get("productId")).toBe(UPS.id);
    expect(allocation.getAll("status")).toEqual(["ACTIVE"]);
    await ui.click(options[0]!);
    const equipment = urls.find((u) => u.pathname.endsWith("/equipment"))!.searchParams;
    expect(equipment.get("productId")).toBe(UPS.id);
    expect(equipment.get("locationId")).toBe(A01.id);
    expect(equipment.getAll("status")).toEqual(["IN_STOCK"]);
    await ui.click(screen.getByRole("button", { name: "출고" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ tradeLineId: LINE_UPS, locationId: A01.id, quantity: 1, equipmentIds: [E1.id] }],
    });
  });

  it("수량이 없거나 잔량보다 많거나 위치가 없으면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("group", { name: "1번 품목" });
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText("내보낼 품목의 수량(시리얼 제품은 장비)을 하나 이상 넣어 주세요"),
    ).toBeInTheDocument();
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "7");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(await within(cable).findByText("잔량(6)보다 많습니다")).toBeInTheDocument();
    expect(within(cable).getByText("위치를 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("서버가 잔량 초과로 막으면 어느 품목인지 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(() =>
      fail(400, "DELIVERY_EXCEEDS_REMAINING", "서버 문구", {
        details: { tradeLineId: LINE_CABLE, lineNo: 1, remaining: 3, requested: 4 },
      }),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("group", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(
        "1번 품목: 잔량 3개인데 4개를 내보내려 했습니다. 문서를 다시 보고 수량을 줄여 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("정상 재고가 모자라면 오류 문구를 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(() => fail(400, "STOCK_INSUFFICIENT"));
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("group", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "2");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(await screen.findByText("재고가 부족합니다")).toBeInTheDocument();
  });

  it("STOCK_OPERATE가 있을 때만 바로가기와 재고 머리에 출고가 있다", async () => {
    server.use(http.get("*/api/v1/inventory/stock", () => page([])));
    me = withPermissions("STOCK_OPERATE");
    open("/stock");
    const nav = await screen.findByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "출고" })).toHaveAttribute("href", "/stock/issue");
    const header = screen.getByRole("main").querySelector("header")!;
    for (const name of ["입고", "출고", "위치 옮기기", "검수"]) {
      expect(within(header).getByRole("link", { name })).toBeInTheDocument();
    }
    cleanup();

    me = withPermissions();
    open("/stock");
    const nav2 = await screen.findByRole("navigation", { name: "주 메뉴" });
    expect(within(nav2).queryByRole("link", { name: "출고" })).not.toBeInTheDocument();
    const header2 = screen.getByRole("main").querySelector("header")!;
    expect(within(header2).queryByRole("link", { name: "출고" })).not.toBeInTheDocument();
  });
});
