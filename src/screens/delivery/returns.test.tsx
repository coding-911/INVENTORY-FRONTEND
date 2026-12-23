import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { today } from "../common/work";

// S-64 고객 반품 받기, S-67 교체해 주기, S-65 공급사 반품, S-62 진입 버튼.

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

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let posts: { path: string; body: unknown; key: string | null }[] = [];
let urls: URL[] = [];
let failWith: {
  code: string;
  message: string;
  details?: unknown;
  errors?: { field: string; code: string; message: string }[];
} | null = null;

const record = (path: string) =>
  http.post(`*${path}`, async ({ request }) => {
    posts.push({ path, body: await request.json(), key: request.headers.get("Idempotency-Key") });
    if (failWith) {
      return HttpResponse.json(
        {
          status: 400,
          code: failWith.code,
          message: failWith.message,
          data: { details: failWith.details, errors: failWith.errors },
        },
        { status: 400 },
      );
    }
    return ok({ id: TX }, 201);
  });

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/:id", ({ params }) => ok(params.id === UPS.id ? UPS : CABLE)),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/equipment", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(url.searchParams.getAll("status").includes("IN_STOCK") ? [SPARE] : [DELIVERED]);
  }),
  http.get("*/api/v1/equipment/:id", () => ok(DELIVERED)),
  http.get("*/api/v1/delivery", ({ request }) => {
    urls.push(new URL(request.url));
    return page([DELIVERY]);
  }),
  http.get("*/api/v1/delivery/:id", () => ok(DELIVERY)),
  http.get("*/api/v1/project/trade-document", () => page([DOC])),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/inventory/stock-transaction", () => page([UNPLANNED])),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(UNPLANNED)),
  // 보낼 위치 고르기가 읽는 위치별 재고: A-01에 그 상태로 5개.
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const query = new URL(request.url).searchParams;
    return page([
      {
        product: { id: query.get("productId") },
        location: A01,
        stockCondition: query.get("stockCondition"),
        ownerType: "OWN",
        quantity: 5,
      },
    ]);
  }),
  http.get("*/api/v1/allocation", () => page([])),
  record("/api/v1/delivery/customer-return"),
  record("/api/v1/delivery/exchange"),
  record("/api/v1/delivery/supplier-return"),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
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

  it("화면을 나가지 않고 납품 회차를 골라 그 회차의 품목을 연다 (OP6)", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open("/stock/customer-return");
    const ui = userEvent.setup();
    const box = await screen.findByRole("combobox", { name: "납품 회차" });
    await ui.click(box);
    await ui.click(await screen.findByRole("option", { name: /^DL-20261201-000001 · 2026-12-01/ }));
    await waitFor(() => expect(router.state.location.search).toBe(`?delivery=${DELIVERY.id}`));
    const form = await screen.findByRole("form", { name: "고객 반품 받기" });
    expect(await within(form).findByRole("table", { name: "반품 받을 품목" })).toBeVisible();
    const sent = urls.find((u) => u.pathname.endsWith("/api/v1/delivery"));
    expect(sent?.searchParams.get("status")).toBe("POSTED");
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

    // 1번을 고르지 않고 보내면 서버의 첫 줄은 화면의 2번 품목이다. 보낸 뒤 고쳐도 보낸 때의 이름을 쓴다.
    failWith = {
      code: "VALIDATION_FAILED",
      message: "입력 내용을 확인해 주세요",
      errors: [
        { field: "lines[0].equipmentId", code: "INVALID", message: "이미 반품한 장비입니다" },
        { field: "locationId", code: "INVALID", message: "쓸 수 없는 위치입니다" },
      ],
    };
    await ui.click(within(table).getByLabelText("2번 품목 SN-001 반품"));
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText("2번 품목: 이미 반품한 장비입니다")).toBeInTheDocument();
    expect(screen.getByText("받을 위치: 쓸 수 없는 위치입니다")).toBeInTheDocument();
    await ui.click(within(table).getByLabelText("2번 품목 SN-001 반품"));
    expect(screen.getByText("2번 품목: 이미 반품한 장비입니다")).toBeInTheDocument();
    failWith = null;
    posts = [];
    expect(posts).toHaveLength(0);

    await ui.type(within(table).getByLabelText("1번 품목 반품 수량"), "4");
    // 넘은 수는 누르기 전에 그 칸에 보인다.
    expect(
      within(screen.getByRole("rowgroup", { name: "1번 품목" })).getByText("4 / 받을 수 있음 3"),
    ).toBeInTheDocument();
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));
    expect(await screen.findByText("1번 품목은 3개까지 반품 받을 수 있습니다")).toBeInTheDocument();
    await waitFor(() => expect(within(table).getByLabelText("1번 품목 반품 수량")).toHaveFocus());
    expect(posts).toHaveLength(0);

    await ui.clear(within(table).getByLabelText("1번 품목 반품 수량"));
    expect(screen.queryByText("1번 품목은 3개까지 반품 받을 수 있습니다")).not.toBeInTheDocument();
    await ui.type(within(table).getByLabelText("1번 품목 반품 수량"), "3");
    await ui.click(within(table).getByLabelText("2번 품목 SN-001 반품"));
    await ui.click(within(form).getByRole("button", { name: "반품 받기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 처리 상세가 무엇을 했는지와 다음 할 일을 보이게 알림 글자를 넘긴다.
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("고객 반품을 받았습니다")).toBeInTheDocument();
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

  it("받을 수 있음 모두 채우기는 수량 품목만 채우고 시리얼 장비는 고르지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/customer-return?delivery=${DELIVERY.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "고객 반품 받기" });
    const table = within(form).getByRole("table", { name: "반품 받을 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["품목", "Item Code", "제품명", "받을 수 있음", "반품 수량"]);
    await ui.click(within(form).getByRole("button", { name: "받을 수 있음 모두 채우기" }));
    expect(within(table).getByLabelText("1번 품목 반품 수량")).toHaveValue("3");
    expect(within(table).getByLabelText("2번 품목 SN-001 반품")).not.toBeChecked();
  });

  it("주소의 납품 장비를 받고, 반품 수량 초과는 받을 수 있는 수량을 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/customer-return?equipment=${DELIVERED.id}`);
    const ui = userEvent.setup();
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
    await ui.type(within(item).getByLabelText(/^보증 시작일/), "2026-12-01");
    await ui.type(within(item).getByLabelText(/^보증 종료일/), "2026-11-01");
    await ui.click(within(form).getByRole("button", { name: "교체하기" }));
    expect(await screen.findByText("종료일은 시작일과 같거나 뒤여야 합니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(within(item).getByLabelText(/^보증 종료일/));
    await ui.type(within(item).getByLabelText(/^보증 종료일/), "2028-11-30");
    failWith = {
      code: "VALIDATION_FAILED",
      message: "입력 내용을 확인해 주세요",
      errors: [
        {
          field: "items[0].replacementEquipmentId",
          code: "INVALID",
          message: "배정된 장비입니다",
        },
      ],
    };
    await ui.click(within(form).getByRole("button", { name: "교체하기" }));
    expect(await screen.findByText("1번 교체(SN-001): 배정된 장비입니다")).toBeInTheDocument();
    failWith = null;
    posts = [];
    await ui.click(within(form).getByRole("button", { name: "교체하기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("장비를 교체했습니다")).toBeInTheDocument();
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

  it("다른 회수 장비로 바꿔 대체 장비가 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const another = {
      ...DELIVERED,
      id: "0195f0b2-0000-7000-8000-00000000e003",
      serialNo: "SN-003",
    };
    server.use(
      http.get("*/api/v1/equipment", ({ request }) =>
        page(
          new URL(request.url).searchParams.getAll("status").includes("IN_STOCK")
            ? [SPARE]
            : [DELIVERED, another],
        ),
      ),
    );
    open(`/stock/exchange?equipment=${DELIVERED.id}`);
    const ui = userEvent.setup();
    const item = await screen.findByRole("group", { name: "1번 교체" });
    await pick(ui, item, "대체 장비 (시리얼)", /SN-002/);
    await pick(ui, item, "회수 장비 (시리얼)", /SN-003/);
    const dialog = screen.getByRole("dialog", { name: "회수 장비 바꾸기" });
    expect(
      within(dialog).getByText("SN-001에서 SN-003(으)로 바꾸면 고른 대체 장비 SN-002를 비웁니다"),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const returned = within(item).getByRole("combobox", { name: "회수 장비 (시리얼)" });
    await waitFor(() => expect(returned).toHaveValue("SN-001"));
    expect(within(item).getByRole("combobox", { name: "대체 장비 (시리얼)" })).toHaveValue(
      "SN-002",
    );

    await pick(ui, item, "회수 장비 (시리얼)", /SN-003/);
    await ui.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "회수 장비 바꾸기" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(returned).toHaveValue("SN-003");
    expect(within(item).getByRole("combobox", { name: "대체 장비 (시리얼)" })).toHaveValue("");
  });

  it("원래 장비의 보증과 대체 장비의 소유·배정을 보이고, 다른 곳에 배정된 장비는 고를 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const OTHER_PROJECT = {
      id: "0195f0b2-0000-7000-8000-0000000000d9",
      projectCode: "P-2",
      projectName: "지사",
    };
    const lent = {
      ...SPARE,
      id: "0195f0b2-0000-7000-8000-00000000e004",
      serialNo: "SN-004",
      ownerType: "THIRD_PARTY",
      ownerPartner: SUPPLIER,
    };
    const kept = { ...SPARE, id: "0195f0b2-0000-7000-8000-00000000e005", serialNo: "SN-005" };
    const allocated = (equipment: { id: string }, project: typeof PROJECT) => ({
      id: `a-${equipment.id}`,
      equipment,
      target: { type: "PROJECT", project },
      status: "ACTIVE",
    });
    server.use(
      http.get("*/api/v1/equipment/:id", () =>
        ok({
          ...DELIVERED,
          warranty: { startDate: "2025-03-04", endDate: "2099-03-03", status: "CONFIRMED" },
        }),
      ),
      http.get("*/api/v1/equipment", ({ request }) =>
        page(
          new URL(request.url).searchParams.getAll("status").includes("IN_STOCK")
            ? [SPARE, lent, kept]
            : [DELIVERED],
        ),
      ),
      http.get("*/api/v1/allocation", () =>
        page([allocated(kept, OTHER_PROJECT), allocated(lent, PROJECT)]),
      ),
    );
    open(`/stock/exchange?equipment=${DELIVERED.id}`);
    const ui = userEvent.setup();
    const item = await screen.findByRole("group", { name: "1번 교체" });
    expect(
      within(item).getByText("원래 장비 보증: 2025-03-04 ~ 2099-03-03, 보증 중"),
    ).toBeInTheDocument();

    await ui.click(within(item).getByRole("combobox", { name: "대체 장비 (시리얼)" }));
    expect(
      await screen.findByRole("option", { name: /SN-004.*타사 · 버티브 · 이 프로젝트 배정/ }),
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("option", { name: /SN-005.*P-2 지사 배정/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("보증 날짜를 모르는 장비는 미확인으로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/exchange?equipment=${DELIVERED.id}`);
    const item = await screen.findByRole("group", { name: "1번 교체" });
    expect(within(item).getByText("원래 장비 보증: 미확인")).toBeInTheDocument();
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
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    // 빠진 칸을 한 번에 모두 알리고 첫 칸으로 옮긴다.
    await ui.type(within(form).getByLabelText(/반품 사유/), "단가 협의");
    await ui.click(within(form).getByRole("button", { name: "공급사에 반품" }));
    expect(await within(line).findByText("품목을 골라 주세요")).toBeInTheDocument();
    expect(within(line).getByText("보낼 위치를 골라 주세요")).toBeInTheDocument();
    await waitFor(() => expect(within(line).getByRole("combobox", { name: "품목" })).toHaveFocus());

    await ui.click(within(line).getByRole("combobox", { name: "품목" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await ui.click(screen.getByRole("option", { name: /1번 · C-100/ }));
    await pick(ui, line, "보낼 위치", /^A-01/);
    // 보낼 위치는 그 품목의 자사 소유 재고가 있는 위치를 수량과 함께 보인다.
    expect(within(line).getByText("이 위치 정상 5")).toBeInTheDocument();
    const quantity = within(line).getByLabelText(/^수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(form).getByRole("radio", { name: /^반품 환불/ }));
    failWith = {
      code: "VALIDATION_FAILED",
      message: "입력 내용을 확인해 주세요",
      errors: [
        { field: "reasonCode", code: "INVALID", message: "고를 수 없습니다" },
        { field: "lines[0].quantity", code: "MAX", message: "너무 큰 수량입니다" },
      ],
    };
    await ui.click(within(form).getByRole("button", { name: "공급사에 반품" }));
    expect(await screen.findByText("반품 종류: 고를 수 없습니다")).toBeInTheDocument();
    expect(screen.getByText("1번 줄(C-100 케이블): 너무 큰 수량입니다")).toBeInTheDocument();
    failWith = null;
    posts = [];
    await ui.click(within(form).getByRole("button", { name: "공급사에 반품" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("공급사에 반품했습니다")).toBeInTheDocument();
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

  it("보낼 위치의 그 상태 재고보다 많이 넣으면 보내기 전에 그 칸에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/supplier-return?purchase=${DOC.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    const line = await within(form).findByRole("rowgroup", { name: "1번 줄" });
    await ui.click(within(line).getByRole("combobox", { name: "품목" }));
    await ui.click(screen.getByRole("option", { name: /1번 · C-100/ }));
    await pick(ui, line, "보낼 위치", /^A-01/);
    const quantity = within(line).getByLabelText(/^수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    expect(quantity).toHaveAccessibleDescription("6 / 이 위치 정상 재고 5");
    expect(quantity).toBeInvalid();
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    expect(quantity).toBeValid();

    // 같은 품목을 두 줄에서 같은 위치로 보내면 합계로 견준다.
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.click(within(form).getByRole("button", { name: "줄 추가" }));
    const second = await within(form).findByRole("rowgroup", { name: "2번 줄" });
    await ui.click(within(second).getByRole("combobox", { name: "품목" }));
    await ui.click(screen.getByRole("option", { name: /1번 · C-100/ }));
    await pick(ui, second, "보낼 위치", /^A-01/);
    const more = within(second).getByLabelText(/^수량/);
    await ui.clear(more);
    await ui.type(more, "3");
    await waitFor(() => expect(more).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5"));
    expect(quantity).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5");
    expect(quantity).toBeInvalid();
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
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(await within(form).findByText(/공급사 버티브에 돌려보냅니다/)).toBeInTheDocument();
    await pick(ui, line, "품목", /1번 · C-100/);
    // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
    await new Promise((r) => setTimeout(r, 400));
    await pick(ui, form, /발주 문서/, /PO-1 · 버티브/);
    expect(within(line).getByRole("combobox", { name: "품목" })).toHaveDisplayValue(/C-100/);
  });

  it("주소의 발주 없이 입고한 처리로 입고 위치·검수 대기를 채워 돌려보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/supplier-return?unplanned=${UNPLANNED.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: /발주 없이 입고한 처리/ })).toHaveValue(
        "ST-20261201-000002 · 버티브",
      ),
    );
    await pick(ui, line, "품목", /C-100/);
    expect(within(line).getByRole("combobox", { name: "보낼 위치" })).toHaveValue("A-01 1층 선반");
    // 저절로 채운 것을 칸 아래에 알린다.
    expect(within(line).getByText("입고한 위치로 채웠습니다")).toBeInTheDocument();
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

  it("출처를 바꿔 넣은 줄이 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/supplier-return?purchase=${DOC.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    expect(await within(form).findByText(/공급사 버티브에 돌려보냅니다/)).toBeInTheDocument();
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "품목", /1번 · C-100/);

    await ui.click(within(form).getByRole("radio", { name: "발주 없이 입고한 것" }));
    const dialog = screen.getByRole("dialog", { name: "출처 바꾸기" });
    expect(
      within(dialog).getByText("PO-1에서 발주 없이 입고한 것(으)로 바꾸면 넣은 줄 1개를 비웁니다"),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(form).getByRole("radio", { name: "발주 문서로 받은 것" })).toBeChecked();
    expect(within(line).getByRole("combobox", { name: "품목" })).toHaveDisplayValue(/C-100/);

    await ui.click(within(form).getByRole("radio", { name: "발주 없이 입고한 것" }));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "출처 바꾸기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(form).getByRole("radio", { name: "발주 없이 입고한 것" })).toBeChecked();
  });

  it("보낼 위치를 바꿔 고른 장비가 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const B01 = { ...A01, id: "0195f0b2-0000-7000-8000-0000000000c2", locationCode: "B-01" };
    server.use(
      http.get("*/api/v1/project/trade-document/:id", () =>
        ok({ ...DOC, lines: [{ ...DOC.lines[1]!, route: "WAREHOUSE" }] }),
      ),
      http.get("*/api/v1/warehouse/location", () => page([A01, B01])),
      http.get("*/api/v1/equipment", () => page([SPARE])),
    );
    open(`/stock/supplier-return?purchase=${DOC.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "공급사 반품" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "품목", /2번 · 01230850/);
    await pick(ui, line, "보낼 위치", /^A-01/);
    await pick(ui, line, "보낼 장비", /SN-002/);
    expect(within(line).getByText("1대")).toBeInTheDocument();

    await pick(ui, line, "보낼 위치", /^B-01/);
    const dialog = screen.getByRole("dialog", { name: "위치 바꾸기" });
    expect(
      within(dialog).getByText(
        "1번 줄: A-01 1층 선반에서 B-01 1층 선반(으)로 바꾸면 고른 장비 1대를 비웁니다",
      ),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "위치 바꾸기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(line).getByRole("combobox", { name: "보낼 위치" })).toHaveValue("B-01 1층 선반");
    expect(within(line).getByText("0대")).toBeInTheDocument();
  });
});
