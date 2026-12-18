import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { today } from "../common/work";

// S-63 구성 묶음 납품(세트 출고).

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

const BATTERY = {
  ...CABLE,
  id: "0195f0b2-0000-7000-8000-0000000000b3",
  itemCode: "09990002",
  productName: "배터리",
};
const FAN = {
  ...CABLE,
  id: "0195f0b2-0000-7000-8000-0000000000b4",
  itemCode: "09990003",
  productName: "팬",
};
const DOC_ID = "0195f0b2-0000-7000-8000-0000000004d1";
const LINE_CABLE = "0195f0b2-0000-7000-8000-0000000004e1";
const LINE_UPS = "0195f0b2-0000-7000-8000-0000000004e2";
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "서울병원" };
const line = (id: string, lineNo: number, product: typeof UPS, remainingQuantity: number) => ({
  id,
  lineNo,
  product: ref(product),
  route: "WAREHOUSE",
  quantity: remainingQuantity,
  remainingQuantity,
});
// 케이블은 잔량 6, UPS는 2, 팬은 묶음에 없는 품목이다. 배터리는 문서에 없다.
const DOC = {
  id: DOC_ID,
  tradeType: "SALES",
  status: "CONFIRMED",
  documentNo: "SO-001",
  documentDate: "2026-12-01",
  partner: CUSTOMER,
  project: PROJECT,
  lines: [
    line(LINE_CABLE, 1, CABLE, 6),
    line(LINE_UPS, 2, UPS, 2),
    line("0195f0b2-0000-7000-8000-0000000004e3", 3, FAN, 5),
  ],
};
const BUNDLE = {
  id: "0195f0b2-0000-7000-8000-0000000007b1",
  bundleCode: "GXE3",
  bundleName: "GXE3 세트",
  isActive: true,
  components: [
    { product: ref(UPS), quantityPerSet: 1 },
    { product: ref(CABLE), quantityPerSet: 4 },
    { product: ref(BATTERY), quantityPerSet: 2 },
  ],
  hasHistory: false,
  version: 0,
};
const EMPTY = {
  ...BUNDLE,
  id: "0195f0b2-0000-7000-8000-0000000007b2",
  bundleCode: "NEW",
  bundleName: "구성 전",
  components: [],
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
    bundle: { id: BUNDLE.id, bundleCode: "GXE3", bundleName: "GXE3 세트" },
    bundleSetQuantity: 2,
    componentShortage: true,
    lines: [],
  },
  transaction: { id: TX, transactionNo: "ST-20261204-000001", transactionType: "ISSUE" },
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let posts: { body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/bundle", ({ request }) => {
    urls.push(new URL(request.url));
    return page([BUNDLE, EMPTY]);
  }),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE, FAN].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/project/trade-document", () => page([DOC])),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOC)),
  http.get("*/api/v1/equipment", () => page([E1, E2])),
  http.get("*/api/v1/allocation", () => page(ALLOCATIONS)),
  // 다른 프로젝트 배정이 없어 자사 정상 재고만큼 출고할 수 있다.
  http.get("*/api/v1/allocation/available", () =>
    ok({ owners: [{ ownerType: "OWN", stockQuantity: 100, allocatedQuantity: 0 }] }),
  ),
  http.get("*/api/v1/inventory/stock", () => page([])),
  http.post("*/api/v1/delivery/issue", async ({ request }) => {
    posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
    return ok(RESULT, 201);
  }),
);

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

async function setSets(ui: ReturnType<typeof userEvent.setup>, sets: string) {
  await ui.clear(screen.getByLabelText("세트 수"));
  await ui.type(screen.getByLabelText("세트 수"), sets);
}

describe("S-63 구성 묶음 납품", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/bundle-issue");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("문서와 묶음·세트 수를 고르면 구성품 품목만 채우고, 부족을 알린 뒤 bundle과 함께 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/bundle-issue");
    const ui = userEvent.setup();
    expect(await screen.findByRole("tab", { name: "구성 묶음" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const pending = await screen.findByRole("table", { name: "출고할 문서" });
    await ui.click(await within(pending).findByRole("link", { name: "SO-001" }));
    // 묶음을 고르기 전에도 고른 문서가 보인다.
    expect(await screen.findByRole("link", { name: "매출서 SO-001" })).toBeInTheDocument();
    expect(screen.getByText(/납품처 서울병원/)).toBeInTheDocument();

    // 구성품이 없는 묶음은 고를 수 없다. 사용 중인 묶음만 찾는다.
    await ui.click(await screen.findByRole("combobox", { name: "구성 묶음" }));
    expect(await screen.findByRole("option", { name: /NEW 구성 전/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(urls.at(-1)!.searchParams.get("isActive")).toBe("true");
    await ui.click(screen.getByRole("option", { name: /GXE3 GXE3 세트/ }));
    await setSets(ui, "2");

    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    expect(screen.getByRole("rowgroup", { name: "2번 품목" })).toBeInTheDocument();
    expect(screen.queryByRole("rowgroup", { name: "3번 품목" })).not.toBeInTheDocument();
    // 케이블은 4 × 2 = 8개가 필요하지만 잔량 6개까지 채운다.
    expect(within(cable).getByLabelText("내보낼 수량")).toHaveValue("6");
    const summary = screen.getByText(/GXE3 GXE3 세트 2세트/).closest("[role=alert]")!;
    expect(
      within(summary as HTMLElement).getByText("09990001 전원 케이블: 6 / 8 (2 부족)"),
    ).toBeInTheDocument();
    expect(
      within(summary as HTMLElement).getByText("09990002 배터리: 0 / 4 (4 부족)"),
    ).toBeInTheDocument();

    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(
      await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/),
    ).toBeInTheDocument();
    // 끝 화면에 세트 수와 구성품 부족이 보인다.
    const status = screen.getByRole("status");
    expect(within(status).getByText(/묶음 GXE3 2세트/)).toBeInTheDocument();
    expect(within(status).getByText(/"구성품 부족" 납품으로 남았습니다/)).toBeInTheDocument();
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      tradeDocumentId: DOC_ID,
      bundle: { bundleId: BUNDLE.id, setQuantity: 2 },
      lines: [{ tradeLineId: LINE_CABLE, locationId: A01.id, quantity: 6 }],
    });
  });

  it("세트 수를 바꾸면 고치지 않은 수량만 다시 채우고, 위치는 남긴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/bundle-issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    await screen.findByRole("combobox", { name: "구성 묶음" });
    await pick(ui, document.body, "구성 묶음", /GXE3 GXE3 세트/);
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    const quantity = () => within(cable).getByLabelText("내보낼 수량");
    expect(quantity()).toHaveValue("4");
    await pick(ui, cable, "위치", /^A-01/);

    // 칸을 비우는 동안에도 품목 입력은 남고 보내기만 막는다.
    await ui.clear(screen.getByLabelText("세트 수"));
    expect(screen.getByRole("rowgroup", { name: "1번 품목" })).toBe(cable);
    expect(screen.getByRole("button", { name: "출고" })).toBeDisabled();
    await ui.type(screen.getByLabelText("세트 수"), "2");
    expect(quantity()).toHaveValue("6");
    expect(within(cable).getByRole("combobox", { name: "위치" })).toHaveValue(
      "A-01 1층 선반 (본사 창고)",
    );

    // 직접 고친 수량은 세트 수를 바꿔도 남고, 넘치면 막는다.
    await ui.clear(quantity());
    await ui.type(quantity(), "5");
    await setSets(ui, "1");
    expect(quantity()).toHaveValue("5");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(await within(cable).findByText("세트 수량(4)보다 많습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    // 수량 다시 채우기는 고친 수량도 세트 수에 맞춘다.
    await ui.click(screen.getByRole("button", { name: "수량 다시 채우기" }));
    expect(quantity()).toHaveValue("4");
    await ui.click(screen.getByRole("button", { name: "출고" }));
    await screen.findByText(/납품 DL-20261204-000001을\(를\) 만들었습니다/);
    expect(posts[0]!.body).toMatchObject({
      bundle: { bundleId: BUNDLE.id, setQuantity: 1 },
      lines: [{ tradeLineId: LINE_CABLE, locationId: A01.id, quantity: 4 }],
    });
  });

  it("세트당 수량 × 세트 수보다 많이 넣으면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/bundle-issue?documentId=${DOC_ID}`);
    const ui = userEvent.setup();
    await screen.findByRole("combobox", { name: "구성 묶음" });
    await pick(ui, document.body, "구성 묶음", /GXE3 GXE3 세트/);
    const cable = await screen.findByRole("rowgroup", { name: "1번 품목" });
    expect(within(cable).getByLabelText("내보낼 수량")).toHaveValue("4");
    await ui.clear(within(cable).getByLabelText("내보낼 수량"));
    await ui.type(within(cable).getByLabelText("내보낼 수량"), "5");
    // 누르기 전에 그 칸과 묶음 요약에 초과가 보인다.
    expect(within(cable).getByLabelText("내보낼 수량")).toHaveAccessibleDescription("5 / 세트 4");
    expect(screen.getByText("09990001 전원 케이블: 5 / 4 (1 초과)")).toBeInTheDocument();
    await pick(ui, document.body, "모든 품목 위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "출고" }));
    expect(await within(cable).findByText("세트 수량(4)보다 많습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });
});
