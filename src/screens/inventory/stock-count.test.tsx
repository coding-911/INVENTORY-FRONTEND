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
  stockOperatorHandler,
  STOCK_OPERATORS,
} from "../../test-handlers";
import { today } from "../common/work";

// S-80 실사 목록·준비, S-81 실사 상세(시작·입력·제출·취소).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const WAREHOUSE = { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" };
const CATEGORY = {
  id: "0195f0b2-0000-7000-8000-0000000000c9",
  code: "UPS",
  name: "UPS",
  isActive: true,
};
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
};
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const RACK = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "02000001",
  productName: "랙",
};
const ID = "0195f0b2-0000-7000-8000-00000000c001";
const SERIAL_LINE = "0195f0b2-0000-7000-8000-00000000d001";
const PLAIN_LINE = "0195f0b2-0000-7000-8000-00000000d002";
const REVIEW = "0195f0b2-0000-7000-8000-0000000009a1";

function countOf(status: string, lines: unknown[] = []) {
  return {
    id: ID,
    countNo: "SC-20261207-000001",
    scopes: [{ warehouse: WAREHOUSE, category: CATEGORY }],
    baseDate: today(),
    assignee: { id: ME.id, name: ME.name },
    status,
    createdBy: { id: ME.id, name: ME.name },
    createdAt: "2026-12-07T01:00:00Z",
    lines,
    version: 3,
  };
}
const serialLine = (counted?: number, serials: unknown[] = []) => ({
  id: SERIAL_LINE,
  product: UPS,
  serialManaged: true,
  location: A01,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  bookQuantity: 2,
  countedQuantity: counted,
  difference: counted == null ? undefined : counted - 2,
  recounted: false,
  serials,
});
const plainLine = (counted?: number) => ({
  id: PLAIN_LINE,
  product: RACK,
  serialManaged: false,
  location: A01,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  bookQuantity: 5,
  countedQuantity: counted,
  difference: counted == null ? undefined : counted - 5,
  recounted: false,
  note: "뒤쪽 선반",
  serials: [],
});

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (code: string, data: unknown = null) =>
  HttpResponse.json({ status: 400, code, message: "서버 문구", data }, { status: 400 });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let count: Record<string, unknown> = countOf("PREPARED");
let urls: URL[] = [];
let sent: { path: string; body: unknown; key: string | null }[] = [];
let patchReply: (() => Response) | null = null;

async function record(path: string, request: Request) {
  sent.push({ path, body: await request.json(), key: request.headers.get("Idempotency-Key") });
}

const server = setupServer(
  ...layoutHandlers,
  approverHandler,
  stockOperatorHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/warehouse", () => page([WAREHOUSE])),
  http.get("*/api/v1/product/category", () => page([CATEGORY])),
  http.get("*/api/v1/product/category/:id", () => ok(CATEGORY)),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/product", () => page([UPS])),
  http.get("*/api/v1/inventory/stock-count", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ ...countOf("IN_PROGRESS"), lines: undefined }]);
  }),
  http.post("*/api/v1/inventory/stock-count", async ({ request }) => {
    await record("prepare", request);
    return ok(countOf("PREPARED"), 201);
  }),
  http.get("*/api/v1/inventory/stock-count/:id", () => ok(count)),
  http.post("*/api/v1/inventory/stock-count/:id/start", async ({ request }) => {
    await record("start", request);
    count = countOf("IN_PROGRESS", [serialLine(), plainLine()]);
    return ok(count);
  }),
  http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
    await record("line", request);
    return patchReply ? patchReply() : ok(count);
  }),
  http.post("*/api/v1/inventory/stock-count/:id/submit", async ({ request }) => {
    await record("submit", request);
    count = countOf("REVIEW", count.lines as unknown[]);
    return ok({ stockCount: count, reviewRequestId: REVIEW });
  }),
  http.post("*/api/v1/inventory/stock-count/:id/cancel", async ({ request }) => {
    await record("cancel", request);
    count = countOf("CANCELLED", count.lines as unknown[]);
    return ok(count);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  count = countOf("PREPARED");
  urls = [];
  sent = [];
  patchReply = null;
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

async function choose(ui: ReturnType<typeof userEvent.setup>, label: string, option: RegExp) {
  await ui.click(screen.getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-80 실사 목록", () => {
  it("권한이 없어도 목록을 보고 조건은 주소로 보낸다. 준비 버튼은 없다", async () => {
    open(`/stock/count?status=IN_PROGRESS&warehouseId=${WAREHOUSE.id}`);
    const table = await screen.findByRole("table", { name: "실사 목록" });
    expect(await within(table).findByRole("link", { name: "SC-20261207-000001" })).toHaveAttribute(
      "href",
      `/stock/count/${ID}`,
    );
    expect(within(table).getByText("창고 본사 창고 × 품목군 UPS")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "실사 준비" })).not.toBeInTheDocument();
    expect(urls[0]!.searchParams.getAll("status")).toEqual(["IN_PROGRESS"]);
    expect(urls[0]!.searchParams.get("warehouseId")).toBe(WAREHOUSE.id);
  });

  it("범위 줄이 모두 전체면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/count");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 준비" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 준비" });
    await choose(ui, "위치 쪽", /^모든 위치$/);
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));
    expect(
      await within(dialog).findByText("위치 쪽이나 제품 쪽 중 하나는 골라 주세요"),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it("창고 × 품목군 범위와 담당자로 준비하고 상세로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open("/stock/count");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 준비" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 준비" });
    // 담당자는 처음에 나다.
    expect(within(dialog).getByRole("combobox", { name: "담당자" })).toHaveValue("김조회 (나)");
    await choose(ui, "위치 쪽", /^창고$/);
    await choose(ui, "창고", /본사 창고/);
    await choose(ui, "제품 쪽", /^품목군$/);
    await choose(ui, "품목군", /UPS/);
    await choose(ui, "담당자", /최재고/);
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/count/${ID}`));
    expect(sent[0]!.body).toEqual({
      scopes: [{ warehouseId: WAREHOUSE.id, categoryId: CATEGORY.id }],
      baseDate: today(),
      assigneeId: STOCK_OPERATORS[1]!.id,
    });
  });

  it("겹치는 실사가 있으면 그 번호를 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.post("*/api/v1/inventory/stock-count", () =>
        fail("STOCK_COUNT_LOCKED", { details: { countNos: ["SC-20261201-000009"] } }),
      ),
    );
    open("/stock/count");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 준비" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 준비" });
    await choose(ui, "위치", /^A-01/);
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));
    expect(
      await within(dialog).findByText("실사 중인 위치·제품입니다 (SC-20261201-000009)"),
    ).toBeInTheDocument();
  });
});

describe("S-81 실사 상세", () => {
  it("권한이 없으면 보기만 한다", async () => {
    count = countOf("IN_PROGRESS", [serialLine(), plainLine(5)]);
    open(`/stock/count/${ID}`);
    const table = await screen.findByRole("table", { name: "실사 품목" });
    expect(within(table).getByText("뒤쪽 선반")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "제출" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "실사 취소" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/실물 수량/)).not.toBeInTheDocument();
  });

  it("기준일 당일에 시작하면 중복 요청 키와 version을 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 시작" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 시작" });
    await ui.click(within(dialog).getByRole("button", { name: "시작" }));

    expect(await screen.findByRole("table", { name: "실사 품목" })).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ path: "start", body: { version: 3 } });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("기준일 전이면 시작할 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = { ...countOf("PREPARED"), baseDate: "2999-01-01" };
    open(`/stock/count/${ID}`);
    expect(await screen.findByRole("button", { name: "실사 시작" })).toBeDisabled();
    expect(screen.getByText("기준일(2999-01-01) 당일에 시작할 수 있습니다.")).toBeInTheDocument();
  });

  it("시리얼이 아닌 품목은 표에서 넣고 한 번에 저장한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine()]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("02000001 A-01 실물 수량"), "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      version: 3,
      lines: [
        {
          lineId: PLAIN_LINE,
          countedQuantity: 4,
          recounted: false,
          note: "뒤쪽 선반",
          serials: [],
        },
      ],
    });
  });

  it("시리얼 품목은 모르는 장비만큼 빈 값을 채워 보내고, 서버 오류를 그 품목에 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine(5)]);
    patchReply = () =>
      fail("VALIDATION_FAILED", {
        errors: [
          {
            field: "lines[0].serials",
            code: "OWNER_MISMATCH",
            message: "시리얼 SN-2은 소유가 다른 장비입니다",
          },
        ],
      });
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "3");
    await ui.type(within(dialog).getByLabelText("시리얼 (한 줄에 하나)"), "SN-1\nSN-2");
    expect(
      within(dialog).getByText("시리얼을 모르는 장비 1대는 미확인으로 셉니다"),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));

    expect(
      await within(dialog).findByText("이 품목: 시리얼 SN-2은 소유가 다른 장비입니다"),
    ).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({
      version: 3,
      lines: [
        {
          lineId: SERIAL_LINE,
          countedQuantity: 3,
          recounted: false,
          serials: ["SN-1", "SN-2", ""],
        },
      ],
    });
  });

  it("세지 않은 품목이 있으면 낼 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine(5)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(dialog).getByText(/세지 않은 품목이 1개 있습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "제출" })).toBeDisabled();
  });

  it("차이가 있으면 승인자를 골라 내고, 시리얼 대조 결과를 펼쳐 본다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [
      serialLine(2, [
        {
          serialNo: "SN-1",
          equipmentId: "0195f0b2-0000-7000-8000-00000000e001",
          result: "MATCHED",
        },
        {
          serialNo: "SN-0",
          equipmentId: "0195f0b2-0000-7000-8000-00000000e002",
          result: "MISSING",
        },
        { serialNo: "SN-9", result: "UNEXPECTED" },
      ]),
      plainLine(5),
    ]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 A-01 시리얼 대조" }));
    const results = await screen.findByRole("table", { name: "01230850 A-01 시리얼 대조 결과" });
    expect(within(results).getByText("장부에만 있음")).toBeInTheDocument();
    expect(within(results).getByText("실물에만 있음")).toBeInTheDocument();

    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    expect(await within(dialog).findByText("승인자를 골라 주세요")).toBeInTheDocument();
    await choose(ui, "승인자", /박승인/);
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));

    expect(await screen.findByRole("link", { name: "요청 보기" })).toHaveAttribute(
      "href",
      `/admin/review/${REVIEW}`,
    );
    expect(sent[0]).toMatchObject({
      path: "submit",
      body: { version: 3, reviewerId: APPROVERS[1]!.id },
    });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("취소는 사유를 넣어야 한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("REVIEW", [plainLine(4)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 취소" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 취소" });
    expect(within(dialog).getByText("승인 대기 중인 요청도 닫힙니다.")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "실사 취소" }));
    expect(await within(dialog).findByText("취소 사유를 넣어 주세요")).toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "범위 잘못 잡음");
    await ui.click(within(dialog).getByRole("button", { name: "실사 취소" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 3, reason: "범위 잘못 잡음" });
    expect(await screen.findByText("취소")).toBeInTheDocument();
  });
});
