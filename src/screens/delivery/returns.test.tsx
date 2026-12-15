import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler, emptyWarrantyHandler } from "../../test-handlers";
import { today } from "../common/work";

// S-64 고객 반품 받기, S-67 교체해 주기, S-65 공급사 반품, S-62·S-46·S-49 진입 버튼과 처리 취소.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김창고",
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
  itemCode: "C-100",
  productName: "케이블",
  serialManaged: false,
  isActive: true,
};
const ref = (p: typeof UPS) => ({ id: p.id, itemCode: p.itemCode, productName: p.productName });
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  isActive: true,
};
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  projectCode: "P-1",
  projectName: "센터",
};
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "고객사" };
const SUPPLIER = { id: "0195f0b2-0000-7000-8000-0000000000d3", partnerName: "버티브" };
const DELIVERED = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  serialStatus: "CONFIRMED",
  product: ref(UPS),
  status: "DELIVERED",
  project: PROJECT,
  deliveredPartner: CUSTOMER,
  ownerType: "OWN",
  version: 0,
  events: [],
};
const SPARE = {
  ...DELIVERED,
  id: "0195f0b2-0000-7000-8000-00000000e002",
  serialNo: "SN-002",
  status: "IN_STOCK",
  project: undefined,
  deliveredPartner: undefined,
  currentLocation: A01,
};
const DELIVERY = {
  id: "0195f0b2-0000-7000-8000-0000000000f1",
  deliveryNo: "DL-20261201-000001",
  route: "WAREHOUSE",
  status: "POSTED",
  project: PROJECT,
  customer: CUSTOMER,
  deliveryDate: "2026-12-01",
  transactionId: "0195f0b2-0000-7000-8000-0000000000aa",
  version: 0,
  returns: [],
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000000f2",
      lineNo: 1,
      product: ref(CABLE),
      quantity: 5,
      returnedQuantity: 2,
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000000f3",
      lineNo: 2,
      product: ref(UPS),
      quantity: 1,
      returnedQuantity: 0,
      equipment: { id: DELIVERED.id, serialNo: "SN-001" },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000000f4",
      lineNo: 3,
      product: ref(CABLE),
      quantity: 2,
      returnedQuantity: 2,
    },
  ],
};
const DOC = {
  id: "0195f0b2-0000-7000-8000-0000000000a1",
  documentNo: "PO-1",
  tradeType: "PURCHASE",
  status: "CONFIRMED",
  partner: SUPPLIER,
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000000a2",
      lineNo: 1,
      product: ref(CABLE),
      route: "WAREHOUSE",
      quantity: 10,
      fulfilledQuantity: 6,
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000000a3",
      lineNo: 2,
      product: ref(UPS),
      route: "DIRECT",
      quantity: 2,
      fulfilledQuantity: 2,
    },
  ],
};
const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const UNPLANNED = {
  id: "0195f0b2-0000-7000-8000-0000000000ab",
  transactionNo: "ST-20261201-000002",
  transactionType: "UNPLANNED_RECEIPT",
  businessDate: "2026-12-01",
  status: "POSTED",
  counterpartyPartner: SUPPLIER,
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000001a1",
      lineNo: 1,
      product: ref(CABLE),
      itemCodeSnapshot: CABLE.itemCode,
      productNameSnapshot: CABLE.productName,
      location: A01,
      stockCondition: "INSPECTION",
      ownerType: "OWN",
      quantityDelta: 4,
    },
  ],
};
const CUSTOMER_RETURN = {
  ...UNPLANNED,
  id: TX,
  transactionNo: "ST-20261201-000003",
  transactionType: "CUSTOMER_RETURN",
  businessDate: today(),
  counterpartyPartner: CUSTOMER,
  source: { type: "PROJECT", id: PROJECT.id },
  reason: "고장",
  lines: [{ ...UNPLANNED.lines[0], quantityDelta: 2 }],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let equipment: Record<string, unknown> = DELIVERED;
let transaction: Record<string, unknown> = UNPLANNED;
let posts: { path: string; body: unknown; key: string | null }[] = [];
let urls: URL[] = [];
let failWith: { code: string; message: string; details?: unknown } | null = null;

const record = (path: string) =>
  http.post(`*${path}`, async ({ request }) => {
    posts.push({ path, body: await request.json(), key: request.headers.get("Idempotency-Key") });
    if (failWith) {
      return HttpResponse.json(
        {
          status: 400,
          code: failWith.code,
          message: failWith.message,
          data: { details: failWith.details },
        },
        { status: 400 },
      );
    }
    return ok({ id: TX }, 201);
  });

const server = setupServer(
  ...layoutHandlers,
  emptyWarrantyHandler,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/:id", ({ params }) => ok(params.id === UPS.id ? UPS : CABLE)),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/equipment", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(url.searchParams.getAll("status").includes("IN_STOCK") ? [SPARE] : [DELIVERED]);
  }),
  http.get("*/api/v1/equipment/:id", () => ok(equipment)),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/delivery/:id", () => ok(DELIVERY)),
  http.get("*/api/v1/project/trade-document", () => page([DOC])),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/inventory/stock-transaction", () => page([UNPLANNED])),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(transaction)),
  record("/api/v1/delivery/customer-return"),
  record("/api/v1/delivery/exchange"),
  record("/api/v1/delivery/supplier-return"),
  record(`/api/v1/inventory/stock-transaction/${TX}/reversal`),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  equipment = DELIVERED;
  transaction = UNPLANNED;
  posts = [];
  urls = [];
  failWith = null;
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
  label: string | RegExp,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-64 고객 반품 받기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않고 납품 상세에 반품 받기가 없다", async () => {
    open("/stock/customer-return");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("납품 회차에서 열어 수량 품목과 시리얼 장비를 받는다(다 받은 품목은 빠진다)", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/deliveries/${DELIVERY.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "납품 DL-20261201-000001 반품 받기" }));
    const form = await screen.findByRole("form", { name: "고객 반품 받기" });
    const table = within(form).getByRole("table", { name: "반품 받을 품목" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);

    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText("받을 위치를 골라 주세요")).toBeInTheDocument();

    await pick(ui, form, "받을 위치", /^A-01/);
    await ui.type(within(form).getByLabelText(/반품 사유/), "고장");
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText("반품 받을 품목을 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.type(within(table).getByLabelText("1번 품목 반품 수량"), "4");
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText("1번 품목은 3개까지 반품 받을 수 있습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(within(table).getByLabelText("1번 품목 반품 수량"));
    await ui.type(within(table).getByLabelText("1번 품목 반품 수량"), "3");
    await ui.click(within(table).getByLabelText("2번 품목 SN-001 반품"));
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      locationId: A01.id,
      reason: "고장",
      lines: [
        { deliveryLineId: DELIVERY.lines[0]!.id, quantity: 3 },
        { equipmentId: DELIVERED.id },
      ],
    });
  });

  it("장비 상세에서 연 납품 장비를 받고, 반품 수량 초과는 받을 수 있는 수량을 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/equipment/${DELIVERED.id}`);
    const ui = userEvent.setup();
    expect(await screen.findByRole("link", { name: "교체해 주기" })).toBeInTheDocument();
    await ui.click(screen.getByRole("link", { name: "고객 반품" }));
    const form = await screen.findByRole("form", { name: "고객 반품 받기" });
    const line = within(form).getByRole("group", { name: "1번 줄" });
    expect(within(line).getByRole("combobox", { name: "반품 장비 (시리얼)" })).toHaveValue(
      "SN-001",
    );
    expect(within(line).getByText(/P-1/)).toBeInTheDocument();

    // 다음 줄은 먼저 고른 장비의 프로젝트로 좁힌다.
    urls = [];
    await ui.click(within(form).getByRole("button", { name: "장비 추가" }));
    await waitFor(() =>
      expect(urls.some((u) => u.searchParams.get("projectId") === PROJECT.id)).toBe(true),
    );
    await ui.click(within(form).getByRole("button", { name: "2번 줄 빼기" }));

    failWith = {
      code: "RETURN_EXCEEDS_DELIVERED",
      message: "납품·입고한 수량보다 많이 반품할 수 없습니다",
      details: { deliveryLineId: "x", returnable: 0, requested: 1 },
    };
    await pick(ui, form, "받을 위치", /^A-01/);
    await ui.type(within(form).getByLabelText(/반품 사유/), "고장");
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText(/반품할 수 있는 수량 0, 요청 1/)).toBeInTheDocument();
    expect(posts[0]!.body).toMatchObject({ lines: [{ equipmentId: DELIVERED.id }] });
  });
});

describe("S-64 고객 반품의 장비 줄", () => {
  it("스캔(Enter)으로 장비를 고르고, 장비가 빈 줄이 있으면 빼고 보내지 않고 막는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/customer-return");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "고객 반품 받기" });
    const receive = within(form).getByRole("button", { name: "반품 받기" });
    await pick(ui, form, "받을 위치", /^A-01/);
    await ui.type(within(form).getByLabelText(/반품 사유/), "고장");
    await ui.click(receive);
    expect(await within(form).findByText("반품 받을 장비를 골라 주세요")).toBeInTheDocument();

    const serialOf = (name: string) =>
      within(within(form).getByRole("group", { name })).getByRole("combobox", {
        name: "반품 장비 (시리얼)",
      });
    await ui.type(serialOf("1번 줄"), "sn-001{Enter}");
    await waitFor(() => expect(serialOf("1번 줄")).toHaveValue("SN-001"));
    expect(within(form).queryByText("반품 받을 장비를 골라 주세요")).not.toBeInTheDocument();

    await ui.click(within(form).getByRole("button", { name: "장비 추가" }));
    await ui.type(serialOf("2번 줄"), "SN-001{Enter}");
    expect(await within(form).findByText("SN-001은(는) 다른 줄에서 이미 골랐습니다")).toBeVisible();
    await ui.click(receive);
    expect(await within(form).findByText("장비를 고르거나 줄을 빼 주세요")).toBeInTheDocument();
    // 막은 까닭과 스캔이 안 된 까닭이 함께 보인다.
    expect(within(form).getByText("SN-001은(는) 다른 줄에서 이미 골랐습니다")).toBeVisible();
    expect(posts).toHaveLength(0);

    await ui.click(within(form).getByRole("button", { name: "2번 줄 빼기" }));
    await ui.click(receive);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({ lines: [{ equipmentId: DELIVERED.id }] });
  });

  it.each([
    ["/stock/customer-return", "고객 반품 받기", "반품 장비 (시리얼)", "반품 받기"],
    ["/stock/exchange", "교체해 주기", "회수 장비 (시리얼)", "교체하기"],
  ])("%s 는 시리얼을 찾는 동안 보내지 않는다", async (path, formName, label, send) => {
    server.use(
      http.get("*/api/v1/equipment", ({ request }) =>
        new URL(request.url).searchParams.get("size") === "200"
          ? new Promise(() => {})
          : page([DELIVERED]),
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    open(path);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: formName });
    const button = within(form).getByRole("button", { name: send });
    expect(button).toBeEnabled();
    await ui.type(within(form).getByRole("combobox", { name: label }), "SN-001{Enter}");
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).toBeEnabled();
  });
});

describe("S-67 교체해 주기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/exchange");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("회수 장비와 같은 제품의 정상 재고로 교체하고 보증 기간을 직접 넣는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/exchange?equipment=${DELIVERED.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "교체해 주기" });
    const item = within(form).getByRole("group", { name: "1번 교체" });
    expect(within(item).getByRole("combobox", { name: "회수 장비 (시리얼)" })).toHaveValue(
      "SN-001",
    );

    await pick(ui, item, "받을 위치", /^A-01/);
    await pick(ui, item, "대체 장비 (시리얼)", /SN-002/);
    const spareQuery = urls.find((u) => u.searchParams.getAll("status").includes("IN_STOCK"))!;
    expect(spareQuery.searchParams.get("productId")).toBe(UPS.id);

    await ui.type(within(form).getByLabelText(/교체 사유/), "초기 불량");
    await ui.click(within(item).getByLabelText("보증 기간 직접 넣기"));
    await ui.type(within(item).getByLabelText("보증 시작일"), "2026-12-01");
    await ui.type(within(item).getByLabelText("보증 종료일"), "2026-11-01");
    await ui.click(within(form).getByRole("button", { name: "교체하기" }));
    expect(await screen.findByText("종료일은 시작일과 같거나 뒤여야 합니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(within(item).getByLabelText("보증 종료일"));
    await ui.type(within(item).getByLabelText("보증 종료일"), "2028-11-30");
    await ui.click(within(form).getByRole("button", { name: "교체하기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      reason: "초기 불량",
      items: [
        {
          returnedEquipmentId: DELIVERED.id,
          receiveLocationId: A01.id,
          replacementEquipmentId: SPARE.id,
          warranty: { startDate: "2026-12-01", endDate: "2028-11-30" },
        },
      ],
    });
  });
});

describe("S-67 교체해 주기의 회수 장비", () => {
  it("같은 회수 장비를 다시 골라도 대체 장비가 남는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/exchange?equipment=${DELIVERED.id}`);
    const ui = userEvent.setup();
    const item = await screen.findByRole("group", { name: "1번 교체" });
    await ui.type(
      within(item).getByRole("combobox", { name: "대체 장비 (시리얼)" }),
      "SN-002{Enter}",
    );
    const replacement = within(item).getByRole("combobox", { name: "대체 장비 (시리얼)" });
    await waitFor(() => expect(replacement).toHaveValue("SN-002"));
    await pick(ui, item, "회수 장비 (시리얼)", /SN-001/);
    expect(replacement).toHaveValue("SN-002");
  });
});

describe("S-65 공급사 반품", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/supplier-return");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("발주 문서의 창고 품목을 환불로 돌려보낸다(직납 품목은 고를 수 없다)", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/supplier-return?purchase=${DOC.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    expect(await within(form).findByText(/공급사 버티브에 돌려보냅니다/)).toBeInTheDocument();
    const line = within(form).getByRole("group", { name: "1번 줄" });
    await ui.click(within(line).getByRole("combobox", { name: "품목" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await ui.click(screen.getByRole("option", { name: /1번 · C-100/ }));
    await pick(ui, line, "보낼 위치", /^A-01/);
    const quantity = within(line).getByLabelText("수량");
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await pick(ui, form, "반품 종류", /반품 환불/);
    await ui.type(within(form).getByLabelText(/반품 사유/), "단가 협의");
    await ui.click(within(form).getByRole("button", { name: "공급사에 반품" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      purchaseDocumentId: DOC.id,
      reasonCode: "REFUND",
      reason: "단가 협의",
      lines: [
        {
          tradeLineId: DOC.lines[0]!.id,
          locationId: A01.id,
          stockCondition: "AVAILABLE",
          quantity: 2,
        },
      ],
    });
  });

  it("고른 발주 문서 칸을 다시 열면 문서가 보이고, 같은 문서를 또 골라도 줄이 남는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.get("*/api/v1/project/trade-document", ({ request }) => {
        const no = new URL(request.url).searchParams.get("documentNo") ?? "";
        return page([DOC].filter((d) => d.documentNo.includes(no)));
      }),
    );
    open(`/stock/supplier-return?purchase=${DOC.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    const line = within(form).getByRole("group", { name: "1번 줄" });
    expect(await within(form).findByText(/공급사 버티브에 돌려보냅니다/)).toBeInTheDocument();
    await pick(ui, line, "품목", /1번 · C-100/);
    // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
    await new Promise((r) => setTimeout(r, 400));
    await pick(ui, form, /발주 문서/, /PO-1 · 버티브/);
    expect(within(line).getByRole("combobox", { name: "품목" })).toHaveTextContent(/C-100/);
  });

  it("발주 없이 입고한 처리(S-49)에서 열면 입고 위치·검수 대기로 채워 돌려보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${UNPLANNED.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "공급사 반품" }));
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    const line = within(form).getByRole("group", { name: "1번 줄" });
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: /발주 없이 입고한 처리/ })).toHaveValue(
        "ST-20261201-000002 · 버티브",
      ),
    );
    await pick(ui, line, "품목", /C-100/);
    expect(within(line).getByRole("combobox", { name: "보낼 위치" })).toHaveValue("A-01 1층 선반");
    await ui.type(within(form).getByLabelText(/반품 사유/), "오배송");
    await ui.click(within(form).getByRole("button", { name: "공급사에 반품" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      unplannedReceiptId: UNPLANNED.id,
      reasonCode: "EXCHANGE_REQUEST",
      reason: "오배송",
      lines: [
        { productId: CABLE.id, locationId: A01.id, stockCondition: "INSPECTION", quantity: 1 },
      ],
    });
  });
});

describe("S-49 반품·교체 처리 취소", () => {
  it("고객 반품은 묶음 전체만 취소하고 프로젝트로 이어진다", async () => {
    me = withPermissions("STOCK_OPERATE");
    transaction = CUSTOMER_RETURN;
    open(`/stock/transactions/${TX}`);
    const ui = userEvent.setup();
    expect(await screen.findByRole("link", { name: "프로젝트 보기" })).toHaveAttribute(
      "href",
      `/projects/${PROJECT.id}`,
    );
    await ui.click(screen.getByRole("button", { name: "처리 취소" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/고객 반품은 묶음 전체만 취소합니다/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("group", { name: "취소할 줄" })).not.toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 받음");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ reason: "잘못 받음", lineIds: [] });
  });

  it("반품을 받은 출고 취소는 반품을 먼저 취소하라고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    transaction = { ...CUSTOMER_RETURN, transactionType: "ISSUE", source: undefined };
    failWith = {
      code: "REVERSAL_NOT_ALLOWED",
      message: "반품을 받은 출고는 취소할 수 없습니다",
      details: { reason: "RETURNED" },
    };
    open(`/stock/transactions/${TX}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "처리 취소" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 냄");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(
      await within(dialog).findByText(/그 반품 처리를 먼저 취소해 주세요/),
    ).toBeInTheDocument();
  });

  it("공급사에 반품한 입고 취소는 공급사 반품을 먼저 취소하라고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    transaction = { ...UNPLANNED, id: TX, businessDate: today() };
    failWith = {
      code: "REVERSAL_NOT_ALLOWED",
      message: "취소할 수 없는 처리입니다",
      details: { reason: "SUPPLIER_RETURNED" },
    };
    open(`/stock/transactions/${TX}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "처리 취소" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 받음");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText(/공급사 반품을 먼저 취소해 주세요/)).toBeInTheDocument();
  });
});
