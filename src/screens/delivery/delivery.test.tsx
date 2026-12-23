import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { today } from "../common/work";

// S-61 현장 직납, S-62 납품 현황·회차 상세.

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
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000e9",
  projectCode: "P-1",
  projectName: "서울",
};
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "서울병원" };
const SUPPLIER = { id: "0195f0b2-0000-7000-8000-0000000000d3", partnerName: "버티브" };

const SO_ID = "0195f0b2-0000-7000-8000-0000000004d1";
const SO_CABLE = "0195f0b2-0000-7000-8000-0000000004e1";
const SO_UPS = "0195f0b2-0000-7000-8000-0000000004e2";
const SO = {
  id: SO_ID,
  tradeType: "SALES",
  status: "CONFIRMED",
  documentNo: "SO-101",
  documentDate: "2026-12-01",
  partner: CUSTOMER,
  project: PROJECT,
  lines: [
    {
      id: SO_CABLE,
      lineNo: 1,
      product: ref(CABLE),
      route: "DIRECT",
      quantity: 5,
      remainingQuantity: 5,
    },
    {
      id: SO_UPS,
      lineNo: 2,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 2,
      remainingQuantity: 2,
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000004e3",
      lineNo: 3,
      product: ref(CABLE),
      route: "WAREHOUSE",
      quantity: 3,
      remainingQuantity: 3,
    },
  ],
};
const PO_ID = "0195f0b2-0000-7000-8000-0000000006d1";
const PO_CABLE = "0195f0b2-0000-7000-8000-0000000006e1";
const PO_UPS_1 = "0195f0b2-0000-7000-8000-0000000006e2";
const PO_UPS_2 = "0195f0b2-0000-7000-8000-0000000006e3";
// UPS는 직납 품목이 둘이라 품목을 골라야 하고, 케이블은 하나라 바로 골린다.
const PO = {
  id: PO_ID,
  tradeType: "PURCHASE",
  status: "CONFIRMED",
  documentNo: "PO-001",
  documentDate: "2026-11-20",
  partner: SUPPLIER,
  project: PROJECT,
  lines: [
    {
      id: PO_CABLE,
      lineNo: 1,
      product: ref(CABLE),
      route: "DIRECT",
      quantity: 4,
      remainingQuantity: 4,
    },
    {
      id: PO_UPS_1,
      lineNo: 2,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 2,
      remainingQuantity: 2,
    },
    {
      id: PO_UPS_2,
      lineNo: 3,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 1,
      remainingQuantity: 1,
    },
  ],
};

const DIRECT_ID = "0195f0b2-0000-7000-8000-0000000005d1";
const WAREHOUSE_ID = "0195f0b2-0000-7000-8000-0000000005d2";
const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const EQUIPMENT = { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-9" };
const DIRECT = {
  id: DIRECT_ID,
  deliveryNo: "DL-20261204-000002",
  route: "DIRECT",
  status: "POSTED",
  deliveryDate: "2026-12-04",
  place: "현장 A동",
  project: PROJECT,
  salesDocument: { id: SO_ID, documentNo: "SO-101" },
  customer: CUSTOMER,
  version: 3,
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000007a1",
      lineNo: 1,
      salesLine: { id: SO_CABLE, lineNo: 1 },
      product: ref(CABLE),
      purchaseLine: { id: PO_CABLE, lineNo: 1, documentId: PO_ID, documentNo: "PO-001" },
      quantity: 3,
      returnedQuantity: 0,
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000007a2",
      lineNo: 2,
      salesLine: { id: SO_UPS, lineNo: 2 },
      product: ref(UPS),
      purchaseLine: { id: PO_UPS_2, lineNo: 3, documentId: PO_ID, documentNo: "PO-001" },
      equipment: EQUIPMENT,
      quantity: 1,
      returnedQuantity: 0,
    },
  ],
  returns: [],
};
const WAREHOUSE = {
  ...DIRECT,
  id: WAREHOUSE_ID,
  deliveryNo: "DL-20261203-000001",
  route: "WAREHOUSE",
  deliveryDate: "2026-12-03",
  transactionId: TX,
  version: 0,
  lines: [{ ...DIRECT.lines[0]!, purchaseLine: undefined }],
  // 구성 묶음 2세트를 구성품을 덜 보내 납품했다(S-63).
  bundle: {
    id: "0195f0b2-0000-7000-8000-0000000007b1",
    bundleCode: "GXE3",
    bundleName: "GXE3 세트",
  },
  bundleSetQuantity: 2,
  componentShortage: true,
};
const SUMMARY = {
  lines: [
    {
      salesLine: { id: SO_CABLE, lineNo: 1 },
      product: ref(CABLE),
      quantity: 5,
      deliveredQuantity: 3,
      closedQuantity: 0,
      remainingQuantity: 2,
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[], extra: object = {}) =>
  ok({ items, page: 1, size: 50, totalCount: items.length, ...extra });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let posts: { url: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/project", () => page([PROJECT])),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(url.searchParams.getAll("tradeType").includes("SALES") ? [SO] : [PO]);
  }),
  http.get("*/api/v1/project/trade-document/:id", ({ params }) =>
    ok(params.id === PO_ID ? PO : SO),
  ),
  http.get("*/api/v1/delivery", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(
      [DIRECT, WAREHOUSE],
      url.searchParams.get("salesDocumentId") ? { summary: SUMMARY } : {},
    );
  }),
  http.get("*/api/v1/delivery/:id", ({ params }) =>
    ok(params.id === WAREHOUSE_ID ? WAREHOUSE : DIRECT),
  ),
  ...layoutHandlers,
);

function capture(path: string, respond: () => Response) {
  server.use(
    http.post(`*/api/v1/delivery/${path}`, async ({ request }) => {
      posts.push({
        url: new URL(request.url).pathname,
        body: await request.json(),
        key: request.headers.get("Idempotency-Key"),
      });
      return respond();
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

type UI = ReturnType<typeof userEvent.setup>;

async function pick(ui: UI, box: HTMLElement, label: string, option: RegExp) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-61 현장 직납", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/direct-delivery");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("매출서 상세의 현장 직납 버튼으로 그 문서를 열고, 납품 현황으로 갈 수 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/trade-documents/${SO_ID}`);
    const main = await screen.findByRole("main");
    expect(await within(main).findByRole("link", { name: "납품 현황" })).toHaveAttribute(
      "href",
      `/deliveries?salesDocumentId=${SO_ID}`,
    );
    await userEvent.setup().click(screen.getByRole("link", { name: "매출서 SO-101 현장 직납" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/direct-delivery"));
    expect(router.state.location.search).toBe(`?documentId=${SO_ID}`);
    expect(await screen.findByRole("rowgroup", { name: "1번 품목" })).toBeInTheDocument();
    // 창고 경로 품목은 직납하지 않는다.
    expect(screen.queryByRole("rowgroup", { name: "3번 품목" })).not.toBeInTheDocument();
  });

  it("발주 품목과 받은 수량·시리얼을 넣어 보내고 직납 번호를 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("direct", () => ok(DIRECT, 201));
    open("/stock/direct-delivery");
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "직납할 문서" });
    await ui.click(await within(pending).findByRole("link", { name: "SO-101" }));
    // 직납 품목에 잔량이 남은 매출서만 찾는다.
    const pendingSearch = urls.find((u) =>
      u.searchParams.getAll("tradeType").includes("SALES"),
    )!.searchParams;
    expect(pendingSearch.get("route")).toBe("DIRECT");
    expect(pendingSearch.get("hasRemaining")).toBe("true");

    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "발주 문서", /PO-001/);
    // 이 제품의 직납 품목이 하나면 바로 고른다.
    expect(await within(cable).findByText("PO-001 1번 품목 · 발주 잔량 4")).toBeInTheDocument();
    // 품목마다 그 제품의 직납 품목에 잔량이 남은 확정 발주(매입·선발주)만 찾는다.
    const purchaseSearch = urls.find(
      (u) => u.searchParams.get("productId") === CABLE.id,
    )!.searchParams;
    expect(purchaseSearch.getAll("tradeType")).not.toContain("SALES");
    expect(purchaseSearch.getAll("status")).toEqual(["CONFIRMED"]);
    expect(purchaseSearch.get("hasRemaining")).toBe("true");
    expect(purchaseSearch.get("route")).toBe("DIRECT");
    // 매출과 같은 프로젝트의 발주만 찾는다(스탁 프로젝트는 따로 찾는다).
    expect(purchaseSearch.get("projectId")).toBe(PROJECT.id);
    await ui.type(within(cable).getByLabelText("받은 수량"), "3");

    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "발주 문서", /PO-001/);
    await pick(ui, ups, "발주 품목", /^3번 · 잔량 1/);
    await ui.type(within(ups).getByLabelText("받은 수량"), "1");
    await ui.type(within(ups).getByRole("textbox", { name: /시리얼/ }), "SN-9");
    await ui.type(screen.getByLabelText("납품 장소"), "현장 A동");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));

    expect(
      await screen.findByText(/직납 DL-20261204-000002을\(를\) 기록했습니다/),
    ).toBeInTheDocument();
    const done = screen.getByRole("status");
    // 무엇을 몇 개 기록했는지와 다음 일. 납품 보기가 주 동작이다.
    expect(
      within(done).getByText("09990001 전원 케이블 3개, 01230850 UPS 3kVA 1개"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "납품 보기" })).toHaveAttribute(
      "href",
      `/deliveries/${DIRECT_ID}`,
    );
    // 다시 읽은 매출서에 직납 잔량이 남았으면 같은 문서로 이어 간다.
    const more = await within(done).findByRole("link", { name: "이 문서에서 더 직납" });
    expect(
      within(done)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["납품 보기", "이 문서에서 더 직납", "매출서 보기"]);
    await ui.click(more);
    expect(await screen.findByRole("rowgroup", { name: "1번 품목" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      salesDocumentId: SO_ID,
      deliveryDate: today(),
      place: "현장 A동",
      lines: [
        { salesLineId: SO_CABLE, purchaseLineId: PO_CABLE, quantity: 3 },
        {
          salesLineId: SO_UPS,
          purchaseLineId: PO_UPS_2,
          quantity: 1,
          serials: [{ serialNo: "SN-9" }],
        },
      ],
    });
  });

  it("발주는 같은 프로젝트 것 뒤에 스탁 프로젝트 것도 보이고, 스탁 발주에는 프로젝트를 붙인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const stock = {
      id: "0195f0b2-0000-7000-8000-0000000000e1",
      projectCode: "STOCK",
      projectName: "스탁",
    };
    server.use(
      http.get("*/api/v1/project", () => page([PROJECT, { ...stock, isStock: true }])),
      http.get("*/api/v1/project/trade-document", ({ request }) => {
        const url = new URL(request.url);
        urls.push(url);
        if (url.searchParams.getAll("tradeType").includes("SALES")) return page([SO]);
        return page(
          url.searchParams.get("projectId") === stock.id
            ? [
                {
                  ...PO,
                  id: "0195f0b2-0000-7000-8000-0000000006d9",
                  documentNo: "PO-STOCK",
                  project: stock,
                },
              ]
            : [PO],
        );
      }),
    );
    open("/stock/direct-delivery");
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "직납할 문서" });
    await ui.click(await within(pending).findByRole("link", { name: "SO-101" }));
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(within(cable).getByRole("combobox", { name: "발주 문서" }));

    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "발주서 PO-001 · 버티브",
      "발주서 PO-STOCK · 버티브 · STOCK 스탁",
    ]);
  });

  it("빌려 온 물건은 차입 문서의 품목으로 직납하고, 원물 반환 차입은 고를 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const LOAN_ID = "0195f0b2-0000-7000-8000-0000000000d1";
    const LOAN_LINE = "0195f0b2-0000-7000-8000-0000000000c1";
    const borrowed = {
      id: LOAN_ID,
      loanNo: "LN-20261210-000001",
      direction: "IN",
      partner: { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" },
      settlementMethod: "IN_KIND",
      status: "OPEN",
      lines: [{ id: LOAN_LINE, lineNo: 1, product: ref(CABLE), quantity: 5, movedQuantity: 1 }],
    };
    const original = {
      ...borrowed,
      id: "0195f0b2-0000-7000-8000-0000000000d2",
      loanNo: "LN-20261210-000002",
      settlementMethod: "RETURN_ORIGINAL",
    };
    server.use(
      http.get("*/api/v1/loan", ({ request }) => {
        urls.push(new URL(request.url));
        return page([borrowed, original]);
      }),
      http.get("*/api/v1/loan/:id", () => ok(borrowed)),
    );
    capture("direct", () => ok(DIRECT, 201));
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(within(cable).getByRole("radio", { name: "차입" }));
    await ui.click(within(cable).getByRole("combobox", { name: "차입 문서" }));
    expect(await screen.findByRole("option", { name: /LN-20261210-000002/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await ui.click(screen.getByRole("option", { name: /LN-20261210-000001/ }));
    // 진행 중인 차입 중 그 제품이 든 문서만 찾는다.
    const loanSearch = urls.find((u) => u.pathname === "/api/v1/loan")!.searchParams;
    expect(loanSearch.get("direction")).toBe("IN");
    expect(loanSearch.get("productId")).toBe(CABLE.id);
    expect(loanSearch.getAll("status")).toEqual(["OPEN"]);
    // 그 제품 품목이 하나면 바로 고른다.
    expect(await within(cable).findByDisplayValue(/1\. .* · 남은 4/)).toBeInTheDocument();
    await ui.type(within(cable).getByLabelText("받은 수량"), "5");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(await within(cable).findByText("대차 남은 수량(4)보다 많습니다")).toBeInTheDocument();
    await ui.clear(within(cable).getByLabelText("받은 수량"));
    await ui.type(within(cable).getByLabelText("받은 수량"), "2");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ salesLineId: SO_CABLE, loanLineId: LOAN_LINE, quantity: 2 }],
    });
    expect((posts[0]!.body as { lines: object[] }).lines[0]).not.toHaveProperty("purchaseLineId");
  });

  it("발주 품목이 없거나 발주 잔량보다 많으면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("direct", () => ok(DIRECT, 201));
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(
      await screen.findByText("현장에서 받은 수량을 하나 이상 넣어 주세요"),
    ).toBeInTheDocument();

    const document = within(cable).getByRole("combobox", { name: "발주 문서" });
    expect(document).not.toBeRequired();
    // 엑셀에서 쉼표가 든 수량을 붙여 넣어도 비지 않는다.
    await ui.click(within(cable).getByLabelText("받은 수량"));
    await ui.paste("1,005");
    expect(within(cable).getByLabelText("받은 수량")).toHaveValue("1005");
    await ui.clear(within(cable).getByLabelText("받은 수량"));
    await ui.type(within(cable).getByLabelText("받은 수량"), "5");
    expect(document).toBeRequired();
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(await within(cable).findByText("발주 품목을 골라 주세요")).toBeInTheDocument();
    expect(document).toBeInvalid();

    await pick(ui, cable, "발주 문서", /PO-001/);
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(await within(cable).findByText("발주 잔량(4)보다 많습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("품목을 표로 보이고, 잔량 모두 채우기는 수량 품목만 채우며 넘은 수는 누르기 전에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "직납할 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "주문", "잔량", "받은 곳", "발주·대차 품목", "받은 수량"]);
    const cable = screen.getByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });

    await ui.type(within(cable).getByLabelText("받은 수량"), "6");
    expect(within(cable).getByText("6 / 잔량 5")).toBeInTheDocument();
    expect(within(cable).getByLabelText("받은 수량")).toBeInvalid();

    // 고른 발주 품목의 잔량이 매출 잔량보다 적으면 그만큼만 채운다. 시리얼 품목은 장비를 넣어야 하니 건너뛴다.
    await pick(ui, cable, "발주 문서", /PO-001/);
    await within(cable).findByText("PO-001 1번 품목 · 발주 잔량 4");
    await ui.click(screen.getByRole("button", { name: "잔량 모두 채우기" }));
    expect(within(cable).getByLabelText("받은 수량")).toHaveValue("4");
    expect(within(cable).getByLabelText("받은 수량")).toBeValid();
    expect(within(ups).getByLabelText("받은 수량")).toHaveValue("");
  });

  it("시리얼만 넣고 수량을 비운 품목이 있으면, 말없이 빼지 않고 막는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("direct", () => ok(DIRECT, 201));
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "발주 문서", /PO-001/);
    await ui.type(within(cable).getByLabelText("받은 수량"), "1");
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    const serials = within(ups).getByRole("textbox", { name: /시리얼/ });
    await ui.type(serials, "SN-9");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    const quantity = within(ups).getByLabelText("받은 수량");
    await waitFor(() => expect(quantity).toHaveFocus());
    expect(quantity).toHaveAccessibleDescription(
      "시리얼만 넣었습니다. 수량을 넣거나 시리얼을 지워 주세요",
    );
    expect(posts).toHaveLength(0);

    // 안내대로 시리얼을 지우면 수량 칸의 오류도 바로 없어진다.
    await ui.clear(serials);
    await waitFor(() => expect(quantity).toBeValid());
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect((posts[0]!.body as { lines: object[] }).lines).toHaveLength(1);
  });

  it("일부 품목만 보낸 뒤 서버가 짚은 줄을 화면의 품목 번호로 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("direct", () =>
      fail(400, "VALIDATION_FAILED", "입력 내용을 확인해 주세요", {
        errors: [
          { field: "lines[0].serials[0].serialNo", code: "SIZE", message: "시리얼이 너무 깁니다" },
        ],
      }),
    );
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "발주 문서", /PO-001/);
    await pick(ui, ups, "발주 품목", /^2번 · 잔량 2/);
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    const serials = within(ups).getByRole("textbox", { name: /시리얼/ });
    await ui.type(serials, "SN-1{Enter}SN-1");
    expect(within(ups).getByText("두 번 넣은 시리얼이 있습니다: SN-1")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    await waitFor(() => expect(serials).toHaveFocus());
    expect(posts).toHaveLength(0);
    await ui.type(serials, "0");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(await screen.findByText("2번 품목: 시리얼이 너무 깁니다")).toBeInTheDocument();
  });

  it("서버가 발주 잔량 초과로 막으면 어느 발주 품목인지 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("direct", () =>
      fail(400, "DELIVERY_EXCEEDS_REMAINING", "서버 문구", {
        details: {
          tradeType: "PURCHASE",
          tradeLineId: PO_CABLE,
          lineNo: 1,
          remaining: 2,
          requested: 3,
        },
      }),
    );
    open(`/stock/direct-delivery?documentId=${SO_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "발주 문서", /PO-001/);
    await within(cable).findByText("PO-001 1번 품목 · 발주 잔량 4");
    await ui.type(within(cable).getByLabelText("받은 수량"), "3");
    await ui.click(screen.getByRole("button", { name: "직납 기록" }));
    expect(
      await screen.findByText(
        "발주 PO-001 1번 품목: 잔량 2개인데 3개를 기록하려 했습니다. 다른 사람이 먼저 처리했을 수 있으니 수량을 줄여 주세요.",
      ),
    ).toBeInTheDocument();
  });
});

describe("S-62 납품 현황", () => {
  it("권한이 없어도 보고, 기본은 납품 상태만 찾으며 경로 필터를 주소에 넣는다", async () => {
    const router = open("/deliveries");
    const table = await screen.findByRole("table", { name: "납품 회차 목록" });
    expect(await within(table).findByRole("link", { name: "DL-20261204-000002" })).toHaveAttribute(
      "href",
      `/deliveries/${DIRECT_ID}`,
    );
    expect(within(table).getAllByText("전원 케이블 외 1")).toHaveLength(1);
    const first = urls.find((u) => u.pathname.endsWith("/delivery"))!.searchParams;
    expect(first.getAll("status")).toEqual(["POSTED"]);

    const ui = userEvent.setup();
    await ui.click(screen.getByRole("combobox", { name: "경로" }));
    await ui.click(await screen.findByRole("option", { name: "현장 직납" }));
    await waitFor(() => expect(router.state.location.search).toBe("?route=DIRECT"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("route")).toBe("DIRECT"));
  });

  it("매출서로 들어오면 품목별 납품 진행을 보이고, 모든 문서 보기로 조건을 푼다", async () => {
    const router = open(`/deliveries?salesDocumentId=${SO_ID}`);
    const summary = await screen.findByRole("table", { name: "품목별 납품 진행" });
    const row = (await within(summary).findByRole("cell", { name: "전원 케이블" })).closest("tr")!;
    expect(
      within(row)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["1", "09990001", "전원 케이블", "5", "3", "0", "2"]);
    expect(await screen.findByText(/의 납품 진행/)).toHaveTextContent("매출서 SO-101의 납품 진행");
    expect(urls.at(-1)!.searchParams.get("salesDocumentId")).toBe(SO_ID);

    await userEvent.setup().click(screen.getByRole("button", { name: "모든 문서 보기" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
    expect(screen.queryByRole("table", { name: "품목별 납품 진행" })).not.toBeInTheDocument();
  });
});

describe("S-62 납품 현황의 열", () => {
  it("납품 번호·상태부터 보이고 납품일 최신순으로 정렬돼 있다. 다른 열을 누르면 주소에 남는다", async () => {
    const router = open("/deliveries");
    const table = await screen.findByRole("table", { name: "납품 회차 목록" });
    const heads = within(table).getAllByRole("columnheader");
    expect(heads.slice(0, 3).map((h) => h.textContent)).toEqual(["납품 번호", "상태", "납품일"]);
    expect(heads[2]).toHaveAttribute("aria-sort", "descending");
    await userEvent.setup().click(within(heads[0]!).getByRole("button"));
    await waitFor(() => expect(router.state.location.search).toBe("?sort=deliveryNo%2Casc"));
  });

  it("매출서의 납품 진행을 아직 못 읽었으면 빈 표를 그리지 않는다", async () => {
    server.use(http.get("*/api/v1/delivery", () => new Promise<Response>(() => {})));
    open(`/deliveries?salesDocumentId=${SO_ID}`);
    expect(await screen.findByText(/의 납품 진행/)).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "품목별 납품 진행" })).not.toBeInTheDocument();
  });
});

describe("S-62 구성품 부족 표시", () => {
  it("구성 묶음 납품은 묶음·세트 수를 보이고, 덜 보낸 회차는 구성품 부족으로 표시한다", async () => {
    open("/deliveries");
    const table = await screen.findByRole("table", { name: "납품 회차 목록" });
    const row = (await within(table).findByRole("link", { name: "DL-20261203-000001" })).closest(
      "tr",
    )!;
    expect(within(row).getByText("창고 출고 · 묶음 GXE3 ×2")).toBeInTheDocument();
    expect(within(row).getByText("구성품 부족")).toBeInTheDocument();
    const direct = within(table).getByRole("link", { name: "DL-20261204-000002" }).closest("tr")!;
    expect(within(direct).queryByText("구성품 부족")).not.toBeInTheDocument();
  });

  it("회차 상세에 묶음 링크와 구성품 부족을 보인다", async () => {
    open(`/deliveries/${WAREHOUSE_ID}`);
    expect(await screen.findByRole("link", { name: "GXE3 GXE3 세트" })).toHaveAttribute(
      "href",
      "/bundles/0195f0b2-0000-7000-8000-0000000007b1",
    );
    expect(screen.getByText("구성품 부족")).toBeInTheDocument();
  });
});

describe("S-62 납품 회차 상세", () => {
  it("직납 회차를 사유와 version을 넣어 취소한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(`${DIRECT_ID}/cancel`, () => ok({ ...DIRECT, status: "CANCELLED" }));
    open(`/deliveries/${DIRECT_ID}`);
    expect(
      await screen.findByRole("heading", { name: "납품 DL-20261204-000002" }),
    ).toBeInTheDocument();
    const lines = screen.getByRole("table", { name: "납품 품목" });
    expect(within(lines).getByRole("link", { name: "PO-001 · 3번" })).toHaveAttribute(
      "href",
      `/trade-documents/${PO_ID}`,
    );
    expect(within(lines).getByRole("link", { name: "SN-9" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "처리 보기" })).not.toBeInTheDocument();

    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "납품 DL-20261204-000002 직납 취소" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/장비는 입고 취소가 되어/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "직납 취소" }));
    expect(within(dialog).getByText("취소 사유를 넣어 주세요")).toBeInTheDocument();
    await ui.type(within(dialog).getByRole("textbox", { name: /취소 사유/ }), "잘못 기록");
    await ui.click(within(dialog).getByRole("button", { name: "직납 취소" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("납품 DL-20261204-000002 직납을 취소했습니다")).toBeInTheDocument();
    expect(posts[0]!.url).toBe(`/api/v1/delivery/${DIRECT_ID}/cancel`);
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({ reason: "잘못 기록", version: 3 });
  });

  it("반품받은 회차라 막히면 이유를 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(`${DIRECT_ID}/cancel`, () =>
      fail(409, "REVERSAL_NOT_ALLOWED", "서버 문구", { details: { reason: "RETURNED" } }),
    );
    open(`/deliveries/${DIRECT_ID}`);
    const ui = userEvent.setup();
    await ui.click(
      await screen.findByRole("button", { name: "납품 DL-20261204-000002 직납 취소" }),
    );
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByRole("textbox", { name: /취소 사유/ }), "잘못 기록");
    await ui.click(within(dialog).getByRole("button", { name: "직납 취소" }));
    expect(
      await within(dialog).findByText("반품을 받은 품목이 있어 취소할 수 없습니다."),
    ).toBeInTheDocument();
  });

  it("직납 취소의 응답을 못 받으면 대화상자를 닫을 때 회차를 다시 읽어 취소된 것이 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let detail: object = DIRECT;
    server.use(http.get(`*/api/v1/delivery/${DIRECT_ID}`, () => ok(detail)));
    capture(`${DIRECT_ID}/cancel`, () => {
      detail = { ...DIRECT, status: "CANCELLED", cancelReason: "잘못 기록함", version: 4 };
      return HttpResponse.error();
    });
    open(`/deliveries/${DIRECT_ID}`);
    const ui = userEvent.setup();
    await ui.click(
      await screen.findByRole("button", { name: "납품 DL-20261204-000002 직납 취소" }),
    );
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByRole("textbox", { name: /취소 사유/ }), "잘못 기록");
    await ui.click(within(dialog).getByRole("button", { name: "직납 취소" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("잘못 기록함")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("잘못 기록함")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /직납 취소/ })).not.toBeInTheDocument();
  });

  it("직납 취소의 응답을 잃은 뒤 연 채 다시 읽어 와도 같은 버튼이 같은 요청을 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let detail: object = DIRECT;
    server.use(http.get(`*/api/v1/delivery/${DIRECT_ID}`, () => ok(detail)));
    capture(`${DIRECT_ID}/cancel`, () => {
      if (posts.length > 1) return ok(detail);
      detail = { ...DIRECT, status: "CANCELLED", cancelReason: "잘못 기록함", version: 4 };
      return HttpResponse.error();
    });
    open(`/deliveries/${DIRECT_ID}`);
    const ui = userEvent.setup();
    await ui.click(
      await screen.findByRole("button", { name: "납품 DL-20261204-000002 직납 취소" }),
    );
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByRole("textbox", { name: /취소 사유/ }), "잘못 기록");
    const submit = within(dialog).getByRole("button", { name: "직납 취소" });
    await ui.click(submit);
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByText("잘못 기록함")).toBeInTheDocument();
    focusManager.setFocused(undefined);
    await ui.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
  });

  it("직납 취소가 충돌하면 최신 내용 다시 보기로 닫고, 다시 열면 빈 사유와 새 version으로 시작한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let detail = DIRECT;
    server.use(http.get(`*/api/v1/delivery/${DIRECT_ID}`, () => ok(detail)));
    capture(`${DIRECT_ID}/cancel`, () => {
      if (posts.length > 1) return ok(detail);
      detail = { ...DIRECT, place: "현장 B동", version: 4 };
      return fail(409, "VERSION_CONFLICT", "먼저 수정했습니다");
    });
    open(`/deliveries/${DIRECT_ID}`);
    const ui = userEvent.setup();
    const send = async () => {
      await ui.click(
        await screen.findByRole("button", { name: "납품 DL-20261204-000002 직납 취소" }),
      );
      const dialog = await screen.findByRole("dialog");
      const reason = within(dialog).getByRole("textbox", { name: /취소 사유/ });
      expect(reason).toHaveValue("");
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
      await ui.type(reason, "잘못 기록");
      await ui.click(within(dialog).getByRole("button", { name: "직납 취소" }));
    };
    await send();
    await ui.click(await screen.findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(await screen.findByText("현장 B동")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await send();
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.map((p) => (p.body as { version: number }).version)).toEqual([3, 4]);
  });

  it("STOCK_OPERATE가 없으면 직납 취소 버튼이 없다", async () => {
    open(`/deliveries/${DIRECT_ID}`);
    expect(
      await screen.findByRole("heading", { name: "납품 DL-20261204-000002" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /직납 취소/ })).not.toBeInTheDocument();
  });

  it("창고 출고 회차는 처리 보기 링크만 있고 직납 취소가 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/deliveries/${WAREHOUSE_ID}`);
    expect(
      await screen.findByRole("heading", { name: "납품 DL-20261203-000001" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "처리 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(screen.queryByRole("button", { name: /직납 취소/ })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "납품 품목" })).queryByText("받은 곳"),
    ).toBeNull();
  });
});
