import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { daysBefore, today } from "../common/work";
import { EXPORTED_NAME, exportHandler, mockDownload } from "../../test-export";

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
const WH = { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" };
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: WH,
  isActive: true,
};
const B01 = { ...A01, id: "0195f0b2-0000-7000-8000-0000000000c2", locationCode: "B-01" };
const REP = {
  id: "0195f0b2-0000-7000-8000-0000000000c3",
  locationCode: "R-01",
  locationName: "한빛 수리",
  locationType: "REPAIR",
  partner: { id: "0195f0b2-0000-7000-8000-0000000000d9", partnerName: "한빛" },
  isActive: true,
};
const E1 = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  status: "IN_STOCK",
  ownerType: "OWN",
};
const E2 = {
  id: "0195f0b2-0000-7000-8000-00000000e002",
  serialNo: "SN-002",
  status: "IN_STOCK",
  ownerType: "OWN",
};
const TX = "0195f0b2-0000-7000-8000-0000000000aa";

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = serverMessage(code), data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

const BALANCE = {
  product: { id: UPS.id, itemCode: UPS.itemCode, productName: UPS.productName },
  location: {
    id: A01.id,
    locationCode: "A-01",
    locationName: "1층 선반",
    locationType: "INTERNAL",
  },
  warehouse: { id: WH.id, warehouseCode: "HQ", warehouseName: "본사 창고" },
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantity: 5,
};
const BY_PRODUCT = {
  product: BALANCE.product,
  quantity: 7,
  conditionQuantities: { AVAILABLE: 5, DEFECTIVE: 2 },
  allocatedQuantity: 0,
  allocatableQuantity: 5,
};

let me: Record<string, unknown> = ME;
let cutover: Record<string, unknown> = { locked: false, version: 0 };
let urls: URL[] = [];
let posts: { body: unknown; key: string | null }[] = [];

const TX_DETAIL = {
  id: TX,
  transactionNo: "ST-20261201-000001",
  transactionType: "TRANSFER",
  businessDate: "2026-12-01",
  status: "POSTED",
  createdBy: { id: ME.id, name: "박창고" },
  createdAt: "2026-12-01T01:00:00Z",
  reversedBy: [],
  lines: [
    {
      id: "0195f0b2-0000-7000-8000-0000000001a1",
      lineNo: 1,
      itemCodeSnapshot: UPS.itemCode,
      productNameSnapshot: UPS.productName,
      location: BALANCE.location,
      stockCondition: "AVAILABLE",
      ownerType: "OWN",
      quantityDelta: -1,
      equipment: { id: E1.id, serialNo: "SN-001" },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000001a2",
      lineNo: 2,
      itemCodeSnapshot: UPS.itemCode,
      productNameSnapshot: UPS.productName,
      location: { ...BALANCE.location, locationCode: "B-01" },
      stockCondition: "AVAILABLE",
      ownerType: "OWN",
      quantityDelta: 1,
      equipment: { id: E1.id, serialNo: "SN-001" },
    },
  ],
};

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", () => ok({ items: [], page: 1, size: 20, totalCount: 0 })),
  http.get("*/api/v1/warehouse", () => page([WH])),
  http.get("*/api/v1/product", () => page([UPS, CABLE])),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    const types = new URL(request.url).searchParams.getAll("locationType");
    return page(
      [A01, B01, REP].filter((l) => types.length === 0 || types.includes(l.locationType)),
    );
  }),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([E1, E2]);
  }),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(url.searchParams.get("groupBy") === "PRODUCT" ? [BY_PRODUCT] : [BALANCE]);
  }),
  http.get("*/api/v1/inventory/cutover", () => ok(cutover)),
  http.get("*/api/v1/inventory/stock-transaction", ({ request }) => {
    urls.push(new URL(request.url));
    return page([
      {
        id: TX,
        transactionNo: "ST-20261201-000001",
        transactionType: "TRANSFER",
        businessDate: "2026-12-01",
        status: "POSTED",
        createdBy: { id: ME.id, name: "박창고" },
        createdAt: "2026-12-01T01:00:00Z",
        reversedBy: [],
      },
    ]);
  }),
  http.get("*/api/v1/inventory/stock-transaction/line", ({ request }) => {
    urls.push(new URL(request.url));
    return page([
      {
        transaction: {
          id: TX,
          transactionNo: "ST-20261201-000001",
          transactionType: "TRANSFER",
          businessDate: "2026-12-01",
          status: "POSTED",
        },
        line: {
          id: "0195f0b2-0000-7000-8000-0000000001a1",
          lineNo: 1,
          itemCodeSnapshot: UPS.itemCode,
          productNameSnapshot: UPS.productName,
          location: BALANCE.location,
          stockCondition: "AVAILABLE",
          ownerType: "OWN",
          quantityDelta: -1,
          equipment: { id: E1.id, serialNo: "SN-001" },
        },
      },
    ]);
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(TX_DETAIL)),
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
  cutover = { locked: false, version: 0 };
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

const lastUrl = (path: string) => urls.filter((u) => u.pathname === path).at(-1)!;

async function pick(
  ui: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  label: string,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-40 재고 목록", () => {
  it("권한이 없어도 재고를 보지만 메뉴에 처리 화면은 없다", async () => {
    open("/stock");
    const table = await screen.findByRole("table", { name: "재고 목록" });
    // 길어질 수 있는 이름은 줄이고 전체를 title로 보인다.
    expect(await within(table).findByText("UPS 3kVA")).toHaveAttribute("title", "UPS 3kVA");
    expect(within(table).getByRole("columnheader", { name: "정상" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "모든 처리…" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "설정" })).not.toBeInTheDocument();
  });

  it("STOCK_OPERATE가 있으면 모든 처리에서 위치 옮기기로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open("/stock");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "모든 처리…" }));
    const dialog = await screen.findByRole("dialog", { name: "모든 처리" });
    await ui.click(within(dialog).getByRole("link", { name: "위치 옮기기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/transfer"));
  });

  it("제품별(기본)은 상태별 수량과 배정 가능 수량을 보이고, 조건은 주소와 요청에 담는다", async () => {
    const router = open("/stock");
    await screen.findByRole("table", { name: "재고 목록" });
    const ui = userEvent.setup();
    expect(screen.getByRole("button", { name: "제품별" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(lastUrl("/api/v1/inventory/stock").searchParams.get("groupBy")).toBe("PRODUCT"),
    );
    const table = screen.getByRole("table", { name: "재고 목록" });
    expect(within(table).getByRole("columnheader", { name: "배정 가능" })).toBeInTheDocument();
    expect(await within(table).findByRole("cell", { name: "7" })).toBeInTheDocument();
    // CP2 배정 가능의 뜻은 머리에 초점을 두면 보인다(배정하기와 같은 값, 필터와 상관없음).
    await ui.hover(within(table).getByText("배정 가능"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /자사 창고의 정상 재고에서 보유 배정을 뺀 수량으로, 배정하기 화면과 같습니다/,
    );

    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "불량" }));
    await ui.keyboard("{Escape}");
    await ui.click(screen.getByRole("checkbox", { name: "0개도 보기" }));
    await waitFor(() =>
      expect(lastUrl("/api/v1/inventory/stock").searchParams.get("includeZero")).toBe("true"),
    );
    await ui.click(screen.getByRole("checkbox", { name: "자사 창고만" }));
    await waitFor(() =>
      expect(lastUrl("/api/v1/inventory/stock").searchParams.get("internalOnly")).toBe("true"),
    );
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("groupBy")).toBeNull();
    expect(params.getAll("stockCondition")).toEqual(["DEFECTIVE"]);
  });

  it("수량은 쉼표를 넣고, Item Code를 누르면 제품으로 간다", async () => {
    server.use(
      http.get("*/api/v1/inventory/stock", () => page([{ ...BY_PRODUCT, quantity: 12345 }])),
      http.get("*/api/v1/product/:id", () => ok({ ...UPS, version: 1 })),
    );
    const router = open("/stock");
    expect(await screen.findByRole("cell", { name: "12,345" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("link", { name: UPS.itemCode }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/products/${UPS.id}`));
  });

  it("위치별로 정렬해 보다가 조건을 지워도 보기와 정렬은 남는다", async () => {
    const router = open("/stock?groupBy=LOCATION&sort=locationName,desc&keyword=UPS");
    await userEvent.setup().click(await screen.findByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(router.state.location.search).not.toContain("keyword"));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("groupBy")).toBe("LOCATION");
    expect(params.get("sort")).toBe("locationName,desc");
    expect(screen.getByRole("columnheader", { name: "위치 이름" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  });

  it("TB11 지금 보기·조건·정렬 그대로 내보낸다", async () => {
    const exported: URL[] = [];
    server.use(exportHandler("/api/v1/inventory/stock/export", exported));
    const download = mockDownload();
    open("/stock?groupBy=LOCATION&sort=locationName,desc&keyword=UPS");
    await screen.findByRole("table", { name: "재고 목록" });
    await userEvent.setup().click(screen.getByRole("button", { name: "내보내기(CSV)" }));
    await waitFor(() => expect(download.names).toEqual([EXPORTED_NAME]));
    const params = exported[0]!.searchParams;
    expect(params.get("groupBy")).toBe("LOCATION");
    expect(params.get("keyword")).toBe("UPS");
    expect(params.get("sort")).toBe("locationName,desc");
    expect(params.has("page")).toBe(false);
  });
});

describe("S-43 위치 옮기기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/transfer");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("수량 제품을 옮기고 중복 요청 키와 함께 보낸 뒤 처리 상세로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer");
    const router = open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "출발 위치", /^A-01/);
    await pick(ui, line, "도착 위치", /^B-01/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.click(screen.getByRole("button", { name: "옮기기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 처리 상세가 넘겨받은 알림을 그린다(주소의 상태는 옮긴 화면이 읽자마자 지운다).
    expect(await screen.findByText("재고를 옮겼습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      lines: [
        {
          productId: CABLE.id,
          fromLocationId: A01.id,
          toLocationId: B01.id,
          stockCondition: "AVAILABLE",
          quantity: 3,
        },
      ],
    });
  });

  it("시리얼 제품은 출발 위치의 장비를 고르고 수량은 고른 대수다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer");
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    expect(within(line).queryByRole("textbox", { name: "수량" })).not.toBeInTheDocument();
    await pick(ui, line, "출발 위치", /^A-01/);
    await pick(ui, line, "도착 위치", /^B-01/);
    await pick(ui, line, "옮길 장비", /SN-001/);
    await pick(ui, line, "옮길 장비", /SN-002/);
    const equipmentQuery = lastUrl("/api/v1/equipment").searchParams;
    expect(equipmentQuery.get("productId")).toBe(UPS.id);
    expect(equipmentQuery.get("locationId")).toBe(A01.id);
    expect(equipmentQuery.getAll("status")).toEqual(["IN_STOCK"]);
    expect(within(line).getByText("2대")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "옮기기" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [{ productId: UPS.id, quantity: 2, equipmentIds: [E1.id, E2.id] }],
    });
  });

  it("차입 재고는 소유를 골라 그 업체의 재고와 장비로 옮긴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer");
    const LENDER = { id: "0195f0b2-0000-7000-8000-0000000000d1", partnerName: "빌려준상사" };
    const E3 = {
      ...E1,
      id: "e3",
      serialNo: "SN-003",
      ownerType: "THIRD_PARTY",
      ownerPartner: LENDER,
    };
    server.use(
      http.get("*/api/v1/equipment", () => page([E1, E3])),
      http.get("*/api/v1/inventory/stock", ({ request }) => {
        const url = new URL(request.url);
        urls.push(url);
        const lent = { ...BALANCE, ownerType: "THIRD_PARTY", ownerPartner: LENDER, quantity: 1 };
        return page(url.searchParams.get("ownerType") === "THIRD_PARTY" ? [lent] : [BALANCE]);
      }),
    );
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    const owner = within(line).getByRole("combobox", { name: "소유" });
    expect(owner).toHaveTextContent("자사");
    await ui.click(owner);
    await ui.click(await screen.findByRole("option", { name: "타사(빌려준상사)" }));
    await pick(ui, line, "출발 위치", /^A-01/);
    expect(await within(line).findByText("이 위치 정상 1")).toBeInTheDocument();
    await pick(ui, line, "도착 위치", /^B-01/);
    await ui.click(within(line).getByRole("combobox", { name: "옮길 장비" }));
    expect(await screen.findByRole("option", { name: /SN-003/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /SN-001/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("option", { name: /SN-003/ }));
    await ui.click(screen.getByRole("button", { name: "옮기기" }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [
        {
          productId: UPS.id,
          ownerType: "THIRD_PARTY",
          ownerPartnerId: LENDER.id,
          quantity: 1,
          equipmentIds: ["e3"],
        },
      ],
    });
  });

  it("빈 칸·같은 위치는 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer");
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    expect(await within(line).findByText("제품을 골라 주세요")).toBeInTheDocument();
    await pick(ui, line, "출발 위치", /^A-01/);
    await pick(ui, line, "도착 위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    expect(await within(line).findByText("출발 위치와 다른 곳을 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("업무 오류를 줄 번호와 함께 보여 주고, 고쳐 보낼 때는 새 중복 요청 키를 쓴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer", () =>
      fail(400, "STOCK_INSUFFICIENT", serverMessage("STOCK_INSUFFICIENT"), {
        errors: [{ field: "lines[0].quantity", code: "MIN", message: "수량이 부족합니다" }],
      }),
    );
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "출발 위치", /^A-01/);
    await pick(ui, line, "도착 위치", /^B-01/);
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    expect(await screen.findByText("재고가 부족합니다")).toBeInTheDocument();
    expect(
      screen.getByText("1번 줄 (09990001 전원 케이블): 수량이 부족합니다"),
    ).toBeInTheDocument();

    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.key).not.toBe(posts[0]!.key);
  });

  it("재고 부족은 어느 재고가 얼마나 모자란지 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer", () =>
      fail(400, "STOCK_INSUFFICIENT", serverMessage("STOCK_INSUFFICIENT"), {
        details: {
          itemCode: "PC-01",
          productName: "전원 케이블",
          locationCode: "A-01",
          locationName: "선반",
          quantity: 2,
          requested: 3,
        },
      }),
    );
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "출발 위치", /^A-01/);
    await pick(ui, line, "도착 위치", /^B-01/);
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    expect(
      await screen.findByText("재고가 부족합니다 (PC-01 전원 케이블 · A-01: 지금 2, 필요 3)"),
    ).toBeInTheDocument();
  });

  it("같은 제품을 두 줄에서 같은 위치로 고르면 두 줄의 합계를 그 위치 재고와 견준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/transfer");
    const ui = userEvent.setup();
    const first = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, first, "제품", /전원 케이블/);
    await pick(ui, first, "출발 위치", /^A-01/);
    const one = within(first).getByRole("textbox", { name: "수량" });
    await ui.clear(one);
    await ui.type(one, "3");
    expect(one).toBeValid();

    await ui.click(screen.getByRole("button", { name: "줄 추가" }));
    const second = await screen.findByRole("rowgroup", { name: "2번 줄" });
    await pick(ui, second, "제품", /전원 케이블/);
    await pick(ui, second, "출발 위치", /^A-01/);
    const two = within(second).getByRole("textbox", { name: "수량" });
    await ui.clear(two);
    await ui.type(two, "3");
    // 줄마다는 3이라 재고(5) 안이지만 합은 6이다.
    await waitFor(() => expect(two).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5"));
    expect(one).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5");
    expect(one).toBeInvalid();

    await ui.clear(two);
    await ui.type(two, "2");
    await waitFor(() => expect(one).toBeValid());
    expect(two).toBeValid();
  });

  it("출발 위치는 그 제품·상태의 재고가 있는 곳을 수와 함께 앞에 두고, 넣은 수가 더 많으면 바로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("*/api/v1/inventory/transfer");
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    // 상태가 출발 위치보다 앞이다(위치마다 보이는 재고 수가 상태에 따라 다르다).
    const headers = within(screen.getByRole("table", { name: "옮길 품목" }))
      .getAllByRole("columnheader")
      .map((c) => c.textContent);
    expect(headers).toEqual(["제품", "소유", "상태", "출발 위치", "도착 위치", "수량"]);
    await ui.click(within(line).getByRole("combobox", { name: "출발 위치" }));
    expect(await screen.findByRole("option", { name: /^A-01 .*정상 5$/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^B-01 .*없음$/ })).toBeInTheDocument();
    const stock = lastUrl("/api/v1/inventory/stock").searchParams;
    expect(stock.get("productId")).toBe(CABLE.id);
    expect(stock.getAll("stockCondition")).toEqual(["AVAILABLE"]);
    expect(stock.get("internalOnly")).toBe("true");
    await ui.click(screen.getByRole("option", { name: /^A-01/ }));
    expect(within(line).getByText("이 위치 정상 5")).toBeInTheDocument();

    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    expect(quantity).toHaveAccessibleDescription("6 / 이 위치 정상 재고 5");
    expect(quantity).toHaveAttribute("aria-invalid", "true");
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    expect(quantity).not.toHaveAccessibleDescription("6 / 이 위치 정상 재고 5");

    // 막지는 않는다: 읽어 둔 재고가 그새 바뀌었을 수 있어 서버가 마지막에 본다.
    await ui.type(quantity, "0");
    await pick(ui, line, "도착 위치", /^B-01/);
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({ lines: [{ quantity: 50 }] });
  });

  it("제품·상태·출발 위치를 바꿔 고른 장비가 지워지면 어디서 어디로 바꾸는지와 함께 먼저 묻는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/transfer");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    // 고른 장비가 없으면 묻지 않고 바꾼다.
    await pick(ui, line, "출발 위치", /^B-01/);
    await pick(ui, line, "출발 위치", /^A-01/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await pick(ui, line, "옮길 장비", /SN-001/);

    await pick(ui, line, "출발 위치", /^B-01/);
    let dialog = await screen.findByRole("dialog", { name: "출발 위치 바꾸기" });
    expect(within(dialog).getByText("A-01 → B-01")).toBeInTheDocument();
    expect(within(dialog).getByText("고른 장비 1대를 비웁니다")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(line).getByRole("combobox", { name: "출발 위치" })).toHaveValue(
      "A-01 1층 선반 (본사 창고)",
    );
    expect(within(line).getByText("SN-001")).toBeInTheDocument();

    await pick(ui, line, "상태", /^불량$/);
    dialog = await screen.findByRole("dialog", { name: "상태 바꾸기" });
    expect(within(dialog).getByText("정상 → 불량")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    await waitFor(() => expect(within(line).queryByText("SN-001")).not.toBeInTheDocument());
    expect(within(line).getByText("0대")).toBeInTheDocument();
  });
});

describe("S-84 초기 재고 넣기", () => {
  // 이미 넣은 초기 재고(처리 이력의 OPENING 줄).
  let openingLines: unknown[] = [];
  beforeEach(() => {
    openingLines = [];
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/line", ({ request }) => {
        const url = new URL(request.url);
        urls.push(url);
        const productId = url.searchParams.get("productId");
        const locationId = url.searchParams.get("locationId");
        const found = (openingLines as ReturnType<typeof openingLine>[]).filter(
          ({ line }) =>
            (!productId || line.product.id === productId) &&
            (!locationId || line.location.id === locationId),
        );
        // 서버처럼 쪽을 나눠 답한다.
        const at = Number(url.searchParams.get("page") ?? 1);
        const size = Number(url.searchParams.get("size") ?? 50);
        return ok({
          items: found.slice((at - 1) * size, at * size),
          page: at,
          size,
          totalCount: found.length,
        });
      }),
    );
  });
  const openingLine = (
    transactionNo: string,
    product: typeof UPS,
    quantityDelta: number,
    reversedByTransactionId?: string,
  ) => ({
    transaction: {
      id: `0195f0b2-0000-7000-8000-00000000${transactionNo.slice(-4)}`,
      transactionNo,
      transactionType: "OPENING",
      businessDate: "2026-11-30",
      status: "POSTED",
    },
    line: {
      id: `0195f0b2-0000-7000-8000-0000000a${transactionNo.slice(-4)}`,
      lineNo: 1,
      product: { id: product.id, itemCode: product.itemCode, productName: product.productName },
      location: A01,
      stockCondition: "AVAILABLE",
      ownerType: "OWN",
      quantityDelta,
    },
    reversedByTransactionId,
  });

  it("MS1 최근 넣은 초기 재고를 보이고, 같은 제품·위치·상태를 또 넣으면 그 제품·위치만 찾아 경고한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    capture("*/api/v1/inventory/opening");
    openingLines = [
      openingLine("ST-20261130-000009", CABLE, 4),
      // 취소된 줄은 세지 않는다.
      openingLine("ST-20261130-000010", UPS, 1, "0195f0b2-0000-7000-8000-0000000000ff"),
    ];
    open("/admin/opening");
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "넣은 초기 재고" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(
      within(table).getByRole("row", { name: /ST-20261130-000009 .*전원 케이블 A-01 정상 자사 4/ }),
    ).toBeInTheDocument();
    // 취소된 줄도 보이되 취소됨을 붙인다.
    expect(within(table).getAllByRole("row")[2]).toHaveTextContent(
      /^ST-20261130-000010 \(취소됨\)/,
    );
    expect(screen.getByText("넣은 초기 재고 2줄")).toBeInTheDocument();
    const recent = lastUrl("/api/v1/inventory/stock-transaction/line").searchParams;
    expect(recent.getAll("transactionType")).toEqual(["OPENING"]);
    expect(recent.getAll("sort")).toEqual(["createdAt,DESC"]);

    const line = screen.getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "위치", /^A-01/);
    expect(
      await within(line).findByText(
        /이미 4개 넣었습니다\(ST-20261130-000009\)\. 넣으면 수량이 더해집니다/,
      ),
    ).toBeInTheDocument();
    const exact = lastUrl("/api/v1/inventory/stock-transaction/line").searchParams;
    expect(exact.get("productId")).toBe(CABLE.id);
    expect(exact.get("locationId")).toBe(A01.id);

    // 취소된 초기 재고만 있는 제품은 경고하지 않는다.
    await pick(ui, line, "제품", /UPS 3kVA/);
    await waitFor(() =>
      expect(within(line).queryByText(/이미 .*넣었습니다/)).not.toBeInTheDocument(),
    );
    await pick(ui, line, "제품", /전원 케이블/);
    expect(await within(line).findByText(/이미 4개 넣었습니다/)).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    expect(
      within(confirm).getByText(
        /1줄은 이미 넣은 초기 재고와 제품·위치·상태가 같아 수량이 더해집니다/,
      ),
    ).toBeInTheDocument();
    await ui.click(within(confirm).getByRole("button", { name: "닫기" }));
    expect(posts).toHaveLength(0);
  });

  it("MS1 초기 재고 줄이 200줄을 넘으면 모든 쪽을 읽어 뒤쪽 줄도 경고한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    // 시리얼 제품은 한 대에 한 줄씩 쌓인다.
    const units = (transactionNo: string, count: number, reversedBy?: string) =>
      Array.from({ length: count }, (_, i) => {
        const unit = openingLine(transactionNo, UPS, 1, reversedBy);
        return { ...unit, line: { ...unit.line, id: `${unit.line.id}-${i}`, lineNo: i + 1 } };
      });
    // 정정으로 취소된 210줄이 앞에 있고, 다시 넣은 210줄은 2쪽부터 있다.
    openingLines = [
      ...units("ST-20261130-000001", 210, "0195f0b2-0000-7000-8000-000000000002"),
      ...units("ST-20261130-000002", 210),
    ];
    open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    await pick(ui, line, "위치", /^A-01/);
    expect(
      await within(line).findByText(/이미 210개 넣었습니다\(ST-20261130-000002\)/),
    ).toBeInTheDocument();
    const reads = urls.filter((u) => u.searchParams.get("productId") === UPS.id);
    expect(reads.map((u) => u.searchParams.get("page"))).toEqual(["1", "2", "3"]);
    expect(reads[0]!.searchParams.get("size")).toBe("200");
    expect(reads[0]!.searchParams.getAll("sort")).toEqual(["createdAt,ASC"]);
  });

  it("MS1 이미 넣은 초기 재고를 못 읽으면 줄과 확인 창에 알리고 다시 확인한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    openingLines = [openingLine("ST-20261130-000009", CABLE, 4)];
    let broken = true;
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/line", ({ request }) => {
        // 제품·위치로 찾는 것만 실패한다. 나머지는 위의 응답으로 넘긴다.
        if (broken && new URL(request.url).searchParams.has("productId")) {
          return fail(500, "INTERNAL_ERROR");
        }
      }),
    );
    open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "위치", /^A-01/);
    expect(
      await within(line).findByText("이미 넣은 초기 재고와 겹치는지 확인하지 못했습니다."),
    ).toBeInTheDocument();
    expect(within(line).getByRole("button", { name: "다시 확인" })).toBeInTheDocument();

    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    expect(
      await within(confirm).findByText("1줄은 이미 넣은 초기 재고와 겹치는지 확인하지 못했습니다."),
    ).toBeInTheDocument();
    // 서버는 막지 않으니 넣기는 막지 않는다.
    expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled();

    broken = false;
    await ui.click(within(confirm).getByRole("button", { name: "다시 확인" }));
    expect(
      await within(confirm).findByText(
        /1줄은 이미 넣은 초기 재고와 제품·위치·상태가 같아 수량이 더해집니다/,
      ),
    ).toBeInTheDocument();
    expect(within(confirm).queryByText(/겹치는지 확인하지 못했습니다/)).not.toBeInTheDocument();
    expect(within(line).getByText(/이미 4개 넣었습니다/)).toBeInTheDocument();
    await ui.click(within(confirm).getByRole("button", { name: "닫기" }));
    expect(posts).toHaveLength(0);
  });

  it("MS1 넣은 뒤 다시 읽는 동안 방금 넣은 줄을 이미 넣은 것으로 경고하지 않는다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    // 넣으면 그 줄이 처리 이력에 생긴다.
    capture("*/api/v1/inventory/opening", () => {
      openingLines.push(openingLine("ST-20261201-000001", CABLE, 2));
      return ok({ id: TX, transactionNo: "ST-20261201-000001" }, 201);
    });
    // 넣은 뒤 기준일을 다시 읽는 응답을 붙잡아, 확인 창이 처리 중으로 남게 한다.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/v1/inventory/cutover", async () => {
        if (posts.length > 0) await held;
        return ok(cutover);
      }),
    );
    open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    await waitFor(() =>
      expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled(),
    );
    await ui.click(within(confirm).getByRole("button", { name: "넣기" }));

    // 처리 이력을 다시 읽어 넣은 줄이 표에 더해진 뒤에도 확인 창은 아직 열려 있다.
    expect(await screen.findByText("넣은 초기 재고 1줄")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.getByRole("dialog", { name: "초기 재고 넣기" })).toBeInTheDocument();
    expect(screen.queryByText(/제품·위치·상태가 같아 수량이 더해집니다/)).not.toBeInTheDocument();
    expect(screen.queryByText(/이미 .*넣었습니다/)).not.toBeInTheDocument();

    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts).toHaveLength(1);
  });

  /**
   * S-84에서 전원 케이블 @ A-01의 이미 넣은 초기 재고를 읽은 뒤(broken이면 못 읽는다), 같은 앱에서 그 처리
   * (ST-…009)의 정정 화면으로 간다. 정정 화면의 줄도 같은 제품·위치라 같은 조회 결과가 남아 있다.
   */
  async function correctAfterLookup(broken: boolean) {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    const opened = openingLine("ST-20261130-000009", CABLE, 4);
    openingLines = [opened];
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/line", ({ request }) => {
        if (broken && new URL(request.url).searchParams.has("productId")) {
          return fail(500, "INTERNAL_ERROR");
        }
      }),
      http.get(`*/api/v1/inventory/stock-transaction/${opened.transaction.id}`, () =>
        ok({
          ...opened.transaction,
          createdBy: { id: ME.id, name: "박창고" },
          createdAt: "2026-11-30T01:00:00Z",
          reversedBy: [],
          lines: [opened.line],
        }),
      ),
      http.get(`*/api/v1/product/${CABLE.id}`, () => ok(CABLE)),
    );
    const router = open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "위치", /^A-01/);
    await within(line).findByText(
      broken ? /겹치는지 확인하지 못했습니다/ : /이미 4개 넣었습니다\(ST-20261130-000009\)/,
    );
    await act(() => router.navigate(`/stock/transactions/${opened.transaction.id}/correction`));
    await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
    const form = await screen.findByRole("form", { name: "초기 재고 정정" });
    expect(within(form).getByRole("textbox", { name: "수량" })).toHaveValue("4");
    return within(form);
  }

  it("MS1 정정 화면은 고치는 그 처리를 이미 넣은 초기 재고로 경고하지 않는다", async () => {
    const form = await correctAfterLookup(false);
    expect(form.queryByText(/이미 .*넣었습니다/)).not.toBeInTheDocument();
    expect(form.queryByText(/확인하지 못했습니다/)).not.toBeInTheDocument();
  });

  it("MS1 정정 화면은 S-84에서 못 읽은 확인 결과를 알리지 않는다", async () => {
    const form = await correctAfterLookup(true);
    expect(form.queryByText(/확인하지 못했습니다/)).not.toBeInTheDocument();
    expect(form.queryByRole("button", { name: "다시 확인" })).not.toBeInTheDocument();
    expect(form.queryByText(/이미 .*넣었습니다/)).not.toBeInTheDocument();
  });

  it("STOCK_ADJUST가 없으면 화면을 보여 주지 않는다", async () => {
    open("/admin/opening");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("기준일이 없으면 먼저 정한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    let patched: unknown;
    server.use(
      http.patch("*/api/v1/inventory/cutover", async ({ request }) => {
        patched = await request.json();
        cutover = { cutoverDate: "2026-11-30", locked: false, version: 1 };
        return ok(cutover);
      }),
    );
    open("/admin/opening");
    expect(await screen.findByText("기준일을 먼저 정해 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "초기 재고 넣기" })).not.toBeInTheDocument();
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "기준일 정하기" }));
    const dialog = await screen.findByRole("dialog", { name: "기준일 정하기" });
    await ui.type(within(dialog).getByLabelText(/^기준일/), "2026-11-30");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(patched).toEqual({ cutoverDate: "2026-11-30", version: 0 }));
    expect(await screen.findByText("기준일(2026-11-30)을 저장했습니다")).toBeInTheDocument();
    expect(await screen.findByRole("form", { name: "초기 재고 넣기" })).toBeInTheDocument();
  });

  it("기준일이 잠기면 바꿀 수 없다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: "2026-11-30", locked: true, version: 2 };
    open("/admin/opening");
    expect(await screen.findByText(/\(잠김\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "기준일 정하기" })).toBeDisabled();
  });

  it("기준일 날짜로 넣는다. 모르는 시리얼은 비워 미확인으로 보낸다", async () => {
    me = withPermissions("STOCK_ADJUST");
    const date = daysBefore(today(), 20);
    cutover = { cutoverDate: date, locked: false, version: 1 };
    capture("*/api/v1/inventory/opening");
    const router = open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.type(within(line).getByLabelText("시리얼 (한 줄에 하나)"), "SN-A{Enter}SN-B");
    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    // 넣기 전에 줄 수·수량 합계·미확인 장비를 확인한다.
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    expect(
      within(confirm).getByText(`1줄, 수량 합계 3개를 기준일(${date}) 날짜로 넣습니다.`),
    ).toBeInTheDocument();
    expect(
      within(confirm).getByText("시리얼을 넣지 않은 장비 1대는 미확인 장비로 들어갑니다."),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await waitFor(() =>
      expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled(),
    );
    await ui.click(within(confirm).getByRole("button", { name: "넣기" }));

    // 이어서 넣을 수 있게 화면에 남고, 넣은 처리로 가는 길을 보인다.
    expect(await screen.findByText(/초기 재고를 넣었습니다/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ST-20261201-000001" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(router.state.location.pathname).toBe("/admin/opening");
    expect(posts[0]!.body).toEqual({
      businessDate: date,
      lines: [
        {
          productId: UPS.id,
          locationId: A01.id,
          stockCondition: "AVAILABLE",
          quantity: 3,
          serials: [{ serialNo: "SN-A" }, { serialNo: "SN-B" }, {}],
        },
      ],
    });
    // 넣고 비운 폼은 떠날 때 묻지 않는다.
    await act(() => router.navigate("/me/password"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/me/password"));
  });

  it("수리처 위치는 수리 중 상태로만 넣는다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "위치", /^R-01/);
    expect(within(line).getByRole("combobox", { name: "상태" })).toHaveTextContent("수리 중");
    await ui.click(within(line).getByRole("combobox", { name: "상태" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["수리 중"]);
  });

  it("INV60 기준일 전 차입에 연결해 그 업체 소유로 넣는다", async () => {
    me = withPermissions("STOCK_ADJUST");
    const date = daysBefore(today(), 3);
    cutover = { cutoverDate: date, locked: false, version: 1 };
    const LOAN = "0195f0b2-0000-7000-8000-0000000000e1";
    const LINE = "0195f0b2-0000-7000-8000-0000000000e2";
    const lender = { id: "0195f0b2-0000-7000-8000-0000000000e3", partnerName: "버티브코리아" };
    let borrowed: Record<string, unknown> = {
      id: LOAN,
      loanNo: "LN-20261130-000001",
      direction: "IN",
      partner: lender,
      settlementMethod: "IN_KIND",
      status: "OPEN",
      preCutover: true,
      lines: [{ id: LINE, lineNo: 1, product: CABLE, quantity: 5, movedQuantity: 1 }],
    };
    server.use(
      http.get("*/api/v1/loan/:id", () => ok(borrowed)),
      http.get("*/api/v1/product/:id", () => ok(CABLE)),
    );
    capture("*/api/v1/inventory/opening");
    const router = open(`/admin/opening?loanId=${LOAN}`);
    const ui = userEvent.setup();
    expect(await screen.findByText(/버티브코리아의 재고를 넣습니다/)).toBeInTheDocument();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    expect(within(line).queryByRole("combobox", { name: "제품" })).not.toBeInTheDocument();
    await ui.click(within(line).getByRole("combobox", { name: "대차 품목" }));
    await ui.click(await screen.findByRole("option", { name: /전원 케이블 · 남은 4/ }));
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    await waitFor(() =>
      expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled(),
    );
    await ui.click(within(confirm).getByRole("button", { name: "넣기" }));

    expect(await screen.findByText(/초기 재고를 넣었습니다/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/opening");
    expect(posts[0]!.body).toEqual({
      businessDate: date,
      lines: [
        {
          productId: CABLE.id,
          locationId: A01.id,
          stockCondition: "AVAILABLE",
          quantity: 2,
          ownerType: "THIRD_PARTY",
          ownerPartnerId: lender.id,
          loanLineId: LINE,
        },
      ],
    });

    // 기준일 전 대차가 아니면 연결하지 않는다.
    borrowed = { ...borrowed, preCutover: false };
    cleanup();
    open(`/admin/opening?loanId=${LOAN}`);
    expect(
      await screen.findByText(/기준일 전 대차가 아니라 초기 재고를 연결할 수 없습니다/),
    ).toBeInTheDocument();
  });

  it("서버가 막은 이유를 그대로 보여 준다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 };
    capture("*/api/v1/inventory/opening", () =>
      fail(400, "OPENING_NOT_ALLOWED", "첫 월 마감 뒤에는 초기 재고를 넣을 수 없습니다"),
    );
    open("/admin/opening");
    const ui = userEvent.setup();
    const line = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /전원 케이블/);
    await pick(ui, line, "위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
    const confirm = await screen.findByRole("dialog", { name: "초기 재고 넣기" });
    await waitFor(() =>
      expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled(),
    );
    await ui.click(within(confirm).getByRole("button", { name: "넣기" }));
    expect(
      await screen.findByText("첫 월 마감 뒤에는 초기 재고를 넣을 수 없습니다"),
    ).toBeInTheDocument();
  });
});

describe("S-48 처리 이력", () => {
  it("처리 묶음과 품목별 줄을 탭으로 보고, 묶음 상세로 간다", async () => {
    const router = open("/stock/transactions");
    const table = await screen.findByRole("table", { name: "처리 묶음 목록" });
    expect(await within(table).findByText("위치 옮기기")).toBeInTheDocument();
    expect(lastUrl("/api/v1/inventory/stock-transaction").searchParams.get("page")).toBe("1");
    const ui = userEvent.setup();

    await ui.click(screen.getByRole("button", { name: "품목별" }));
    const lines = await screen.findByRole("table", { name: "처리 줄 목록" });
    expect(await within(lines).findByText("−1")).toBeInTheDocument();
    expect(within(lines).getByText("SN-001")).toBeInTheDocument();
    expect(within(lines).getAllByText("UPS 3kVA")[0]).toHaveAttribute("title", "UPS 3kVA");
    expect(new URLSearchParams(router.state.location.search).get("view")).toBe("line");

    await ui.click(within(lines).getByRole("link", { name: "ST-20261201-000001" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
  });

  it("상태를 칩으로 보이고, 줄을 누르면 그 처리로 간다", async () => {
    const router = open("/stock/transactions");
    const chip = await screen.findByText("확정", { selector: ".MuiChip-label" });
    await userEvent.setup().click(chip);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
  });

  it("조건을 지우면 처리 번호 칸도 비고 보기는 남는다", async () => {
    const router = open("/stock/transactions?view=line&transactionNo=ST-1");
    const field = await screen.findByRole("textbox", { name: "처리 번호" });
    expect(field).toHaveValue("ST-1");
    await userEvent.setup().click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(field).toHaveValue("");
    await waitFor(() => expect(router.state.location.search).toBe("?view=line"));
  });

  it("장비 조건으로 들어오면 고르기 칸에 그 시리얼이 보이고 지울 수 있다 (TB4)", async () => {
    server.use(http.get("*/api/v1/equipment/:id", () => ok(E1)));
    const router = open(`/stock/transactions?view=line&equipmentId=${E1.id}`);
    await screen.findByRole("table", { name: "처리 줄 목록" });
    await waitFor(() =>
      expect(
        lastUrl("/api/v1/inventory/stock-transaction/line").searchParams.get("equipmentId"),
      ).toBe(E1.id),
    );
    const picker = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(picker).toHaveValue("SN-001"));
    await userEvent.setup().clear(picker);
    await waitFor(() => expect(router.state.location.search).toBe("?view=line"));
  });

  it("묶음마다 출처 이름(그 기록으로 가는 길)과 수량을 보인다", async () => {
    const DOC = "0195f0b2-0000-7000-8000-0000000000d2";
    server.use(
      http.get("*/api/v1/inventory/stock-transaction", () =>
        page([
          {
            id: TX,
            transactionNo: "ST-20261201-000001",
            transactionType: "RECEIPT",
            businessDate: "2026-12-01",
            status: "POSTED",
            source: { type: "TRADE_DOCUMENT", id: DOC, label: "PO-7" },
            quantity: { lineCount: 2, increase: 3, decrease: 0 },
            reversedBy: [],
          },
          {
            id: "0195f0b2-0000-7000-8000-0000000000ab",
            transactionNo: "ST-20261201-000002",
            transactionType: "TRANSFER",
            businessDate: "2026-12-01",
            status: "POSTED",
            quantity: { lineCount: 2, increase: 1, decrease: 1 },
            reversedBy: [],
          },
        ]),
      ),
    );
    open("/stock/transactions");
    const table = await screen.findByRole("table", { name: "처리 묶음 목록" });
    expect(await within(table).findByRole("link", { name: "PO-7" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("+3");
    // 옮기기는 나간 만큼 들어와 부호 없이 그 수량이다.
    expect(within(rows[2]!).getAllByRole("cell")[5]).toHaveTextContent(/^1$/);
  });

  it("TB11 품목별 보기에서만 지금 조건으로 줄을 내보낸다", async () => {
    const exported: URL[] = [];
    server.use(exportHandler("/api/v1/inventory/stock-transaction/line/export", exported));
    const download = mockDownload();
    const router = open("/stock/transactions?transactionNo=ST-1");
    await screen.findByRole("table", { name: "처리 묶음 목록" });
    expect(screen.queryByRole("button", { name: "내보내기(CSV)" })).not.toBeInTheDocument();

    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "품목별" }));
    await screen.findByRole("table", { name: "처리 줄 목록" });
    await waitFor(() => expect(router.state.location.search).toContain("view=line"));
    await ui.click(await screen.findByRole("button", { name: "내보내기(CSV)" }));
    await waitFor(() => expect(download.names).toEqual([EXPORTED_NAME]));
    const params = exported[0]!.searchParams;
    expect(params.get("transactionNo")).toBe("ST-1");
    expect(params.has("page")).toBe(false);
  });

  it("주소의 제품·위치를 고르기 칸에 이름으로 보이고, 고르면 주소에 담는다", async () => {
    server.use(
      http.get("*/api/v1/product/:id", () => ok(UPS)),
      http.get("*/api/v1/warehouse/location/:id", () => ok(A01)),
    );
    const ui = userEvent.setup();
    const router = open(`/stock/transactions?productId=${UPS.id}&locationId=${A01.id}`);
    await screen.findByRole("table", { name: "처리 묶음 목록" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("01230850 UPS 3kVA"),
    );
    // 위치는 접힌 칸에 있고, 걸려 있으니 펼쳐져 있다.
    expect(screen.getByRole("button", { name: "조건 더 보기 (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "위치" })).toHaveValue(
        "A-01 1층 선반 (본사 창고)",
      ),
    );
    expect(lastUrl("/api/v1/inventory/stock-transaction").searchParams.get("locationId")).toBe(
      A01.id,
    );
    expect(screen.queryByText(/제품 조건 적용 중|위치 조건 적용 중/)).not.toBeInTheDocument();
    await ui.click(screen.getByRole("combobox", { name: "제품" }));
    await ui.click(await screen.findByRole("option", { name: /전원 케이블/ }));
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get("productId")).toBe(CABLE.id),
    );
    await waitFor(() =>
      expect(lastUrl("/api/v1/inventory/stock-transaction").searchParams.get("productId")).toBe(
        CABLE.id,
      ),
    );
  });

  it("출처 문서(sourceId)를 조건으로 보내고 조건이 걸려 있음을 보인다", async () => {
    const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
    open(`/stock/transactions?sourceId=${LOAN}`);
    expect(await screen.findByText("출처 문서 조건 적용 중")).toBeVisible();
    await waitFor(() =>
      expect(lastUrl("/api/v1/inventory/stock-transaction").searchParams.get("sourceId")).toBe(
        LOAN,
      ),
    );
  });

  it("출처 문서 조건의 칩은 그 문서 번호를 보인다 (TB4)", async () => {
    const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
    server.use(
      http.get("*/api/v1/inventory/stock-transaction", () =>
        page([
          {
            id: TX,
            transactionNo: "ST-20261201-000001",
            transactionType: "LOAN_OUT",
            source: { type: "LOAN_DOCUMENT", id: LOAN, label: "LN-20261201-0001" },
          },
        ]),
      ),
    );
    const router = open(`/stock/transactions?view=line&sourceId=${LOAN}`);
    const chip = await screen.findByRole("button", { name: "출처: LN-20261201-0001" });
    await userEvent.setup().click(within(chip).getByTestId("CancelIcon"));
    await waitFor(() => expect(router.state.location.search).toBe("?view=line"));
  });
});

describe("S-49 처리 상세", () => {
  it("묶음 정보와 원장 줄(나가는 줄·들어오는 줄)을 보여 준다", async () => {
    open(`/stock/transactions/${TX}`);
    expect(
      await screen.findByRole("heading", { name: "위치 옮기기 ST-20261201-000001" }),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "원장 줄" });
    expect(within(table).getByText("−1")).toBeInTheDocument();
    expect(within(table).getByText("+1")).toBeInTheDocument();
    expect(within(table).getAllByRole("link", { name: "SN-001" })[0]).toHaveAttribute(
      "href",
      `/equipment/${E1.id}`,
    );
    expect(screen.queryByRole("table", { name: "풀린 배정" })).not.toBeInTheDocument();
  });

  it("처리가 소진·전환하거나 자동으로 푼 배정을 대상·배정으로 가는 길과 함께 보여 준다 (AL3·AL9, #88)", async () => {
    const releasedId = "0195f0b2-0000-7000-8000-00000000a0b1";
    const convertedId = "0195f0b2-0000-7000-8000-00000000a0b2";
    const loanId = "0195f0b2-0000-7000-8000-00000000a0b3";
    const product = {
      id: "0195f0b2-0000-7000-8000-0000000000f9",
      itemCode: "0123",
      productName: "UPS",
    };
    const project = {
      id: "0195f0b2-0000-7000-8000-0000000000d9",
      projectCode: "P-9",
      projectName: "부산",
    };
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/:id", () =>
        ok({
          ...TX_DETAIL,
          allocations: [
            {
              id: convertedId,
              action: "CONVERT",
              targetType: "PROJECT",
              project,
              sourceType: "STOCK",
              fromSourceType: "PLANNED",
              product,
              quantity: 2,
            },
            {
              id: releasedId,
              action: "RELEASE",
              targetType: "LOAN_REPAY",
              loanDocument: { id: loanId, loanNo: "LN-20261201-000001" },
              sourceType: "STOCK",
              product,
              quantity: 3,
            },
          ],
        }),
      ),
    );
    open(`/stock/transactions/${TX}`);
    const table = await screen.findByRole("table", { name: "이 처리의 배정" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("전환 (발주 예정 → 보유 재고)");
    expect(within(rows[1]!).getByRole("link", { name: "P-9 부산" })).toHaveAttribute(
      "href",
      `/projects/${project.id}`,
    );
    expect(within(rows[1]!).getByRole("link", { name: "배정 보기" })).toHaveAttribute(
      "href",
      `/allocations/${convertedId}`,
    );
    expect(rows[2]).toHaveTextContent("자동 해제");
    expect(
      within(rows[2]!).getByRole("link", { name: "차입 상환 LN-20261201-000001" }),
    ).toHaveAttribute("href", `/stock/loans/${loanId}`);
    expect(within(rows[2]!).getByRole("cell", { name: "3" })).toBeInTheDocument();
  });

  it("승인 대기 처리의 상태 안내는 승인 요청 줄 하나로 합친다", async () => {
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/:id", () =>
        ok({
          ...TX_DETAIL,
          status: "DRAFT",
          reviews: [
            {
              id: "0195f0b2-0000-7000-8000-0000000009b1",
              requestType: "DISPOSAL",
              kind: "APPROVAL",
              status: "PENDING",
              requestedBy: { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" },
              requestedAt: "2026-12-01T09:00:00+09:00",
              reviewer: { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" },
            },
          ],
        }),
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    const notice = await screen.findByText("폐기 승인 대기 · 승인자 박승인");
    expect(notice).toHaveTextContent(
      "승인하면 승인한 날로 재고에 반영됩니다. 아래 줄은 요청한 줄입니다.",
    );
    expect(screen.queryByText(/승인 대기 중입니다/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/승인하면|승인되면/)).toHaveLength(1);
  });

  it("승인 요청이 있으면 상태와 누가·언제·왜를 맨 위에 보이고, 요청은 APPROVE나 요청자만 연다 (U4-5)", async () => {
    const REQ = "0195f0b2-0000-7000-8000-0000000009b1";
    const approver = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/:id", () =>
        ok({
          ...TX_DETAIL,
          reviews: [
            {
              id: REQ,
              requestType: "DISPOSAL",
              kind: "APPROVAL",
              status: "REJECTED",
              requestedBy: { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" },
              requestedAt: "2026-12-01T09:00:00+09:00",
              reviewer: approver,
              decidedBy: approver,
              decidedAt: "2026-12-01T15:04:00+09:00",
              decisionReason: "수량을 다시 확인해 주세요",
            },
          ],
        }),
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    const notice = await screen.findByText(
      "폐기 반려됨 · 사유: 수량을 다시 확인해 주세요 · 박승인 · 2026-12-01 15:04",
    );
    // 남이 낸 요청이고 APPROVE가 없으면 요청 상세가 열리지 않으니 링크를 달지 않는다.
    expect(within(notice).queryByRole("link")).not.toBeInTheDocument();

    cleanup();
    me = withPermissions("APPROVE");
    open(`/stock/transactions/${TX}`);
    await screen.findByText(/^폐기 반려됨/);
    expect(screen.getByRole("link", { name: "승인 요청 보기" })).toHaveAttribute(
      "href",
      `/admin/review/${REQ}`,
    );
  });

  it("본인을 승인자로 고르고 스스로 반려한 폐기는 닫힘이 아니라 반려로 보인다(서버가 처리 요청을 닫는 일은 없다)", async () => {
    const self = { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" };
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/:id", () =>
        ok({
          ...TX_DETAIL,
          reviews: [
            {
              id: "0195f0b2-0000-7000-8000-0000000009b1",
              requestType: "DISPOSAL",
              kind: "APPROVAL",
              status: "REJECTED",
              requestedBy: self,
              requestedAt: "2026-12-01T09:00:00+09:00",
              reviewer: self,
              decidedBy: self,
              decidedAt: "2026-12-01T15:04:00+09:00",
              decisionReason: "수량을 다시 확인해 주세요",
            },
          ],
        }),
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    expect(
      await screen.findByText(
        "폐기 반려됨 · 사유: 수량을 다시 확인해 주세요 · 최재고 · 2026-12-01 15:04",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/거둠/)).not.toBeInTheDocument();
  });

  it("RL4 요청한 사람이 거둔 폐기는 '거둠'으로 보이고 재고에 반영되지 않았다는 안내를 한 줄로 합친다", async () => {
    const self = { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" };
    server.use(
      http.get("*/api/v1/inventory/stock-transaction/:id", () =>
        ok({
          ...TX_DETAIL,
          status: "WITHDRAWN",
          reviews: [
            {
              id: "0195f0b2-0000-7000-8000-0000000009b1",
              requestType: "DISPOSAL",
              kind: "APPROVAL",
              status: "WITHDRAWN",
              requestedBy: self,
              requestedAt: "2026-12-01T09:00:00+09:00",
              reviewer: { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" },
              decidedBy: self,
              decidedAt: "2026-12-01T15:04:00+09:00",
            },
          ],
        }),
      ),
    );
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    const notice = await screen.findByText(/^폐기 거둠 · 최재고 · 2026-12-01 15:04/);
    expect(notice.closest("[role=alert]")).toHaveTextContent("재고에 반영되지 않았습니다.");
    expect(notice.closest("[role=alert]")).toHaveClass("MuiAlert-colorInfo");
    expect(screen.queryByText(/거둔 요청입니다/)).not.toBeInTheDocument();
    expect(screen.queryByText(/반려/, { selector: ".MuiAlert-message" })).not.toBeInTheDocument();
  });
});
