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
  emptyWarrantyHandler,
} from "../../test-handlers";
import { daysBefore, today } from "../common/work";

// S-66 수리 보내기·받기, S-68 폐기 요청, S-46 현장 수리 기록과 상태별 처리 버튼, S-49 승인 대기 묶음.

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
let equipment: Record<string, unknown> = EQUIPMENT;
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
  emptyWarrantyHandler,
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
  http.get("*/api/v1/equipment/:id", () => ok(equipment)),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(transaction)),
  record("/api/v1/inventory/repair-out", { id: TX }),
  record("/api/v1/inventory/repair-in", { id: TX }),
  record("/api/v1/inventory/disposal", {
    transaction: { id: TX },
    reviewRequestId: "0195f0b2-0000-7000-8000-0000000009a1",
  }),
  record(`/api/v1/equipment/${EQUIPMENT.id}/field-repair`, {
    id: "0195f0b2-0000-7000-8000-0000000002a9",
    eventType: "FIELD_REPAIR",
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  equipment = EQUIPMENT;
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
    const line = within(form).getByRole("group", { name: "1번 줄" });
    expect(within(line).getByRole("combobox", { name: "제품" })).toHaveValue("01230850 UPS 3kVA");
    expect(within(line).getByText("SN-001")).toBeInTheDocument();

    await ui.click(within(form).getByRole("button", { name: "수리 보내기" }));
    expect(await screen.findByText("수리처를 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await pick(ui, form, "수리처", /RMA-1/);
    await ui.click(within(form).getByRole("button", { name: "수리 보내기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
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
  });

  it("수리처 재고에서 수량 제품을 받는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/repair-in");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "수리 받기" });
    await pick(ui, form, "수리처", /RMA-1/);
    await pick(ui, form, "받을 위치", /^A-01/);
    const line = within(form).getByRole("group", { name: "1번 줄" });
    await pick(ui, line, "제품", /케이블/);
    const quantity = within(line).getByLabelText("수량");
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
    expect(within(form).getByLabelText("수량")).toHaveValue(2);
    const search = urls.find((u) => u.pathname === "/api/v1/inventory/stock")!;
    expect(search.searchParams.getAll("stockCondition")).toEqual(["IN_REPAIR"]);
    expect(search.searchParams.get("locationId")).toBe(RMA.id);
    expect(search.searchParams.get("ownerType")).toBe("OWN");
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

    const line = within(form).getByRole("group", { name: "1번 줄" });
    await pick(ui, line, "제품", /케이블/);
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByLabelText("불량 수량");
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.type(within(form).getByRole("textbox", { name: "사유" }), "부서짐");
    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "폐기 요청" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    expect(posts[0]!.body).toEqual({
      reason: "부서짐",
      reviewerId: APPROVERS[1]!.id,
      lines: [{ productId: CABLE.id, locationId: A01.id, quantity: 2 }],
    });
    expect(await screen.findByText(/승인 대기 중입니다/)).toBeInTheDocument();
    expect(screen.getAllByText("승인 대기").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument();
  });
});

describe("S-46 상태별 처리와 현장 수리", () => {
  it("불량 장비는 수리 보내기·폐기 요청으로, 수리 중 장비는 수리 받기로 이어진다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/equipment/${EQUIPMENT.id}`);
    expect(await screen.findByRole("link", { name: "수리 보내기" })).toHaveAttribute(
      "href",
      `/stock/repair-out?equipment=${EQUIPMENT.id}`,
    );
    expect(screen.getByRole("link", { name: "폐기 요청" })).toHaveAttribute(
      "href",
      `/stock/disposal?equipment=${EQUIPMENT.id}`,
    );
    expect(screen.queryByRole("button", { name: "현장 수리 기록" })).not.toBeInTheDocument();
  });

  it("교체된 장비와 새 장비를 서로 잇는다", async () => {
    equipment = {
      ...EQUIPMENT,
      status: "REPLACED",
      currentLocation: undefined,
      replacedByEquipmentId: "0195f0b2-0000-7000-8000-00000000e002",
    };
    open(`/equipment/${EQUIPMENT.id}`);
    expect(await screen.findByRole("link", { name: "새 장비 보기" })).toHaveAttribute(
      "href",
      "/equipment/0195f0b2-0000-7000-8000-00000000e002",
    );
  });

  it("권한이 없으면 처리 버튼이 없다", async () => {
    open(`/equipment/${EQUIPMENT.id}`);
    expect(await screen.findByText("마지막 처리일")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "수리 보내기" })).not.toBeInTheDocument();
  });

  it("납품된 장비에 현장 수리를 기록한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    expect(await within(dialog).findByText("고친 내용을 넣어 주세요")).toBeInTheDocument();

    await ui.type(within(dialog).getByRole("textbox", { name: "고친 내용" }), "팬 교체");
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ businessDate: today(), note: "팬 교체" });
    expect(posts[0]!.key).toBeNull();
    expect(screen.queryByRole("link", { name: "수리 보내기" })).not.toBeInTheDocument();
  });

  it("현장 수리의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 장비를 다시 읽는다. 연 동안에는 읽지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    let reads = 0;
    server.use(
      http.get("*/api/v1/equipment/:id", () => {
        reads++;
        return ok(equipment);
      }),
      http.post("*/api/v1/equipment/:id/field-repair", () => {
        equipment = { ...equipment, note: "팬 교체 기록됨" };
        return HttpResponse.error();
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    await ui.type(within(dialog).getByRole("textbox", { name: "고친 내용" }), "팬 교체");
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(reads).toBe(1);

    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await screen.findByText("팬 교체 기록됨")).toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it("현장 수리의 고친 날만 바꿔도 Esc로 닫지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    const date = within(dialog).getByLabelText("고친 날");
    const yesterday = daysBefore(today(), 1);
    await ui.clear(date);
    await ui.type(date, yesterday);
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "현장 수리 기록" })).toBeInTheDocument();
    expect(date).toHaveValue(yesterday);
  });
});
