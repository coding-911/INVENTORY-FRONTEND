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

// S-49 처리 정정: 유형별 입력 화면을 원래 값으로 채워 열고, 정정 사유와 함께 정정 API로 보낸다.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "park",
  name: "박창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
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
};
const B01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c2",
  locationCode: "B-01",
  locationName: "2층 선반",
  locationType: "INTERNAL",
};
const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const NEW_TX = "0195f0b2-0000-7000-8000-0000000000ab";
const DOC_ID = "0195f0b2-0000-7000-8000-0000000003d1";
const TRADE_LINE = "0195f0b2-0000-7000-8000-0000000003e1";
const E1 = { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-001" };
const E2 = { id: "0195f0b2-0000-7000-8000-00000000e002", serialNo: null };

let lineId = 0;
const line = (product: typeof UPS, location: typeof A01, delta: number, extra: object = {}) => ({
  id: `0195f0b2-0000-7000-8000-0000000001${String(++lineId).padStart(2, "0")}`,
  lineNo: lineId,
  product: ref(product),
  itemCodeSnapshot: product.itemCode,
  productNameSnapshot: product.productName,
  location,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantityDelta: delta,
  ...extra,
});

const tx = (transactionType: string, lines: object[], extra: object = {}) => ({
  id: TX,
  transactionNo: "ST-20261201-000001",
  transactionType,
  businessDate: "2026-12-01",
  status: "POSTED",
  createdBy: { id: ME.id, name: "박창고" },
  createdAt: "2026-12-01T01:00:00Z",
  reversedBy: [],
  lines,
  ...extra,
});

/** 케이블 3개를 A-01 → B-01, UPS SN-001을 A-01 → B-01로 옮긴 처리. */
const TRANSFER = tx("TRANSFER", [
  line(CABLE, A01, -3, { pairId: "p1" }),
  line(CABLE, B01, 3, { pairId: "p1" }),
  line(UPS, A01, -1, { pairId: "p2", equipment: E1 }),
  line(UPS, B01, 1, { pairId: "p2", equipment: E1 }),
]);

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let detail: Record<string, unknown> = TRANSFER;
let doc: Record<string, unknown> = {};
const DELIVERY = { id: "dl-1", deliveryNo: "DL-001", place: "본관 3층" };
let delivery: Record<string, unknown> = DELIVERY;
let posts: { url: string; body: unknown }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) =>
    ok(params.id === NEW_TX ? { ...detail, id: NEW_TX, relatedTransactionId: TX } : detail),
  ),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/product", () => page([UPS, CABLE])),
  http.get("*/api/v1/warehouse/location", () => page([A01, B01])),
  http.get("*/api/v1/equipment", () => page([])),
  // 출고·위치 옮기기의 위치 고르기가 위치별 재고를 읽는다.
  http.get("*/api/v1/inventory/stock", () => page([])),
  http.get("*/api/v1/project/trade-document/:id", () => ok(doc)),
  http.get("*/api/v1/delivery", ({ request }) =>
    page(new URL(request.url).searchParams.get("transactionId") === TX ? [delivery] : []),
  ),
  http.post("*/api/v1/*/correction", async ({ request }) => {
    posts.push({ url: new URL(request.url).pathname, body: await request.json() });
    return ok({ reversal: { id: "r" }, correction: { id: NEW_TX } }, 201);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  detail = TRANSFER;
  doc = {};
  delivery = DELIVERY;
  posts = [];
});
afterAll(() => server.close());

function open(path = `/stock/transactions/${TX}`) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe("S-49 정정 버튼", () => {
  it("STOCK_OPERATE가 없으면 없고, 있으면 정정 화면으로 간다", async () => {
    open();
    expect(
      await screen.findByRole("heading", { name: "위치 옮기기 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "정정" })).not.toBeInTheDocument();
  });

  it("초기 재고는 STOCK_ADJUST가 있어야 버튼이 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("OPENING", [line(CABLE, A01, 2)]);
    open();
    expect(
      await screen.findByRole("heading", { name: "초기 재고 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "정정" })).not.toBeInTheDocument();
  });

  it("취소 처리에는 버튼이 없다", async () => {
    me = withPermissions("STOCK_OPERATE", "STOCK_ADJUST");
    detail = tx("REVERSAL", [line(CABLE, A01, -2)]);
    open();
    expect(
      await screen.findByRole("heading", { name: "처리 취소 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "정정" })).not.toBeInTheDocument();
  });
});

describe("S-43 위치 옮기기 정정", () => {
  it("차입 재고를 옮긴 처리는 원래 소유로 채워 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const lent = {
      ownerType: "THIRD_PARTY",
      ownerPartner: { id: "lender", partnerName: "빌려준상사" },
    };
    detail = tx("TRANSFER", [
      line(CABLE, A01, -3, { pairId: "p1", ...lent }),
      line(CABLE, B01, 3, { pairId: "p1", ...lent }),
      line(CABLE, A01, -2, { pairId: "p2" }),
      line(CABLE, B01, 2, { pairId: "p2" }),
    ]);
    const ui = userEvent.setup();
    open();
    await ui.click(await screen.findByRole("link", { name: "정정" }));
    const form = await screen.findByRole("form", { name: "위치 옮기기 정정" });
    const first = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(within(first).getByRole("combobox", { name: "소유" })).toHaveTextContent(
      "타사(빌려준상사)",
    );
    await ui.type(within(form).getByRole("textbox", { name: "정정 사유" }), "날짜 잘못");
    await ui.click(within(form).getByRole("button", { name: "정정" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const { lines } = posts[0]!.body as { lines: Record<string, unknown>[] };
    expect(lines).toMatchObject([
      { quantity: 3, ownerType: "THIRD_PARTY", ownerPartnerId: "lender" },
      { quantity: 2 },
    ]);
    expect(lines[1]).not.toHaveProperty("ownerType");
  });

  it("원래 값으로 채우고, 사유 없이는 보내지 않고, 보내면 새 처리로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    const router = open();
    await ui.click(await screen.findByRole("link", { name: "정정" }));

    const form = await screen.findByRole("form", { name: "위치 옮기기 정정" });
    const first = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(within(first).getByRole("combobox", { name: "제품" })).toHaveValue(
      "09990001 전원 케이블",
    );
    expect(within(first).getByRole("combobox", { name: "출발 위치" })).toHaveValue("A-01 1층 선반");
    expect(within(first).getByRole("combobox", { name: "도착 위치" })).toHaveValue("B-01 2층 선반");
    expect(within(first).getByRole("textbox", { name: "수량" })).toHaveValue("3");
    const second = within(form).getByRole("rowgroup", { name: "2번 줄" });
    expect(within(second).getByText("SN-001")).toBeInTheDocument();
    // 정정은 원래 처리를 되돌린 뒤 옮기므로 지금 출발 위치 재고와 견주지 않는다.
    expect(within(first).getByRole("textbox", { name: "수량" })).not.toHaveAccessibleDescription();

    await ui.click(within(form).getByRole("button", { name: "정정" }));
    expect(await within(form).findByText("정정 사유를 넣어 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    const reason = within(form).getByRole("textbox", { name: "정정 사유" });
    await waitFor(() => expect(reason).toHaveFocus());

    // 사유만 넣었어도 떠나기 전에 묻는다.
    await ui.type(reason, "수량 잘못 넣음");
    await ui.click(within(form).getByRole("link", { name: "취소" }));
    await ui.click(await screen.findByRole("button", { name: "계속 입력" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await ui.clear(within(first).getByRole("textbox", { name: "수량" }));
    await ui.type(within(first).getByRole("textbox", { name: "수량" }), "2");
    await ui.click(within(form).getByRole("button", { name: "정정" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("위치 옮기기를 정정했습니다")).toBeInTheDocument();
    expect(posts[0]!.url).toBe(`/api/v1/inventory/transfer/${TX}/correction`);
    expect(posts[0]!.body).toMatchObject({
      reason: "수량 잘못 넣음",
      businessDate: "2026-12-01",
      lines: [
        {
          productId: CABLE.id,
          fromLocationId: A01.id,
          toLocationId: B01.id,
          stockCondition: "AVAILABLE",
          quantity: 2,
        },
        { productId: UPS.id, quantity: 1, equipmentIds: [E1.id] },
      ],
    });
  });
});

describe("정정의 장비 고르기", () => {
  it("원래 장비는 지금 그 자리에 없어도 목록에 있어 뺐다가 다시 고를 수 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open(`/stock/transactions/${TX}/correction`);

    const form = await screen.findByRole("form", { name: "위치 옮기기 정정" });
    const second = within(form).getByRole("rowgroup", { name: "2번 줄" });
    await ui.click(within(second).getByTestId("CancelIcon"));
    expect(within(second).queryByText("SN-001")).not.toBeInTheDocument();

    await ui.click(within(second).getByRole("combobox", { name: "옮길 장비" }));
    await ui.click(await screen.findByRole("option", { name: "SN-001" }));
    expect(within(second).getByText("SN-001")).toBeInTheDocument();
    expect(within(second).getByText("1대")).toBeInTheDocument();
  });
});

describe("S-84 초기 재고 정정", () => {
  it("STOCK_ADJUST만 있으면 열리고 시리얼을 채운다(모르는 시리얼은 비운다)", async () => {
    me = withPermissions("STOCK_ADJUST");
    detail = tx("OPENING", [
      line(UPS, A01, 1, { equipment: E1 }),
      line(UPS, A01, 1, { equipment: E2 }),
    ]);
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);

    const form = await screen.findByRole("form", { name: "초기 재고 정정" });
    expect(within(form).getByRole("textbox", { name: "수량" })).toHaveValue("2");
    expect(within(form).getByRole("textbox", { name: /시리얼/ })).toHaveValue("SN-001");
    await ui.type(within(form).getByRole("textbox", { name: /정정 사유/ }), "위치 잘못 넣음");
    const quantity = within(form).getByRole("textbox", { name: "수량" });
    await ui.type(quantity, "0000");
    await ui.click(within(form).getByRole("button", { name: "정정" }));
    expect(
      await within(form).findByText("시리얼 제품은 한 번에 10,000대까지 넣을 수 있습니다"),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(form).getByRole("button", { name: "정정" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("초기 재고를 정정했습니다")).toBeInTheDocument();
    expect(posts[0]!.url).toBe(`/api/v1/inventory/opening/${TX}/correction`);
    expect(posts[0]!.body).toMatchObject({
      reason: "위치 잘못 넣음",
      businessDate: "2026-12-01",
      lines: [{ productId: UPS.id, quantity: 2, serials: [{ serialNo: "SN-001" }, {}] }],
    });
  });

  it("STOCK_OPERATE만 있으면 정정 화면을 열 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("OPENING", [line(CABLE, A01, 2)]);
    open(`/stock/transactions/${TX}/correction`);
    // 권한 없는 화면(U4-15): 화면 이름, 모자라는 권한, 누구에게 말할지, 돌아갈 길.
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("처리 정정");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(
      '"재고 조정" 권한이 있어야 합니다. 관리자에게 권한을 요청하세요.',
    );
    expect(screen.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
  });
});

describe("S-41 발주 입고 정정", () => {
  it("마감·완료된 문서도 되돌린 수량까지 받을 수 있게 열고, 그 이상은 막는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("RECEIPT", [line(CABLE, A01, 3, { tradeLineId: TRADE_LINE })], {
      source: { type: "TRADE_DOCUMENT", id: DOC_ID },
      referenceNo: "TS-1",
    });
    doc = {
      id: DOC_ID,
      tradeType: "PURCHASE",
      status: "COMPLETED",
      documentNo: "PO-001",
      lines: [
        {
          id: TRADE_LINE,
          lineNo: 1,
          product: ref(CABLE),
          route: "WAREHOUSE",
          quantity: 5,
          remainingQuantity: 0,
        },
      ],
    };
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);

    const form = await screen.findByRole("form", { name: "발주 입고 정정" });
    const item = within(form).getByRole("rowgroup", { name: "1번 품목" });
    expect(within(item).getByText("3")).toBeInTheDocument(); // 잔량 = 되돌린 수량
    const quantity = within(item).getByRole("textbox", { name: "받은 수량" });
    expect(quantity).toHaveValue("3");
    expect(within(form).getByRole("textbox", { name: "거래명세서 번호" })).toHaveValue("TS-1");

    await ui.type(within(form).getByRole("textbox", { name: /정정 사유/ }), "수량 잘못 넣음");
    await ui.clear(quantity);
    await ui.type(quantity, "4");
    await ui.click(within(form).getByRole("button", { name: "정정" }));
    expect(await within(item).findByText("잔량(3)보다 많습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(form).getByRole("button", { name: "정정" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    expect(posts[0]!.url).toBe(`/api/v1/delivery/receipt/${TX}/correction`);
    expect(posts[0]!.body).toMatchObject({
      reason: "수량 잘못 넣음",
      tradeDocumentId: DOC_ID,
      referenceNo: "TS-1",
      lines: [{ tradeLineId: TRADE_LINE, locationId: A01.id, quantity: 2 }],
    });
  });
});

describe("S-60 창고 출고 정정", () => {
  it("내보낸 장비를 채우고 정정 API로 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("ISSUE", [line(UPS, A01, -1, { tradeLineId: TRADE_LINE, equipment: E1 })], {
      source: { type: "TRADE_DOCUMENT", id: DOC_ID },
    });
    doc = {
      id: DOC_ID,
      tradeType: "SALES",
      status: "COMPLETED",
      documentNo: "SO-001",
      lines: [
        {
          id: TRADE_LINE,
          lineNo: 1,
          product: ref(UPS),
          route: "WAREHOUSE",
          quantity: 1,
          remainingQuantity: 0,
        },
      ],
    };
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);

    const form = await screen.findByRole("form", { name: "창고 출고 정정" });
    expect(within(form).getByText("SN-001")).toBeInTheDocument();
    expect(within(form).getByRole("textbox", { name: /납품 장소/ })).toHaveValue("본관 3층");
    await ui.type(within(form).getByRole("textbox", { name: /정정 사유/ }), "날짜 잘못 넣음");
    await ui.click(within(form).getByRole("button", { name: "정정" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    expect(posts[0]!.url).toBe(`/api/v1/delivery/issue/${TX}/correction`);
    expect(posts[0]!.body).toMatchObject({
      reason: "날짜 잘못 넣음",
      tradeDocumentId: DOC_ID,
      place: "본관 3층",
      lines: [{ tradeLineId: TRADE_LINE, locationId: A01.id, quantity: 1, equipmentIds: [E1.id] }],
    });
  });
});

describe("S-60 구성 묶음 납품 정정", () => {
  it("납품 때 구성으로 채우고 같은 묶음·세트 수로 보낸다(지금 묶음은 읽지 않는다)", async () => {
    me = withPermissions("STOCK_OPERATE");
    const cableLine = "0195f0b2-0000-7000-8000-0000000003e2";
    const fanLine = "0195f0b2-0000-7000-8000-0000000003e3";
    const FAN = {
      ...CABLE,
      id: "0195f0b2-0000-7000-8000-0000000000b4",
      itemCode: "09990003",
      productName: "팬",
    };
    detail = tx("ISSUE", [line(CABLE, A01, -3, { tradeLineId: cableLine })], {
      source: { type: "TRADE_DOCUMENT", id: DOC_ID },
    });
    const tradeLine = (id: string, lineNo: number, product: typeof UPS, quantity: number) => ({
      id,
      lineNo,
      product: ref(product),
      route: "WAREHOUSE",
      quantity,
      remainingQuantity: quantity,
    });
    doc = {
      id: DOC_ID,
      tradeType: "SALES",
      status: "CONFIRMED",
      documentNo: "SO-001",
      lines: [tradeLine(cableLine, 1, CABLE, 1), tradeLine(fanLine, 2, FAN, 2)],
    };
    // 납품 뒤 묶음에서 케이블이 빠졌어도 회차에는 납품 때 구성(케이블 ×4)이 남아 있다. 팬은 묶음에 없던 품목이다.
    delivery = {
      ...DELIVERY,
      bundle: {
        id: "0195f0b2-0000-7000-8000-0000000007b1",
        bundleCode: "GXE3",
        bundleName: "GXE3 세트",
      },
      bundleSetQuantity: 1,
      componentShortage: true,
      bundleComponents: [{ product: ref(CABLE), quantityPerSet: 4 }],
    };
    const ui = userEvent.setup();
    open(`/stock/transactions/${TX}/correction`);

    const form = await screen.findByRole("form", { name: "창고 출고 정정" });
    expect(within(form).getByText(/09990001 전원 케이블: 3 \/ 4 \(1 부족\)/)).toBeInTheDocument();
    expect(within(form).queryByText(/팬/)).not.toBeInTheDocument();
    await ui.type(within(form).getByRole("textbox", { name: /정정 사유/ }), "수량 정정");
    await ui.click(within(form).getByRole("button", { name: "정정" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      bundle: { bundleId: "0195f0b2-0000-7000-8000-0000000007b1", setQuantity: 1 },
      lines: [{ tradeLineId: cableLine, locationId: A01.id, quantity: 3 }],
    });
  });
});

describe("S-44 검수 판정 정정", () => {
  it("원래 판정으로 채운 대화상자를 열고 정정 API로 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("INSPECTION_RESULT", [
      line(CABLE, A01, -4, { pairId: "p1", stockCondition: "INSPECTION" }),
      line(CABLE, A01, 4, { pairId: "p1", stockCondition: "DEFECTIVE" }),
    ]);
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/원래 판정: 검수 대기 → 불량 4개/)).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: "수량" })).toHaveValue("4");
    await ui.click(within(dialog).getByRole("combobox", { name: "판정" }));
    await ui.click(await screen.findByRole("option", { name: "정상" }));
    await ui.type(within(dialog).getByRole("textbox", { name: /정정 사유/ }), "판정 잘못 넣음");
    await ui.click(within(dialog).getByRole("button", { name: "정정" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    expect(posts[0]!.url).toBe(`/api/v1/inventory/inspection-result/${TX}/correction`);
    expect(posts[0]!.body).toMatchObject({
      reason: "판정 잘못 넣음",
      lines: [
        {
          productId: CABLE.id,
          locationId: A01.id,
          fromCondition: "INSPECTION",
          toCondition: "AVAILABLE",
          quantity: 4,
        },
      ],
    });
  });

  it("정정 사유나 수량만 넣어도 Esc로 닫지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("INSPECTION_RESULT", [
      line(CABLE, A01, -4, { pairId: "p1", stockCondition: "INSPECTION" }),
      line(CABLE, A01, 4, { pairId: "p1", stockCondition: "DEFECTIVE" }),
    ]);
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);
    const dialog = await screen.findByRole("dialog");
    const reason = await within(dialog).findByRole("textbox", { name: /정정 사유/ });
    await ui.type(reason, "판정 잘못 넣음");
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}/correction`);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await ui.clear(reason);
    const quantity = within(dialog).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}/correction`);
    expect(quantity).toHaveValue("3");
  });

  it("원래 판정에서 고친 것이 없으면 시리얼 제품이라도 Esc로 닫는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = tx("INSPECTION_RESULT", [
      line(UPS, A01, -1, { pairId: "p1", stockCondition: "INSPECTION", equipment: E1 }),
      line(UPS, A01, 1, { pairId: "p1", stockCondition: "AVAILABLE", equipment: E1 }),
    ]);
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}/correction`);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/원래 판정: 검수 대기 → 정상 1개/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("textbox", { name: "사유 (선택)" }));
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
  });
});
