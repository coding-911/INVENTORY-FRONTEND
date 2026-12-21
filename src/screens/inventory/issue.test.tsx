import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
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
const A02 = { ...A01, id: "0195f0b2-0000-7000-8000-0000000000c2", locationCode: "A-02" };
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

const STOCK_CABLE = {
  product: ref(CABLE),
  location: {
    id: A01.id,
    locationCode: "A-01",
    locationName: "1층 선반",
    locationType: "INTERNAL",
  },
  warehouse: A01.warehouse,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantity: 5,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = serverMessage(code), data: unknown = null) =>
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
    const url = new URL(request.url);
    urls.push(url);
    // 줄 머리의 "이 프로젝트 배정"은 프로젝트·제품으로 묻고 summary를, 출고 가능 수는 자사 보유 배정을 본다.
    // 이 프로젝트에 UPS 1대(E1)가 배정돼 있다.
    if (url.searchParams.get("projectId")) {
      const items =
        url.searchParams.get("productId") === UPS.id
          ? [{ ...ALLOCATIONS[0], sourceType: "STOCK", ownerType: "OWN", remainingQuantity: 1 }]
          : [];
      const summary = { stockQuantity: items.length };
      return ok({ items, page: 1, size: 200, totalCount: items.length, summary });
    }
    return page(ALLOCATIONS);
  }),
  // 자사 정상 재고와 활성 보유 배정(모든 프로젝트). UPS는 E1(이 프로젝트)·E2(다른 프로젝트)가 배정돼 있다.
  http.get("*/api/v1/allocation/available", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const productId = url.searchParams.get("productId");
    const allocated = productId === UPS.id ? 2 : 0;
    return ok({
      productId,
      availableQuantity: 50 - allocated,
      owners: [
        {
          ownerType: "OWN",
          stockQuantity: 50,
          allocatedQuantity: allocated,
          availableQuantity: 50 - allocated,
        },
      ],
    });
  }),
  // A-01에 케이블 정상 5개가 있다. UPS 재고는 장비 목록으로만 본다.
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const productId = new URL(request.url).searchParams.get("productId");
    return page(productId === CABLE.id ? [STOCK_CABLE] : []);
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

  it("주소의 documentId로 그 문서를 바로 연다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open(`/stock/issue?documentId=${DOC_ID}`);
    expect(await screen.findByRole("rowgroup", { name: "1번 품목" })).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?documentId=${DOC_ID}`);
  });

  it("확정 매출서 중 잔량이 남은 것을 찾고, 수량 품목만 보낸 뒤 납품 번호를 보여 준다", async () => {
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

    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    expect(screen.getByRole("rowgroup", { name: "2번 품목" })).toBeInTheDocument();
    expect(screen.queryByRole("rowgroup", { name: "3번 품목" })).not.toBeInTheDocument();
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
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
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
    // 장비 고르기는 프로젝트 없이 그 제품의 보유 재고 배정을 모두 읽는다.
    const allocation = urls.find(
      (u) => u.pathname.endsWith("/allocation") && u.searchParams.get("sourceType") === "STOCK",
    )!.searchParams;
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
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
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
      fail(400, "DELIVERY_EXCEEDS_REMAINING", serverMessage("DELIVERY_EXCEEDS_REMAINING"), {
        details: { tradeLineId: LINE_CABLE, lineNo: 1, remaining: 3, requested: 4 },
      }),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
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
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "2");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(await screen.findByText("재고가 부족합니다")).toBeInTheDocument();
  });

  it("같은 제품 품목 둘을 같은 위치에서 내면 두 줄의 합계를 그 위치 재고와 견준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const again = { ...DOC.lines[0]!, id: "0195f0b2-0000-7000-8000-0000000004e9", lineNo: 9 };
    server.use(
      http.get("*/api/v1/project/trade-document/:id", () =>
        ok({ ...DOC, lines: [...DOC.lines, again] }),
      ),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const first = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const second = await screen.findByRole("rowgroup", { name: "9번 품목" });
    await pick(ui, first, "위치", /^A-01/);
    await pick(ui, second, "위치", /^A-01/);
    const one = within(first).getByLabelText("내보낼 수량");
    const two = within(second).getByLabelText("내보낼 수량");
    await ui.type(one, "3");
    expect(one).toBeValid();
    await ui.type(two, "3");
    await waitFor(() => expect(two).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5"));
    expect(one).toHaveAccessibleDescription("합계 6 / 이 위치 정상 재고 5");
    await ui.clear(two);
    await ui.type(two, "2");
    await waitFor(() => expect(one).toBeValid());
  });

  it("고른 위치의 정상 재고보다 많이 넣으면 누르기 전에 그 칸에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    const quantity = within(cable).getByLabelText("내보낼 수량");
    // 잔량(6)과 이 프로젝트 출고 가능 수(50) 안이지만 A-01에는 5개뿐이다.
    await ui.type(quantity, "6");
    expect(quantity).toHaveAccessibleDescription("6 / 이 위치 정상 재고 5");
    expect(quantity).toBeInvalid();
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    expect(quantity).toBeValid();
  });

  it("다른 프로젝트에 배정된 재고를 뺀 출고 가능 수를 줄에 보이고, 넘게 넣으면 누르기 전에 그 칸에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    // 케이블 자사 정상 9개(A-01 5개, 다른 위치 4개) 중 6개가 다른 프로젝트에 배정돼 있다. 이 프로젝트 배정은 없다.
    server.use(
      http.get("*/api/v1/allocation/available", () =>
        ok({ owners: [{ ownerType: "OWN", stockQuantity: 9, allocatedQuantity: 6 }] }),
      ),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    expect(await within(cable).findByText("이 프로젝트 출고 가능 3")).toBeInTheDocument();
    await pick(ui, cable, "위치", /^A-01/);
    const quantity = within(cable).getByLabelText("내보낼 수량");
    await ui.type(quantity, "4");
    expect(quantity).toHaveAccessibleDescription("4 / 출고 가능 3");
    expect(quantity).toBeInvalid();
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    expect(quantity).toBeValid();
  });

  it("시리얼 제품의 출고 가능 수는 이 프로젝트에 배정된 장비를 골라야 그만큼 늘고, 서버 오류도 같은 수를 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    // UPS 자사 정상 2대 중 E1(이 프로젝트)·E2(다른 프로젝트)가 배정돼 있다. E3은 배정이 없다.
    const E3 = {
      id: "0195f0b2-0000-7000-8000-00000000e003",
      serialNo: "SN-003",
      status: "IN_STOCK",
    };
    server.use(
      http.get("*/api/v1/equipment", () => page([E2, E1, E3])),
      http.get("*/api/v1/allocation/available", () =>
        ok({ owners: [{ ownerType: "OWN", stockQuantity: 2, allocatedQuantity: 2 }] }),
      ),
    );
    // E1·E3을 내면 E1 배정만 소진돼 자사 정상 0대에 E2 배정 1대가 남는다.
    capture(() =>
      fail(400, "ALLOCATED_TO_OTHER_PROJECT", serverMessage("ALLOCATED_TO_OTHER_PROJECT"), {
        details: {
          productId: UPS.id,
          ownerType: "OWN",
          ownerPartnerId: null,
          availableQuantity: 0,
          allocatedQuantity: 1,
          allocations: [],
        },
      }),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    // E1을 고르기 전에는 E1 배정이 소진되지 않아 낼 수 없다.
    expect(await within(ups).findByText("이 프로젝트 출고 가능 0")).toBeInTheDocument();
    await pick(ui, ups, "위치", /^A-01/);
    const box = within(ups).getByRole("combobox", { name: "내보낼 장비" });
    await ui.type(box, "SN-003{Enter}");
    expect(await within(ups).findByText("1 / 출고 가능 0")).toBeInTheDocument();

    await ui.type(box, "SN-001{Enter}");
    expect(await within(ups).findByText("이 프로젝트 출고 가능 1")).toBeInTheDocument();
    expect(within(ups).getByText("2 / 출고 가능 1")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(
        "2번 품목 01230850 UPS 3kVA: 다른 프로젝트에 배정된 재고를 빼면 이 프로젝트는 1개까지 출고할 수 있습니다(2개를 내보내려 했습니다). 수량을 줄여 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("서버가 다른 프로젝트 배정으로 막으면 어느 품목이 몇 개까지 되는지 알리고 출고 가능 수를 다시 읽는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    // 4개를 내면 자사 정상 재고가 1개 남는데 다른 프로젝트 배정이 2개다: 이 프로젝트는 3개까지 된다.
    capture(() =>
      fail(400, "ALLOCATED_TO_OTHER_PROJECT", serverMessage("ALLOCATED_TO_OTHER_PROJECT"), {
        details: {
          productId: CABLE.id,
          ownerType: "OWN",
          ownerPartnerId: null,
          availableQuantity: 1,
          allocatedQuantity: 2,
          allocations: [],
        },
      }),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await within(cable).findByText("이 프로젝트 출고 가능 50");
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    const reads = () => urls.filter((u) => u.pathname.endsWith("/allocation/available")).length;
    const before = reads();
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(
        "1번 품목 09990001 전원 케이블: 다른 프로젝트에 배정된 재고를 빼면 이 프로젝트는 3개까지 출고할 수 있습니다(4개를 내보내려 했습니다). 수량을 줄여 주세요.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it("고른 장비가 그새 다른 프로젝트에 배정됐으면 어느 품목의 어느 장비인지 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(() =>
      fail(400, "ALLOCATED_TO_OTHER_PROJECT", serverMessage("ALLOCATED_TO_OTHER_PROJECT"), {
        details: { equipmentId: E1.id, allocationId: ALLOCATIONS[0]!.id, projectId: OTHER.id },
      }),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "위치", /^A-01/);
    await pick(ui, ups, "내보낼 장비", /^SN-001/);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(
        "2번 품목 01230850 UPS 3kVA: 장비 SN-001은(는) 다른 프로젝트에 배정돼 있습니다. 그 장비를 빼고 다시 골라 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("FM1 입력 칸에서 Enter를 눌러도 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4{Enter}");
    await ui.type(screen.getByLabelText("납품 장소"), "본관 3층{Enter}");
    // Enter로 보냈다면 결과 화면으로 바뀌어 출고 버튼이 없거나, 아래 클릭과 합쳐 두 번 보낸다.
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(1);
  });

  it("FM1 시리얼을 치고 Enter를 누르면 그 장비를 고르고, 고를 수 없으면 까닭을 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "위치", /^A-01/);
    const box = within(ups).getByRole("combobox", { name: "내보낼 장비" });
    await ui.type(box, "sn-001{Enter}");
    expect(within(ups).getByText("1대")).toBeInTheDocument();
    expect(box).toHaveValue("");
    await ui.type(box, "SN-001{Enter}");
    expect(within(ups).getByText("SN-001은(는) 이미 골랐습니다")).toBeInTheDocument();
    await ui.type(box, "SN-000{Enter}");
    expect(
      within(ups).getByText("SN-000은(는) P-2 부산에 배정돼 있어 고를 수 없습니다"),
    ).toBeInTheDocument();
    await ui.clear(box);
    await ui.type(box, "SN-999{Enter}");
    expect(
      await within(ups).findByText("SN-999은(는) 이 위치·상태에 없습니다"),
    ).toBeInTheDocument();
    expect(within(ups).getByText("1대")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it.each([
    { serial: "sn-001", reason: null },
    { serial: "SN-999", reason: "SN-999은(는) 이 위치·상태에 없습니다" },
    { serial: "SN-000", reason: "SN-000은(는) P-2 부산에 배정돼 있어 고를 수 없습니다" },
  ])(
    "$serial을 치고 Enter 없이 출고를 눌러도 그 장비가 빠진 채 나가지 않는다",
    async ({ serial, reason }) => {
      me = withPermissions("STOCK_OPERATE");
      capture();
      open(`/stock/issue?documentId=${DOC_ID}`);
      const ui = userEvent.setup();
      const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
      const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
      await pick(ui, document.body, "모든 품목 위치", /^A-01/);
      await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
      const box = within(ups).getByRole("combobox", { name: "내보낼 장비" });
      await ui.click(box);
      await screen.findByRole("option", { name: /^SN-000.*배정$/ });
      await ui.keyboard(serial);
      await ui.click(screen.getByRole("button", { name: "출고" }));
      if (reason) {
        expect(await within(ups).findByText(reason)).toBeInTheDocument();
        await new Promise((r) => setTimeout(r, 50));
        expect(posts).toHaveLength(0);
        return;
      }
      await waitFor(() => expect(posts).toHaveLength(1));
      expect(posts[0]!.body).toMatchObject({
        lines: [
          { tradeLineId: LINE_CABLE, quantity: 4 },
          { tradeLineId: LINE_UPS, quantity: 1, equipmentIds: [E1.id] },
        ],
      });
    },
  );

  it("FM9 모든 품목 위치를 바꿀 때 비울 장비가 있으면 먼저 묻는다", async () => {
    server.use(http.get("*/api/v1/warehouse/location", () => page([A01, A02])));
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    // 고른 장비가 없으면 묻지 않는다.
    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await ui.type(within(ups).getByRole("combobox", { name: "내보낼 장비" }), "SN-001{Enter}");
    expect(within(ups).getByText("1대")).toBeInTheDocument();

    await pick(ui, document.body, "모든 품목 위치", /^A-02/);
    const dialog = await screen.findByRole("dialog", { name: "모든 품목 위치 바꾸기" });
    // 어디서 어디로, 몇 품목이 바뀌는지 함께 보인다.
    expect(
      within(dialog).getByText(
        /품목 2개의 위치를 A-01에서 A-02\(으\)로 바꾸면 고른 장비 1대를 비웁니다/,
      ),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(ups).getByText("1대")).toBeInTheDocument();

    await pick(ui, document.body, "모든 품목 위치", /^A-02/);
    const again = await screen.findByRole("dialog", { name: "모든 품목 위치 바꾸기" });
    await ui.click(within(again).getByRole("button", { name: "위치 바꾸기" }));
    expect(await within(ups).findByText("0대")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(ups).getByRole("combobox", { name: "위치" })).toHaveValue(
      "A-02 1층 선반 (본사 창고)",
    );
  });

  it("위치를 바꿔 장비를 비우거나 위치를 채우면 앞서 보내려다 난 오류가 풀린다", async () => {
    const more = ["SN-003", "SN-004"].map((serialNo) => ({ id: serialNo, serialNo }));
    server.use(
      http.get("*/api/v1/warehouse/location", () => page([A01, A02])),
      http.get("*/api/v1/equipment", () => page([E1, ...more])),
    );
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    const issueButton = screen.getByRole("button", { name: "출고" });
    const scanThree = async () => {
      const box = within(ups).getByRole("combobox", { name: "내보낼 장비" });
      await ui.type(box, "SN-001{Enter}SN-003{Enter}SN-004{Enter}");
      expect(await within(ups).findByText("3대")).toBeInTheDocument();
    };
    await pick(ui, ups, "위치", /^A-01/);
    await scanThree();
    // 고른 대수가 잔량을 넘으면 누르기 전에 보인다.
    expect(within(ups).getByText("3 / 잔량 2")).toBeInTheDocument();
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.click(issueButton);
    expect(await within(ups).findByText("잔량(2)보다 많습니다")).toBeInTheDocument();
    expect(within(cable).getByText("위치를 골라 주세요")).toBeInTheDocument();

    await pick(ui, document.body, "모든 품목 위치", /^A-02/);
    await ui.click(await screen.findByRole("button", { name: "위치 바꾸기" }));
    expect(await within(ups).findByText("0대")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(ups).queryByText("잔량(2)보다 많습니다")).not.toBeInTheDocument(),
    );
    expect(within(cable).queryByText("위치를 골라 주세요")).not.toBeInTheDocument();

    // 품목 하나의 위치를 바꿔도 같다. 고른 장비를 비우니 먼저 묻는다.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await scanThree();
    expect(await within(ups).findByText("잔량(2)보다 많습니다")).toBeInTheDocument();
    await pick(ui, ups, "위치", /^A-01/);
    const ask = await screen.findByRole("dialog", { name: "위치 바꾸기" });
    expect(
      within(ask).getByText(
        /2번 품목의 위치를 A-02에서 A-01\(으\)로 바꾸면 고른 장비 3대를 비웁니다/,
      ),
    ).toBeInTheDocument();
    await ui.click(within(ask).getByRole("button", { name: "위치 바꾸기" }));
    expect(await within(ups).findByText("0대")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(ups).queryByText("잔량(2)보다 많습니다")).not.toBeInTheDocument(),
    );
    expect(posts).toHaveLength(0);
  });

  it("위치를 막 골라 목록이 오기 전에 스캔해도, 그 장비를 찾을 때까지 출고를 막고 함께 보낸다", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get("*/api/v1/equipment", async ({ request }) => {
        // 목록은 오지 않고, 시리얼로 물은 것만 나중에 답한다.
        if (!new URL(request.url).searchParams.get("serialNo")) return new Promise(() => {});
        await gate;
        return page([E1]);
      }),
    );
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.type(within(ups).getByRole("combobox", { name: "내보낼 장비" }), "SN-001{Enter}");
    const issueButton = screen.getByRole("button", { name: "출고" });
    await waitFor(() => expect(issueButton).toHaveAttribute("aria-disabled", "true"));
    release();
    await waitFor(() => expect(issueButton).not.toHaveAttribute("aria-disabled"));
    await ui.click(issueButton);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toMatchObject({
      lines: [
        { tradeLineId: LINE_CABLE, quantity: 4 },
        { tradeLineId: LINE_UPS, quantity: 1, equipmentIds: [E1.id] },
      ],
    });
  });

  it("FB1 응답을 못 받으면 같은 키로 다시 보내게 하고, 키가 걸리면 확인한 뒤에만 새 키를 쓴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let reply: () => Response = () => HttpResponse.error();
    capture(() => reply());
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    const quantity = within(cable).getByLabelText("내보낼 수량");
    // 쉼표가 든 수량을 붙여 넣어도 비지 않는다.
    await ui.click(quantity);
    await ui.paste("1,004");
    expect(quantity).toHaveValue("1004");
    await ui.clear(quantity);
    await ui.type(quantity, "4");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(
        /응답을 받지 못해 처리됐는지 알 수 없습니다\. 처리 이력이나 대상 화면에서/,
      ),
    ).toBeInTheDocument();

    // 고친 내용을 같은 키로 보내면 서버가 막는다. 키는 그대로 두고 먼저 확인하게 한다.
    reply = () => fail(400, "REQUEST_KEY_REUSED");
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/앞서 보낸 처리가 이미 반영됐을 수 있습니다/),
    ).toBeInTheDocument();
    expect(posts[1]!.key).toBe(posts[0]!.key);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts[2]!.key).toBe(posts[0]!.key);

    await ui.click(await screen.findByRole("button", { name: "반영되지 않았음" }));
    expect(screen.getByText("이제 처리 버튼을 누르면 새 요청으로 보냅니다")).toBeInTheDocument();
    reply = () => ok(RESULT, 201);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/),
    ).toBeInTheDocument();
    expect(posts[3]!.key).not.toBe(posts[0]!.key);
  });

  it("FB1 서버 앞단이 코드 없이 5xx를 주면 처리됐는지 모르는 것으로 보고 같은 키를 둔다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let reply: () => Response = () =>
      new HttpResponse("<html>504 Gateway Time-out</html>", {
        status: 504,
        headers: { "Content-Type": "text/html" },
      });
    capture(() => reply());
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/응답을 받지 못해 처리됐는지 알 수 없습니다/),
    ).toBeInTheDocument();

    // 백엔드가 낸 5xx(코드 있음)는 서버가 키를 지우므로 같은 키로 다시 보낸다.
    reply = () => fail(500, "INTERNAL_ERROR");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.key).toBe(posts[0]!.key);
    reply = () => ok(RESULT, 201);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/),
    ).toBeInTheDocument();
    expect(posts[2]!.key).toBe(posts[0]!.key);
  });

  it("줄마다 주문·잔량을 오른쪽 열에 두고, 이 프로젝트 배정과 고른 위치의 재고를 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "출고할 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["제품", "주문", "잔량", "이번 수량", "위치"]);
    const cable = screen.getByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    expect(await within(ups).findByText("이 프로젝트 배정 1")).toBeInTheDocument();
    expect(within(cable).queryByText(/이 프로젝트 배정/)).not.toBeInTheDocument();
    // 출고 가능 = 자사 정상 재고 − 소진되지 않을 배정. UPS는 50 − 2(이 프로젝트 E1은 고르지 않아 남는다).
    expect(within(ups).getByText("이 프로젝트 출고 가능 48")).toBeInTheDocument();
    expect(within(cable).getByText("이 프로젝트 출고 가능 50")).toBeInTheDocument();
    // 나가는 위치는 그 제품의 정상 재고가 있는 곳을 앞에 둔다.
    await ui.click(within(cable).getByRole("combobox", { name: "위치" }));
    expect(await screen.findByRole("option", { name: /^A-01.*정상 5$/ })).toBeInTheDocument();
    await ui.click(screen.getByRole("option", { name: /^A-01/ }));
    expect(within(cable).getByText("이 위치 정상 5")).toBeInTheDocument();
  });

  it("잔량 모두 채우기는 수량 품목에만 잔량을 넣고, 잔량을 넘으면 누르기 전에 그 칸에 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture();
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const ups = screen.getByRole("rowgroup", { name: "2번 품목" });
    const label = within(cable).getByText("내보낼 수량", { selector: "label" });
    expect(label).toHaveAttribute("data-shrink", "false");
    await ui.click(screen.getByRole("button", { name: "잔량 모두 채우기" }));
    const quantity = within(cable).getByLabelText("내보낼 수량");
    expect(quantity).toHaveValue("6");
    // 채운 칸도 칸 이름이 위로 올라가 숫자와 겹치지 않는다.
    expect(label).toHaveAttribute("data-shrink", "true");
    expect(within(ups).getByText("0대")).toBeInTheDocument();

    await ui.clear(quantity);
    await ui.type(quantity, "7");
    expect(quantity).toHaveAccessibleDescription("7 / 잔량 6");
    expect(quantity).toBeInvalid();
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    expect(quantity).toBeValid();
    expect(posts).toHaveLength(0);
  });

  it("줄 위치를 바꿀 때 고른 장비가 있으면 묻고, 닫으면 그대로 둔다", async () => {
    server.use(http.get("*/api/v1/warehouse/location", () => page([A01, A02])));
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const ups = await screen.findByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, ups, "위치", /^A-01/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await ui.type(within(ups).getByRole("combobox", { name: "내보낼 장비" }), "SN-001{Enter}");
    await pick(ui, ups, "위치", /^A-02/);
    const ask = await screen.findByRole("dialog", { name: "위치 바꾸기" });
    expect(
      within(ask).getByText(/A-01에서 A-02\(으\)로 바꾸면 고른 장비 1대를 비웁니다/),
    ).toBeInTheDocument();
    await ui.click(within(ask).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(ups).getByText("1대")).toBeInTheDocument();
    expect(within(ups).getByRole("combobox", { name: "위치" })).toHaveValue(
      "A-01 1층 선반 (본사 창고)",
    );
  });

  it("출고 뒤 무엇을 몇 개 보냈는지와 다음 할 일을 보이고, 같은 문서에서 더 출고한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture(() =>
      ok(
        {
          ...RESULT,
          delivery: {
            ...RESULT.delivery,
            lines: [
              { id: "l1", lineNo: 1, product: ref(CABLE), quantity: 4 },
              { id: "l2", lineNo: 2, product: ref(UPS), quantity: 1, equipment: { id: E1.id } },
            ],
          },
        },
        201,
      ),
    );
    open(`/stock/issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, cable, "위치", /^A-01/);
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "4");
    await ui.click(screen.getByRole("button", { name: "출고" }));

    const status = await screen.findByRole("status");
    expect(
      within(status).getByText("납품 DL-20261204-000001을(를) 만들었습니다"),
    ).toBeInTheDocument();
    expect(within(status).getByText("09990001 전원 케이블 4개")).toBeInTheDocument();
    expect(within(status).getByText("01230850 UPS 3kVA 1대")).toBeInTheDocument();
    await within(status).findByRole("link", { name: "이 문서에서 더 출고" });
    expect(
      within(status)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["납품 보기", "이 문서에서 더 출고", "처리 보기", "매출서 보기"]);
    expect(within(status).getByRole("link", { name: "납품 보기" })).toHaveAttribute(
      "href",
      `/deliveries/${RESULT.delivery.id}`,
    );

    await ui.click(within(status).getByRole("link", { name: "이 문서에서 더 출고" }));
    const again = await screen.findByRole("rowgroup", { name: "1번 품목" });
    expect(within(again).getByLabelText("내보낼 수량")).toHaveValue("");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("STOCK_OPERATE가 있을 때만 바로가기에 출고가 있다", async () => {
    server.use(http.get("*/api/v1/inventory/stock", () => page([])));
    me = withPermissions("STOCK_OPERATE");
    open("/stock");
    const nav = await screen.findByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "출고" })).toHaveAttribute("href", "/stock/issue");
    cleanup();

    me = withPermissions();
    open("/stock");
    const nav2 = await screen.findByRole("navigation", { name: "주 메뉴" });
    expect(within(nav2).queryByRole("link", { name: "출고" })).not.toBeInTheDocument();
  });
});
