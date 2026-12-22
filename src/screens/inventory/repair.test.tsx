import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import {
  approverHandler,
  APPROVERS,
  layoutHandlers,
  periodClosingHandler,
} from "../../test-handlers";
import { today } from "../common/work";

// S-66 수리 보내기·받기, S-68 폐기 요청, S-49 승인 대기 묶음.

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
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  isActive: true,
};
const RMA = {
  id: "0195f0b2-0000-7000-8000-0000000000c9",
  locationCode: "RMA-1",
  locationName: "버티브 RMA",
  locationType: "REPAIR",
  isActive: true,
};
const EQUIPMENT = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  serialStatus: "CONFIRMED",
  product: { id: UPS.id, itemCode: UPS.itemCode, productName: UPS.productName },
  status: "DEFECTIVE",
  currentLocation: A01,
  ownerType: "OWN",
  lastEventDate: "2026-12-01",
  version: 0,
  events: [],
};
const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const REPAIR_OUT = {
  id: TX,
  transactionNo: "ST-20261201-000001",
  transactionType: "REPAIR_OUT",
  businessDate: "2026-12-01",
  status: "POSTED",
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000001a1",
      lineNo: 1,
      product: EQUIPMENT.product,
      itemCodeSnapshot: UPS.itemCode,
      productNameSnapshot: UPS.productName,
      location: A01,
      stockCondition: "DEFECTIVE",
      ownerType: "OWN",
      quantityDelta: -1,
      equipment: { id: EQUIPMENT.id, serialNo: "SN-001" },
      pairId: "p1",
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000001a2",
      lineNo: 2,
      product: EQUIPMENT.product,
      itemCodeSnapshot: UPS.itemCode,
      productNameSnapshot: UPS.productName,
      location: RMA,
      stockCondition: "IN_REPAIR",
      ownerType: "OWN",
      quantityDelta: 1,
      equipment: { id: EQUIPMENT.id, serialNo: "SN-001" },
      pairId: "p1",
    },
  ],
};
const DRAFT = {
  ...REPAIR_OUT,
  transactionType: "DISPOSAL",
  status: "DRAFT",
  reason: "부서짐",
  lines: [{ ...REPAIR_OUT.lines[0], pairId: undefined }],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let transaction: Record<string, unknown> = REPAIR_OUT;
let posts: { path: string; body: unknown; key: string | null }[] = [];
let inRepair: unknown[] = [EQUIPMENT];
let repairStock: unknown[] = [];
let urls: URL[] = [];

const record = (path: string, response: unknown) =>
  http.post(`*${path}`, async ({ request }) => {
    posts.push({
      path,
      body: await request.json(),
      key: request.headers.get("Idempotency-Key"),
    });
    return ok(response, 201);
  });

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product", () => page([UPS, CABLE])),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    const types = new URL(request.url).searchParams.getAll("locationType");
    return page(types.includes("REPAIR") ? [RMA] : [A01]);
  }),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page(inRepair);
  }),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    urls.push(new URL(request.url));
    return page(repairStock);
  }),
  http.get("*/api/v1/equipment/:id", () => ok(EQUIPMENT)),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(transaction)),
  record("/api/v1/inventory/repair-out", { id: TX }),
  record("/api/v1/inventory/repair-in", { id: TX }),
  record("/api/v1/inventory/disposal", {
    transaction: { id: TX },
    reviewRequestId: "0195f0b2-0000-7000-8000-0000000009a1",
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  transaction = REPAIR_OUT;
  posts = [];
  inRepair = [EQUIPMENT];
  repairStock = [];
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

async function pick(
  ui: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  label: string,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-66 수리 보내기·받기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/repair-out");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("장비 상세에서 연 불량 장비를 수리처로 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/repair-out?equipment=${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 보내기" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(within(line).getByRole("combobox", { name: "제품" })).toHaveValue("01230850 UPS 3kVA");
    expect(within(line).getByText("SN-001")).toBeInTheDocument();

    await ui.click(within(form).getByRole("button", { name: "수리 보내기" }));
    expect(await screen.findByText("수리처를 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await pick(ui, form, "수리처", /RMA-1/);
    await ui.click(within(form).getByRole("button", { name: "수리 보내기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("수리 보내기를 처리했습니다")).toBeInTheDocument();
    // 다음 할 일의 "수리 받기"가 주 동작이라 머리의 같은 버튼은 감춘다(같은 일을 하는 버튼이 두 번 보이지 않게).
    const done = screen.getByRole("status");
    expect(within(done).getByRole("link", { name: "수리 받기" })).toHaveAttribute(
      "href",
      `/stock/repair-in?source=${TX}`,
    );
    // 머리 버튼은 붙는 즉시 남은 수량(수리처의 수리 중 장비)을 읽는다. 감췄다면 그 조회가 아예 없어야 하므로
    // 응답 시간과 상관없이 조회가 없음을 본다.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      urls.some(
        (u) =>
          u.pathname.endsWith("/equipment") &&
          u.searchParams.getAll("status").includes("IN_REPAIR") &&
          u.searchParams.get("locationId") === RMA.id,
      ),
    ).toBe(false);
    expect(screen.getAllByRole("link", { name: "수리 받기" })).toHaveLength(1);
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      repairLocationId: RMA.id,
      lines: [
        {
          productId: UPS.id,
          fromLocationId: A01.id,
          stockCondition: "DEFECTIVE",
          quantity: 1,
          equipmentIds: [EQUIPMENT.id],
        },
      ],
    });
  });

  it("수리 보낸 처리에서 받기를 열어 다른 시리얼로 받고 원래 처리를 출처로 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/transactions/${TX}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "수리 받기" }));
    const form = await screen.findByRole("form", { name: "수리 받기" });
    expect(screen.getByText(/에서 받습니다/)).toBeInTheDocument();
    expect(within(form).getByRole("combobox", { name: "수리처" })).toHaveValue("RMA-1 버티브 RMA");

    await pick(ui, form, "받을 위치", /^A-01/);
    await ui.type(within(form).getByLabelText("SN-001 새 시리얼"), "SN-NEW");
    await ui.click(within(form).getByRole("button", { name: "수리 받기" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      repairLocationId: RMA.id,
      toLocationId: A01.id,
      sourceTransactionId: TX,
      lines: [
        {
          productId: UPS.id,
          quantity: 1,
          equipment: [{ equipmentId: EQUIPMENT.id, newSerialNo: "SN-NEW" }],
        },
      ],
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("수리 받기를 처리했습니다")).toBeInTheDocument();
  });

  it("수리처 재고에서 수량 제품을 받는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/repair-in");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 받기" });
    await pick(ui, form, "수리처", /RMA-1/);
    await pick(ui, form, "받을 위치", /^A-01/);
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    // 출처 없이 열면 남은 수를 모른다.
    expect(
      within(within(form).getByRole("table", { name: "받을 품목" }))
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "받을 수량"]);
    await pick(ui, line, "제품", /케이블/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.click(within(form).getByRole("button", { name: "수리 받기" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      repairLocationId: RMA.id,
      toLocationId: A01.id,
      lines: [{ productId: CABLE.id, quantity: 3 }],
    });
  });

  it("수리처를 고르면 나가 있는 장비·수량 재고를 표로 보이고, 체크한 것으로 받을 줄을 채운다 (OP5)", async () => {
    me = withPermissions("STOCK_OPERATE");
    inRepair = [{ ...EQUIPMENT, status: "IN_REPAIR", currentLocation: RMA }];
    repairStock = [
      {
        product: { id: UPS.id, itemCode: UPS.itemCode, productName: UPS.productName },
        quantity: 1,
      },
      {
        product: { id: CABLE.id, itemCode: CABLE.itemCode, productName: CABLE.productName },
        quantity: 4,
      },
    ];
    open("/stock/repair-in");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 받기" });
    await pick(ui, form, "수리처", /RMA-1/);
    const table = await within(form).findByRole("table", { name: /수리처에 나가 있는 것/ });
    // 장비가 있는 제품은 재고 줄로 다시 보이지 않는다.
    expect(within(table).getAllByRole("checkbox")).toHaveLength(2);
    await ui.click(within(table).getByRole("checkbox", { name: "SN-001 받기" }));
    await ui.click(within(table).getByRole("checkbox", { name: "C-100 케이블 받기" }));
    await pick(ui, form, "받을 위치", /^A-01/);
    await ui.click(within(form).getByRole("button", { name: "수리 받기" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      repairLocationId: RMA.id,
      lines: [
        { productId: UPS.id, quantity: 1, equipment: [{ equipmentId: EQUIPMENT.id }] },
        { productId: CABLE.id, quantity: 4 },
      ],
    });
  });
});

describe("S-66 수리 받기: 수리처에 나가 있는 것이 많을 때", () => {
  it("다 보이지 못하면 몇 대 중 몇 대인지와 넣는 방법을 알린다 (OP5)", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.get("*/api/v1/equipment", () =>
        ok({
          items: [{ ...EQUIPMENT, status: "IN_REPAIR", currentLocation: RMA }],
          page: 1,
          size: 200,
          totalCount: 230,
        }),
      ),
    );
    open("/stock/repair-in");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 받기" });
    await pick(ui, form, "수리처", /RMA-1/);
    expect(await within(form).findByText(/장비 230대 중 200대만 보입니다/)).toBeInTheDocument();
  });
});

describe("S-66 수리 보내기: 보낼 위치와 지우기 전 묻기", () => {
  it("보낼 위치는 그 상태의 재고 수를 보이고, 상태를 바꿔 고른 장비가 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    repairStock = [
      {
        product: { id: UPS.id },
        location: A01,
        warehouse: { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" },
        stockCondition: "DEFECTIVE",
        ownerType: "OWN",
        quantity: 4,
      },
    ];
    open(`/stock/repair-out?equipment=${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 보내기" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(await within(line).findByText("이 위치 불량 4")).toBeInTheDocument();
    const stock = urls.filter((u) => u.pathname === "/api/v1/inventory/stock").at(-1)!;
    expect(stock.searchParams.get("productId")).toBe(UPS.id);
    expect(stock.searchParams.getAll("stockCondition")).toEqual(["DEFECTIVE"]);
    expect(within(line).getByText("1대")).toBeInTheDocument();

    await pick(ui, line, "상태", /^정상$/);
    const dialog = await screen.findByRole("dialog", { name: "상태 바꾸기" });
    expect(within(dialog).getByText("불량 → 정상")).toBeInTheDocument();
    expect(within(dialog).getByText("고른 장비 1대를 비웁니다")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    await waitFor(() => expect(within(line).queryByText("SN-001")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(line).getByRole("combobox", { name: "상태" })).toHaveTextContent("정상");
  });
});

describe("S-66 수리 받기 채우기(수리처에 남은 것만)", () => {
  it("이미 받았거나 취소된 장비는 채우지 않고, 남은 것이 없으면 S-49에 수리 받기가 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    inRepair = [];
    open(`/stock/repair-in?source=${TX}`);
    expect(await screen.findByText(/수리처에 남은 것이 없습니다/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "수리 받기" })).not.toBeInTheDocument();
    const search = urls.find((u) => u.pathname === "/api/v1/equipment")!;
    expect(search.searchParams.getAll("status")).toEqual(["IN_REPAIR"]);
    expect(search.searchParams.get("locationId")).toBe(RMA.id);
  });

  it("S-49는 수리처에 남은 것이 있을 때만 수리 받기를 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    inRepair = [];
    open(`/stock/transactions/${TX}`);
    expect(await screen.findByText("수리 출고")).toBeInTheDocument();
    await waitFor(() => expect(urls.some((u) => u.pathname === "/api/v1/equipment")).toBe(true));
    expect(screen.queryByRole("link", { name: "수리 받기" })).not.toBeInTheDocument();
  });

  it("수량 제품은 보낸 수량과 수리처의 수리 중 재고 중 작은 쪽으로 채운다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const cableLine = {
      ...REPAIR_OUT.lines[1],
      product: { id: CABLE.id },
      itemCodeSnapshot: CABLE.itemCode,
      productNameSnapshot: CABLE.productName,
      equipment: undefined,
    };
    transaction = {
      ...REPAIR_OUT,
      lines: [
        { ...cableLine, id: "l1", location: A01, stockCondition: "DEFECTIVE", quantityDelta: -5 },
        { ...cableLine, id: "l2", quantityDelta: 5 },
      ],
    };
    repairStock = [
      { product: { id: CABLE.id }, location: RMA, stockCondition: "IN_REPAIR", quantity: 2 },
    ];
    open(`/stock/repair-in?source=${TX}`);
    const form = await screen.findByRole("form", { name: "수리 받기" });
    expect(within(form).getByRole("textbox", { name: "수량" })).toHaveValue("2");
    const search = urls.find((u) => u.pathname === "/api/v1/inventory/stock")!;
    expect(search.searchParams.getAll("stockCondition")).toEqual(["IN_REPAIR"]);
    expect(search.searchParams.get("locationId")).toBe(RMA.id);
    expect(search.searchParams.get("ownerType")).toBe("OWN");

    // 줄마다 남은 수를 받을 수량 옆에 보이고, 넘기면 바로 보인다(같은 수리처에 따로 보낸 것과 구분하지 못해 막지는 않는다).
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(
      within(within(form).getByRole("table", { name: "받을 품목" }))
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "남은 수", "받을 수량"]);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    const ui = userEvent.setup();
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    expect(quantity).toHaveAccessibleDescription("3 / 남은 수 2");
    await ui.click(within(form).getByRole("button", { name: "남은 수 모두 채우기" }));
    expect(quantity).toHaveValue("2");
    expect(quantity).not.toHaveAccessibleDescription("3 / 남은 수 2");
  });

  it("수리처를 바꿔 고른 장비와 새 시리얼이 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const other = { ...RMA, id: "0195f0b2-0000-7000-8000-0000000000ca", locationCode: "RMA-2" };
    server.use(
      http.get("*/api/v1/warehouse/location", ({ request }) => {
        const types = new URL(request.url).searchParams.getAll("locationType");
        return page(types.includes("REPAIR") ? [RMA, other] : [A01]);
      }),
    );
    open(`/stock/repair-in?source=${TX}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 받기" });
    await ui.type(within(form).getByLabelText("SN-001 새 시리얼"), "SN-NEW");
    await pick(ui, form, "수리처", /RMA-2/);
    const dialog = await screen.findByRole("dialog", { name: "수리처 바꾸기" });
    expect(within(dialog).getByText("RMA-1 → RMA-2")).toBeInTheDocument();
    expect(
      within(dialog).getByText("고른 장비 1대와 넣은 새 시리얼 1개를 비웁니다"),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(form).getByLabelText("SN-001 새 시리얼")).toHaveValue("SN-NEW");

    await pick(ui, form, "수리처", /RMA-2/);
    await ui.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "수리처 바꾸기" }),
    );
    await waitFor(() =>
      expect(within(form).queryByLabelText("SN-001 새 시리얼")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(form).getByRole("combobox", { name: "수리처" })).toHaveValue("RMA-2 버티브 RMA");
  });
});

describe("S-49 승인한 사람", () => {
  it("승인으로 확정된 묶음은 승인한 사람을 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    transaction = {
      ...DRAFT,
      status: "POSTED",
      approvedBy: { id: APPROVERS[1]!.id, name: "박승인" },
      approvedAt: "2026-12-01T05:00:00Z",
    };
    open(`/stock/transactions/${TX}`);
    const info = await screen.findByLabelText("처리 정보");
    expect(within(info).getByText("승인한 사람")).toBeInTheDocument();
    expect(within(info).getByText(/^박승인 \(/)).toBeInTheDocument();
  });
});

describe("S-68 폐기 요청", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/disposal");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("사유·승인자를 넣어 요청하고 승인 대기 묶음으로 간다(취소 버튼 없음)", async () => {
    me = withPermissions("STOCK_OPERATE");
    transaction = DRAFT;
    const router = open("/stock/disposal");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "폐기 요청" });
    await ui.click(within(form).getByRole("button", { name: "폐기 요청" }));
    expect(await screen.findByText("사유를 넣어 주세요")).toBeInTheDocument();
    expect(screen.getByText("승인자를 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /케이블/);
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByRole("textbox", { name: "불량 수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.type(within(form).getByRole("textbox", { name: "사유" }), "부서짐");
    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "폐기 요청" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 주소의 상태는 옮긴 화면이 읽자마자 지우므로(useJustDone) 넘겨받은 알림을 화면에서 본다.
    expect(await screen.findByText("폐기를 요청했습니다")).toBeInTheDocument();
    expect(posts[0]!.body).toEqual({
      reason: "부서짐",
      reviewerId: APPROVERS[1]!.id,
      lines: [{ productId: CABLE.id, locationId: A01.id, quantity: 2 }],
    });
    expect(await screen.findByText(/승인 대기 중입니다/)).toBeInTheDocument();
    // 승인되면 반영된다는 안내는 승인 대기 알림 한 번만 한다.
    expect(within(screen.getByRole("status")).getByText("폐기를 요청했습니다")).toBeInTheDocument();
    expect(screen.getAllByText(/승인하면|승인되면/)).toHaveLength(1);
    expect(screen.getAllByText("승인 대기").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument();
  });

  it("위치는 자사 소유 불량 재고가 있는 곳을 수와 함께 앞에 두고, 불량 수량이 더 많으면 바로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    repairStock = [
      {
        product: { id: CABLE.id },
        location: A01,
        warehouse: { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" },
        stockCondition: "DEFECTIVE",
        ownerType: "OWN",
        quantity: 3,
      },
    ];
    open("/stock/disposal");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "폐기 요청" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /케이블/);
    await ui.click(within(line).getByRole("combobox", { name: "위치" }));
    expect(await screen.findByRole("option", { name: /^A-01 .*불량 3$/ })).toBeInTheDocument();
    const stock = urls.filter((u) => u.pathname === "/api/v1/inventory/stock").at(-1)!;
    expect(stock.searchParams.getAll("stockCondition")).toEqual(["DEFECTIVE"]);
    expect(stock.searchParams.get("ownerType")).toBe("OWN");
    expect(stock.searchParams.get("internalOnly")).toBe("true");
    await ui.click(screen.getByRole("option", { name: /^A-01/ }));

    const quantity = within(line).getByRole("textbox", { name: "불량 수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "4");
    expect(quantity).toHaveAccessibleDescription("4 / 이 위치 불량 재고 3");
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    expect(quantity).not.toHaveAccessibleDescription("4 / 이 위치 불량 재고 3");

    // 같은 제품·위치를 두 줄에 넣으면 합계로 견준다.
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(form).getByRole("button", { name: "줄 추가" }));
    const second = within(form).getByRole("rowgroup", { name: "2번 줄" });
    await pick(ui, second, "제품", /케이블/);
    await pick(ui, second, "위치", /^A-01/);
    const more = within(second).getByRole("textbox", { name: "불량 수량" });
    await ui.clear(more);
    await ui.type(more, "2");
    await waitFor(() => expect(more).toHaveAccessibleDescription("합계 4 / 이 위치 불량 재고 3"));
    expect(quantity).toHaveAccessibleDescription("합계 4 / 이 위치 불량 재고 3");
  });

  it("장비 상세에서 연 폐기의 위치를 바꿔 고른 장비가 지워지면 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const B01 = { ...A01, id: "0195f0b2-0000-7000-8000-0000000000c2", locationCode: "B-01" };
    server.use(http.get("*/api/v1/warehouse/location", () => page([A01, B01])));
    open(`/stock/disposal?equipment=${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "폐기 요청" });
    const line = within(form).getByRole("rowgroup", { name: "1번 줄" });
    expect(within(line).getByText("SN-001")).toBeInTheDocument();
    await pick(ui, line, "위치", /^B-01/);
    const dialog = await screen.findByRole("dialog", { name: "위치 바꾸기" });
    expect(within(dialog).getByText("A-01 → B-01")).toBeInTheDocument();
    expect(within(dialog).getByText("고른 장비 1대를 비웁니다")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "위치 바꾸기" }));
    await waitFor(() => expect(within(line).queryByText("SN-001")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(line).getByRole("combobox", { name: "위치" })).toHaveValue("B-01 1층 선반");
  });
});
