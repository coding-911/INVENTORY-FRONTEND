import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { today } from "../common/work";

// S-41 발주 입고, S-44 검수 판정.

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
const WH = { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" };
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: WH,
  isActive: true,
};
const E1 = { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-001", status: "INSPECTION" };
const TX = "0195f0b2-0000-7000-8000-0000000000aa";

const DOC_ID = "0195f0b2-0000-7000-8000-0000000003d1";
const LINE_CABLE = "0195f0b2-0000-7000-8000-0000000003e1";
const LINE_UPS = "0195f0b2-0000-7000-8000-0000000003e2";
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
      id: "0195f0b2-0000-7000-8000-0000000003e3",
      lineNo: 3,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 1,
      remainingQuantity: 1,
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

const STOCK = (product: typeof UPS, stockCondition: string, quantity: number) => ({
  product: ref(product),
  location: { id: A01.id, locationCode: "A-01", locationName: "1층 선반" },
  warehouse: WH,
  stockCondition,
  ownerType: "OWN",
  quantity,
});

let me: Record<string, unknown> = ME;
let doc: typeof DOC = DOC;
let urls: URL[] = [];
let posts: { body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/warehouse", () => page([WH])),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/warehouse/:id", () => ok(WH)),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    const types = new URL(request.url).searchParams.getAll("tradeType");
    return page(types.includes("PURCHASE") ? [DOC] : []);
  }),
  http.get("*/api/v1/project/trade-document/:id", () => ok(doc)),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(
      url.searchParams.get("stockCondition") === "AVAILABLE"
        ? [STOCK(CABLE, "AVAILABLE", 5)]
        : [STOCK(CABLE, "INSPECTION", 3), STOCK(UPS, "INSPECTION", 1)],
    );
  }),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([E1]);
  }),
  // 입고한 처리: 케이블 4개가 A-01에 검수 대기로 들어왔다.
  http.get("*/api/v1/inventory/stock-transaction/:id", () =>
    ok({
      id: TX,
      transactionNo: "ST-20261201-000001",
      transactionType: "RECEIPT",
      status: "POSTED",
      businessDate: today(),
      source: { type: "TRADE_DOCUMENT", id: DOC_ID },
      lines: [
        {
          id: "0195f0b2-0000-7000-8000-0000000009a1",
          lineNo: 1,
          product: ref(CABLE),
          location: { id: A01.id, locationCode: "A-01", locationName: "1층 선반" },
          stockCondition: "INSPECTION",
          ownerType: "OWN",
          quantityDelta: 4,
          tradeLineId: LINE_CABLE,
        },
      ],
    }),
  ),
);

/** 업무 동작 요청을 받아 둔다. respond가 없으면 처리 묶음 TX를 만든 것으로 답한다. */
function capture(path: string, respond?: () => Response) {
  server.use(
    http.post(path, async ({ request }) => {
      posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
      return respond ? respond() : ok({ id: TX, transactionNo: "ST-20261201-000001" }, 201);
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  doc = DOC;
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

describe("S-41 발주 입고", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/receipt");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("주소의 documentId로 그 문서를 바로 연다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/receipt?documentId=${DOC_ID}`);
    expect(await screen.findByRole("rowgroup", { name: "1번 품목" })).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?documentId=${DOC_ID}`);
  });

  it("문서를 고르면 창고 경유·잔량 품목만 보이고, 받은 품목만 보낸 뒤 처리 상세로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt");
    const router = open("/stock/receipt");
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "입고할 문서" });
    const link = await within(pending).findByRole("link", { name: "PO-001" });
    expect(
      within(pending)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["문서번호", "구분", "거래처", "프로젝트", "문서일"]);
    const cells = within(link.closest("tr")!).getAllByRole("cell");
    expect(cells[0]).toContainElement(link);
    expect(cells[4]).toHaveTextContent(/^\d{4}-\d{2}-\d{2}$/);
    await ui.click(link);
    const sent = urls.find((u) => u.pathname.endsWith("/trade-document"))!.searchParams;
    expect(sent.getAll("tradeType")).toEqual(["PURCHASE", "PRE_ORDER"]);
    expect(sent.getAll("status")).toEqual(["CONFIRMED"]);
    expect(sent.get("hasRemaining")).toBe("true");
    expect(sent.get("route")).toBe("WAREHOUSE");
    expect(sent.get("sort")).toBe("documentDate,asc");
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    expect(screen.queryByRole("rowgroup", { name: "3번 품목" })).not.toBeInTheDocument();
    expect(within(cable).queryByLabelText(/시리얼/)).not.toBeInTheDocument();

    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("받은 수량"), "4");
    await ui.type(screen.getByLabelText("거래명세서 번호"), "TS-9");
    await ui.click(screen.getByRole("button", { name: "입고" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      tradeDocumentId: DOC_ID,
      referenceNo: "TS-9",
      lines: [
        { tradeLineId: LINE_CABLE, locationId: A01.id, stockCondition: "INSPECTION", quantity: 4 },
      ],
    });
    expect(ups).toBeDefined();
    // 처리 상세 맨 위에 결과와 다음 할 일: 그 제품·위치 검수, 잔량이 남은 문서로 이어서 입고, 프로젝트 배정.
    expect(
      await screen.findByRole("heading", { name: "입고 ST-20261201-000001" }),
    ).toBeInTheDocument();
    const status = screen.getByRole("status");
    expect(within(status).getByText("발주 입고를 처리했습니다")).toBeInTheDocument();
    await within(status).findByRole("link", { name: "배정하기" });
    const steps = within(status).getAllByRole("link");
    expect(steps.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["검수하기", `/stock/inspection?productId=${CABLE.id}&locationId=${A01.id}`],
      ["이어서 입고", `/stock/receipt?documentId=${DOC_ID}`],
      ["배정하기", `/allocations/new?projectId=${DOC.project.id}`],
    ]);
  });

  it("처리 상세를 주소로 바로 열면 다음 할 일을 보이지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    expect(
      await screen.findByRole("heading", { name: "입고 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "검수하기" })).not.toBeInTheDocument();
  });

  it("품목을 표로 보이고, 잔량 모두 채우기는 수량 품목에만 잔량을 넣으며, 넘으면 누르기 전에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "입고할 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["제품", "주문", "잔량", "받은 수량", "위치", "상태"]);
    const cable = screen.getByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    await ui.click(screen.getByRole("button", { name: "잔량 모두 채우기" }));
    const quantity = within(cable).getByLabelText("받은 수량");
    expect(quantity).toHaveValue("6");
    // 채운 칸은 칸 이름이 위로 올라가 숫자와 겹치지 않고, 비워 둔 칸은 그대로다.
    const label = (row: HTMLElement) => within(row).getByText("받은 수량", { selector: "label" });
    expect(label(cable)).toHaveAttribute("data-shrink", "true");
    expect(label(ups)).toHaveAttribute("data-shrink", "false");
    expect(within(ups).getByLabelText("받은 수량")).toHaveValue("");
    await ui.clear(quantity);
    await ui.type(quantity, "8");
    expect(quantity).toHaveAccessibleDescription("8 / 잔량 6");
    expect(quantity).toBeInvalid();
    expect(posts).toHaveLength(0);
  });

  it("서버의 줄 오류는 보낸 순서가 아니라 화면의 품목으로 알리고, 폼을 고쳐도 그대로다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt", () =>
      fail(400, "VALIDATION_FAILED", "서버 문구", {
        errors: [{ field: "lines[0].serials", code: "USED", message: "이미 있는 시리얼입니다" }],
      }),
    );
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    await pick(ui, ups, "위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "입고" }));
    expect(await screen.findByText("2번 품목: 이미 있는 시리얼입니다")).toBeInTheDocument();
    const cable = screen.getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(cable).getByLabelText("받은 수량"), "1");
    expect(screen.getByText("2번 품목: 이미 있는 시리얼입니다")).toBeInTheDocument();
  });

  it("시리얼이 겹치거나 수량보다 많으면 칸에 보이고 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "위치", /^A-01/);
    await ui.type(within(ups).getByLabelText("받은 수량"), "1");
    const serials = within(ups).getByLabelText("시리얼 (한 줄에 하나)");
    await ui.type(serials, "SN-8{Enter}SN-9");
    await ui.click(screen.getByRole("button", { name: "입고" }));
    await waitFor(() => expect(serials).toHaveFocus());
    expect(serials).toHaveAccessibleDescription("시리얼이 수량보다 많습니다 (시리얼 2 / 수량 1)");
    expect(posts).toHaveLength(0);
  });

  it("입고할 문서를 문서번호로 찾고(주소에 남음), 고른 뒤 다른 문서 고르기로 목록에 돌아간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open("/stock/receipt");
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "입고할 문서" });
    await ui.type(screen.getByLabelText("문서번호"), "PO-0");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("documentNo")).toBe("PO-0"));
    expect(router.state.location.search).toBe("?documentNo=PO-0");

    await ui.click(within(pending).getByRole("link", { name: "PO-001" }));
    expect(router.state.location.search).toBe(`?documentNo=PO-0&documentId=${DOC_ID}`);
    await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(screen.getByRole("link", { name: "다른 문서 고르기" }));
    expect(await screen.findByRole("table", { name: "입고할 문서" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?documentNo=PO-0");
  });

  it("입고할 문서를 거래처·제품·프로젝트로 찾고, 다른 문서 고르기로 돌아와도 조건이 남는다", async () => {
    const SUPPLIER = DOC.partner;
    server.use(
      http.get("*/api/v1/partner", () => page([{ ...SUPPLIER, roles: ["SUPPLIER"] }])),
      http.get("*/api/v1/partner/:id", () => ok({ ...SUPPLIER, roles: ["SUPPLIER"] })),
      // 프로젝트 상세만 답하고 거래 문서 주소는 아래 처리기로 넘긴다.
      http.get("*/api/v1/project/:id", ({ params }) =>
        params.id === DOC.project.id ? ok(DOC.project) : undefined,
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/receipt?productId=${CABLE.id}&projectId=${DOC.project.id}`);
    const ui = userEvent.setup();
    const pending = await screen.findByRole("table", { name: "입고할 문서" });
    // 주소의 조건은 고르기 칸에 이름으로 보인다.
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("09990001 전원 케이블"),
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue("P-1 서울"),
    );
    await ui.click(screen.getByRole("combobox", { name: "거래처" }));
    await ui.click(await screen.findByRole("option", { name: /버티브/ }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBe(SUPPLIER.id));
    const sent = urls.at(-1)!.searchParams;
    expect(sent.get("productId")).toBe(CABLE.id);
    expect(sent.get("projectId")).toBe(DOC.project.id);
    const conditions = `?productId=${CABLE.id}&projectId=${DOC.project.id}&partnerId=${SUPPLIER.id}`;
    expect(router.state.location.search).toBe(conditions);

    await ui.click(within(pending).getByRole("link", { name: "PO-001" }));
    await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(screen.getByRole("link", { name: "다른 문서 고르기" }));
    expect(await screen.findByRole("table", { name: "입고할 문서" })).toBeInTheDocument();
    expect(router.state.location.search).toBe(conditions);

    // 조건 지우기는 찾기 조건을 모두 지운다.
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("시리얼 제품은 수량만큼 보내고 모르는 시리얼은 비운다. 다 받은 품목이 빠져도 처리 상세로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt", () => {
      // 입고 뒤 다시 읽은 문서에서는 UPS 품목의 잔량이 0이다.
      doc = {
        ...DOC,
        lines: DOC.lines.map((l) => (l.id === LINE_UPS ? { ...l, remainingQuantity: 0 } : l)),
      };
      return ok({ id: TX, transactionNo: "ST-20261201-000001" }, 201);
    });
    const router = open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    await pick(ui, ups, "위치", /^A-01/);
    await ui.type(within(ups).getByLabelText("시리얼 (한 줄에 하나)"), "SN-9");
    await ui.click(screen.getByRole("button", { name: "입고" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ tradeLineId: LINE_UPS, quantity: 2, serials: [{ serialNo: "SN-9" }, {}] }],
    });
  });

  it("교환 요청으로 반품한 장비를 대신 받는 장비로 고르면 시리얼 첫 줄부터 짝지어 보낸다(EQ11)", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt", () =>
      ok({ id: TX, transactionNo: "ST-20261201-000001" }, 201),
    );
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    await pick(ui, ups, "위치", /^A-01/);
    await ui.type(within(ups).getByLabelText("시리얼 (한 줄에 하나)"), "SN-9{Enter}SN-10");
    await pick(ui, ups, "대신 받는 장비(선택)", /^SN-001$/);
    expect(
      urls.some(
        (u) =>
          u.pathname.endsWith("/api/v1/equipment") &&
          u.searchParams.get("exchangeDocumentId") === DOC_ID,
      ),
    ).toBe(true);
    await ui.click(screen.getByRole("button", { name: "입고" }));

    await waitFor(() =>
      expect(posts[0]!.body).toMatchObject({
        lines: [
          {
            tradeLineId: LINE_UPS,
            serials: [{ serialNo: "SN-9", replacesEquipmentId: E1.id }, { serialNo: "SN-10" }],
          },
        ],
      }),
    );
  });

  it("시리얼만 넣고 수량을 비운 품목이 있으면, 말없이 빼지 않고 막는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    await ui.type(within(cable).getByLabelText("받은 수량"), "1");
    await pick(ui, cable, "위치", /^A-01/);
    const serials = within(ups).getByLabelText("시리얼 (한 줄에 하나)");
    await ui.type(serials, "SN-9");
    await ui.click(screen.getByRole("button", { name: "입고" }));
    const quantity = within(ups).getByLabelText("받은 수량");
    await waitFor(() => expect(quantity).toHaveFocus());
    expect(quantity).toHaveAccessibleDescription(
      "시리얼만 넣었습니다. 수량을 넣거나 시리얼을 지워 주세요",
    );
    expect(posts).toHaveLength(0);

    // 안내대로 시리얼을 지우면 수량 칸의 오류도 바로 없어진다.
    await ui.clear(serials);
    await waitFor(() => expect(quantity).toBeValid());
    await ui.click(screen.getByRole("button", { name: "입고" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect((posts[0]!.body as { lines: object[] }).lines).toHaveLength(1);
  });

  it("받은 수량이 없거나 잔량보다 많으면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.click(screen.getByRole("button", { name: "입고" }));
    expect(await screen.findByText("받은 품목의 수량을 하나 이상 넣어 주세요")).toBeInTheDocument();
    await ui.type(within(cable).getByLabelText("받은 수량"), "7");
    await ui.click(screen.getByRole("button", { name: "입고" }));
    expect(await within(cable).findByText("잔량(6)보다 많습니다")).toBeInTheDocument();
    expect(within(cable).getByText("위치를 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("잔량 마감은 CLOSING이 있을 때만 보이고 사유가 필요하다", async () => {
    me = withPermissions("STOCK_OPERATE", "CLOSING");
    capture("*/api/v1/delivery/receipt");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(cable).getByLabelText("받은 수량"), "4");
    await pick(ui, cable, "위치", /^A-01/);
    await ui.click(within(cable).getByLabelText("남은 2개 더 받지 않음 (잔량 마감)"));
    await ui.click(screen.getByRole("button", { name: "입고" }));
    expect(await within(cable).findByText("잔량 마감 사유를 넣어 주세요")).toBeInTheDocument();
    await ui.type(within(cable).getByRole("textbox", { name: "마감 사유" }), "단종");
    await ui.click(screen.getByRole("button", { name: "입고" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ tradeLineId: LINE_CABLE, quantity: 4, closeRemaining: true, closeReason: "단종" }],
    });
  });

  it("CLOSING이 없으면 잔량 마감 대신 마감 권한자가 한다고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    // 잔량만큼 받으면 남는 것이 없어 알리지 않는다.
    await ui.type(within(cable).getByLabelText("받은 수량"), "6");
    expect(within(cable).queryByText(/잔량 마감/)).not.toBeInTheDocument();

    await ui.clear(within(cable).getByLabelText("받은 수량"));
    await ui.type(within(cable).getByLabelText("받은 수량"), "4");
    expect(
      within(cable).getByText(
        "남은 2개를 더 받지 않으려면 잔량 마감이 필요합니다. 잔량 마감은 마감 권한자가 합니다.",
      ),
    ).toBeInTheDocument();
    expect(within(cable).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("서버가 잔량 초과로 막으면 어느 품목인지와 처리 방법을 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/delivery/receipt", () =>
      fail(400, "RECEIPT_EXCEEDS_REMAINING", "서버 문구", {
        details: { tradeLineId: LINE_CABLE, lineNo: 1, remaining: 3, requested: 4 },
      }),
    );
    open(`/stock/receipt?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(cable).getByLabelText("받은 수량"), "4");
    await pick(ui, cable, "위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "입고" }));
    expect(await screen.findByText(/1번 품목: 잔량 3개인데 4개를 넣었습니다/)).toBeInTheDocument();
  });
});

describe("S-44 검수 판정", () => {
  it("Item Code·제품명과 창고로 찾고, 조건은 주소에 남고, 쪽 번호로 넘긴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.get("*/api/v1/inventory/stock", ({ request }) => {
        urls.push(new URL(request.url));
        return ok({ items: [STOCK(UPS, "INSPECTION", 1)], page: 1, size: 50, totalCount: 120 });
      }),
    );
    const ui = userEvent.setup();
    const router = open("/stock/inspection");
    expect(await screen.findByText("총 120건")).toBeInTheDocument();

    await ui.type(screen.getByLabelText("Item Code·제품명"), "UPS");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await pick(ui, screen.getByRole("search"), "창고", /본사 창고/);
    await waitFor(() =>
      expect(router.state.location.search).toBe(
        "?keyword=UPS&warehouseId=0195f0b2-0000-7000-8000-0000000000f1",
      ),
    );
    const last = urls.at(-1)!;
    expect(last.searchParams.get("keyword")).toBe("UPS");
    expect(last.searchParams.get("warehouseId")).toBe("0195f0b2-0000-7000-8000-0000000000f1");
    expect(last.searchParams.getAll("stockCondition")).toEqual(["INSPECTION"]);

    // 120건 / 50 = 3쪽. 3쪽으로 가면 조건은 그대로다.
    const pager = screen.getByRole("navigation", { name: "쪽 이동" });
    expect(within(pager).getByRole("button", { name: "1쪽 (지금 쪽)" })).toBeInTheDocument();
    await ui.click(within(pager).getByRole("button", { name: "3쪽" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("page")).toBe("3"));
    expect(urls.at(-1)!.searchParams.get("keyword")).toBe("UPS");

    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
    expect(screen.getByLabelText("Item Code·제품명")).toHaveValue("");
  });

  it("검수 대기와 정상 → 불량은 탭이 아니라 보기 단추로 바꾼다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    const router = open("/stock/inspection");
    const view = await screen.findByRole("group", { name: "보기" });
    await ui.click(within(view).getByRole("button", { name: "정상 → 불량" }));
    await waitFor(() => expect(router.state.location.search).toBe("?from=AVAILABLE"));
    expect(screen.queryByRole("tab", { name: "검수 대기" })).not.toBeInTheDocument();
  });

  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/inspection");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("검수 대기 재고를 정상으로 판정하고 아래쪽에 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/inspection-result");
    open("/stock/inspection");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "09990001 A-01 판정" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));

    expect(await screen.findByText("09990001 2개를 정상으로 판정했습니다")).toBeInTheDocument();
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      lines: [
        {
          productId: CABLE.id,
          locationId: A01.id,
          ownerType: "OWN",
          fromCondition: "INSPECTION",
          toCondition: "AVAILABLE",
          quantity: 2,
        },
      ],
    });
    expect(
      urls
        .find((u) => u.pathname === "/api/v1/inventory/stock")!
        .searchParams.get("stockCondition"),
    ).toBe("INSPECTION");
  });

  it("시리얼 제품은 판정할 장비를 고른다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/inspection-result");
    open("/stock/inspection");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 A-01 판정" }));
    const dialog = await screen.findByRole("dialog");
    await pick(ui, dialog, "판정", /불량/);
    await pick(ui, dialog, "판정할 장비", /SN-001/);
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ toCondition: "DEFECTIVE", quantity: 1, equipmentIds: [E1.id] }],
    });
  });

  it("정상 재고를 불량으로 바꿀 때는 사유가 필요하다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/inspection-result");
    open("/stock/inspection?from=AVAILABLE");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "09990001 A-01 판정" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    expect(
      await within(dialog).findByText("불량으로 바꾸는 사유를 넣어 주세요"),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await waitFor(() =>
      expect(within(dialog).getByRole("textbox", { name: "사유" })).toHaveFocus(),
    );
    await ui.type(within(dialog).getByRole("textbox", { name: "사유" }), "보관 중 고장");
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ fromCondition: "AVAILABLE", toCondition: "DEFECTIVE", reason: "보관 중 고장" }],
    });
  });
});
