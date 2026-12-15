import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
const versionConflict = () =>
  HttpResponse.json(
    { status: 409, code: "VERSION_CONFLICT", message: "서버 문구", data: null },
    { status: 409 },
  );
/** 대화상자가 사라지는 효과(195ms)보다 오래 기다린다. 잘못 닫혔으면 그 뒤에는 DOM에 없다. */
const outlastExit = () => new Promise((resolve) => setTimeout(resolve, 400));
/** 응답을 붙잡아 두는 문. release를 부르면 응답한다. */
function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => (release = resolve));
  return { opened, release };
}

const SECOND_LINE = "0195f0b2-0000-7000-8000-00000000d003";
const secondLine = (counted?: number) => ({
  ...plainLine(counted),
  id: SECOND_LINE,
  product: { ...RACK, id: "0195f0b2-0000-7000-8000-0000000000b3", itemCode: "02000002" },
  note: undefined,
});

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
  http.get("*/api/v1/warehouse/:id", () => ok(WAREHOUSE)),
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

  it("OP1 표에 저장하지 않은 수량이 있으면 먼저 저장해야 낼 수 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    patchReply = () => {
      count = countOf("IN_PROGRESS", [serialLine(2), plainLine(4)]);
      return ok(count);
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "4");
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(dialog).getByText(/표에 저장하지 않은 수량이 1개 있습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "제출" })).toBeDisabled();

    await ui.click(within(dialog).getByRole("button", { name: "저장하고 계속" }));
    expect(await within(dialog).findByText(/차이가 있는 품목이 1개 있습니다/)).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({
      version: 3,
      lines: [{ lineId: PLAIN_LINE, countedQuantity: 4 }],
    });
    expect(within(dialog).getByRole("button", { name: "제출" })).toBeEnabled();
  });

  it("OP1 품목 대화상자는 표에 넣은 수량으로 열고, 저장하면 표의 초안을 버린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    patchReply = () => {
      count = countOf("IN_PROGRESS", [serialLine(2), plainLine(6)]);
      return ok(count);
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "3");
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    expect(quantity).toHaveValue("3");
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // 저장한 6이 보이고, 남은 초안 3이 6을 덮지 않는다.
    expect(await screen.findByLabelText("02000001 A-01 실물 수량")).toHaveValue("6");
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const submit = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(submit).queryByText(/저장하지 않은 수량/)).not.toBeInTheDocument();
  });

  it("OP1 다른 실사로 옮기면 앞 실사의 초안을 들고 가지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ID2 = "0195f0b2-0000-7000-8000-00000000c002";
    const other = {
      ...countOf("IN_PROGRESS", [{ ...plainLine(1), id: "0195f0b2-0000-7000-8000-00000000d009" }]),
      id: ID2,
      countNo: "SC-20261207-000002",
    };
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    server.use(
      http.get("*/api/v1/inventory/stock-count/:id", ({ params }) =>
        ok(params.id === ID2 ? other : count),
      ),
    );
    const router = open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "3");
    expect(screen.getByRole("button", { name: "입력한 수량 저장 (1)" })).toBeInTheDocument();

    await act(() => router.navigate(`/stock/count/${ID2}`));
    expect(await screen.findByText(/SC-20261207-000002/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const submit = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(submit).queryByText(/저장하지 않은 수량/)).not.toBeInTheDocument();
  });

  it("OP1 제출 대화상자에서 저장할 때 난 칸 오류는 보낸 품목 이름으로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    patchReply = () =>
      fail("VALIDATION_FAILED", {
        errors: [{ field: "lines[0].countedQuantity", code: "MAX", message: "너무 큰 수량입니다" }],
      });
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    // 표의 둘째 품목만 고쳐, 보낸 첫 줄(lines[0])은 화면의 둘째 줄이다.
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "4");
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await ui.click(within(dialog).getByRole("button", { name: "저장하고 계속" }));
    expect(
      await within(dialog).findByText("02000001 A-01: 너무 큰 수량입니다"),
    ).toBeInTheDocument();
  });

  it("OP1 표를 저장하는 동안 더 넣은 수량은 저장이 끝나도 남는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5), secondLine()]);
    const reply = gate();
    server.use(
      http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
        await record("line", request);
        await reply.opened;
        count = countOf("IN_PROGRESS", [plainLine(4), secondLine()]);
        return ok(count);
      }),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const first = await screen.findByLabelText("02000001 A-01 실물 수량");
    const second = screen.getByLabelText("02000002 A-01 실물 수량");
    await ui.clear(first);
    await ui.type(first, "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 응답을 기다리는 동안 다른 품목을 넣고, 보낸 품목도 다시 고친다.
    await ui.type(second, "7");
    await ui.type(first, "5");
    reply.release();

    // 보낸 4는 저장된 값이 되고, 그 뒤에 넣은 45와 7은 저장하지 않은 수량으로 남는다.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "입력한 수량 저장 (2)" })).toBeEnabled(),
    );
    expect(first).toHaveValue("45");
    expect(second).toHaveValue("7");
    expect(sent[0]!.body).toMatchObject({ lines: [{ lineId: PLAIN_LINE, countedQuantity: 4 }] });
  });

  it("OP1 다른 사람이 먼저 고쳐 표 저장이 막히면 최신 내용을 다시 받고, 넣은 수량을 새 version으로 저장한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    patchReply = () => {
      // 다른 사람이 먼저 저장해 version이 올랐다.
      count = { ...countOf("IN_PROGRESS", [serialLine(3), plainLine(5)]), version: 4 };
      return versionConflict();
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    expect(await screen.findByText(/다른 사용자가 먼저 수정했습니다/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();

    patchReply = null;
    await ui.click(screen.getByRole("button", { name: "최신 내용 다시 보기" }));
    // 넣은 수량은 그대로라 다시 저장할 수 있다.
    const save = await screen.findByRole("button", { name: "입력한 수량 저장 (1)" });
    expect(cell).toHaveValue("4");
    expect(screen.queryByText(/다른 사용자가 먼저 수정했습니다/)).not.toBeInTheDocument();
    await ui.click(save);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toMatchObject({
      version: 4,
      lines: [{ lineId: PLAIN_LINE, countedQuantity: 4 }],
    });
  });

  it("OP1 제출 대화상자의 저장하고 계속이 먼저 고친 사람과 부딪히면 최신 내용을 다시 받아 이어 저장한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    patchReply = () => {
      count = { ...countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]), version: 4 };
      patchReply = () => {
        count = { ...countOf("IN_PROGRESS", [serialLine(2), plainLine(4)]), version: 5 };
        return ok(count);
      };
      return versionConflict();
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "4");
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await ui.click(within(dialog).getByRole("button", { name: "저장하고 계속" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));

    // 넣은 수량은 남아 있어 다시 저장할 수 있고, 이번에는 받은 version 4로 보낸다.
    await ui.click(await within(dialog).findByRole("button", { name: "저장하고 계속" }));
    expect(await within(dialog).findByText(/차이가 있는 품목이 1개 있습니다/)).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toMatchObject({
      version: 4,
      lines: [{ lineId: PLAIN_LINE, countedQuantity: 4 }],
    });
  });

  it("OP1 저장하고 계속을 누르고 제출 대화상자를 닫은 뒤 표에 넣은 수량은 저장이 끝나도 남는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5), secondLine()]);
    const reply = gate();
    server.use(
      http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
        await record("line", request);
        await reply.opened;
        count = countOf("IN_PROGRESS", [plainLine(4), secondLine()]);
        return ok(count);
      }),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const first = await screen.findByLabelText("02000001 A-01 실물 수량");
    const second = screen.getByLabelText("02000002 A-01 실물 수량");
    await ui.clear(first);
    await ui.type(first, "4");
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await ui.click(within(dialog).getByRole("button", { name: "저장하고 계속" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 응답 전에 대화상자를 닫고 다른 품목을 넣는다.
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await outlastExit();
    await ui.type(second, "7");
    reply.release();

    // 보낸 4는 저장된 값이 되고, 닫은 뒤 넣은 7은 저장하지 않은 수량으로 남는다.
    expect(await screen.findByRole("button", { name: "차이 1" })).toBeInTheDocument();
    await outlastExit();
    expect(first).toHaveValue("4");
    expect(second).toHaveValue("7");
    expect(screen.getByRole("button", { name: "입력한 수량 저장 (1)" })).toBeInTheDocument();
  });

  it("OP1 품목 대화상자를 저장 중에 닫고 다른 품목을 열어도, 저장이 끝나면 표의 초안을 버린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    const reply = gate();
    server.use(
      http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
        await record("line", request);
        await reply.opened;
        count = countOf("IN_PROGRESS", [serialLine(2), plainLine(6)]);
        return ok(count);
      }),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "3");
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 응답 전에 닫고 다른 품목을 열면 앞 대화상자는 없어진다.
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await ui.click(await screen.findByRole("button", { name: "01230850 A-01 입력" }));
    const other = await screen.findByRole("dialog", { name: /01230850/ });
    reply.release();

    // 저장한 6이 보이고, 남은 초안 3이 6을 덮지 않는다.
    await waitFor(() => expect(cell).toHaveValue("6"));
    await ui.click(within(other).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();
  });

  it("OP1 품목 대화상자를 저장 중에 닫고 표에서 다시 고친 수량은 저장이 끝나도 남는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    const reply = gate();
    server.use(
      http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
        await record("line", request);
        await reply.opened;
        count = countOf("IN_PROGRESS", [serialLine(2), plainLine(6)]);
        return ok(count);
      }),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    // 표의 초안 없이 연다.
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "6");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 응답 전에 닫고 표에서 8로 고친다.
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await outlastExit();
    await ui.clear(cell);
    await ui.type(cell, "8");
    reply.release();

    // 저장한 6이 반영되어도, 닫은 뒤 넣은 8은 저장하지 않은 수량으로 남는다.
    expect(await screen.findByRole("button", { name: "차이 1" })).toBeInTheDocument();
    await outlastExit();
    expect(cell).toHaveValue("8");
    expect(screen.getByRole("button", { name: "입력한 수량 저장 (1)" })).toBeInTheDocument();
  });

  it("OP1 숫자가 아닌 칸이 지금 보기에 숨어 있으면 저장할 때 전체로 바꾸고 그 품목을 알려 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine(5)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "1a");
    // 랙은 세었고 차이가 없어 안 셈 보기에 없다.
    await ui.click(screen.getByRole("button", { name: /^안 셈/ }));
    expect(screen.queryByLabelText("02000001 A-01 실물 수량")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));

    expect(
      await screen.findByText("숫자가 아닌 칸이 있어 저장할 수 없습니다: 02000001 A-01"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^전체/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("02000001 A-01 실물 수량")).toHaveValue("1a");
    expect(sent).toHaveLength(0);

    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(
      within(dialog).getByText(/숫자가 아닌 칸이 있어 표에서 고쳐야 합니다: 02000001 A-01/),
    ).toBeInTheDocument();
  });

  it("OP1 저장을 막은 칸을 고친 뒤에는 칸을 지워 다시 넣어도 알림이 뜨지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5), secondLine(4)]);
    patchReply = () => {
      count = countOf("IN_PROGRESS", [plainLine(7), secondLine(3)]);
      return ok(count);
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const first = await screen.findByLabelText("02000001 A-01 실물 수량");
    const second = screen.getByLabelText("02000002 A-01 실물 수량");
    const blocked = /숫자가 아닌 칸이 있어 저장할 수 없습니다/;
    await ui.clear(first);
    await ui.type(first, "x");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    expect(await screen.findByText(blocked)).toBeInTheDocument();

    // 막은 칸을 고치면 알림이 사라지고, 다른 칸을 지워 새로 넣는 동안에는 뜨지 않는다.
    await ui.clear(first);
    await ui.type(first, "7");
    expect(screen.queryByText(blocked)).not.toBeInTheDocument();
    await ui.clear(second);
    expect(screen.queryByText(blocked)).not.toBeInTheDocument();
    await ui.type(second, "3");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (2)" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument(),
    );

    // 저장한 뒤 같은 칸을 지워 다시 넣을 때도 뜨지 않는다.
    await ui.clear(first);
    expect(screen.queryByText(blocked)).not.toBeInTheDocument();
  });

  it("FD5 품목 대화상자는 연 때의 수량과 비교한다: 고치지 않았으면 Esc로 닫히고, 고쳤으면 닫히지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(2), plainLine(5)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "7");
    // 표의 초안 7로 열고 아무것도 고치지 않았으면 Esc로 닫힌다. 초안은 표에 그대로 있다.
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/실물 수량/)).toHaveValue("7");
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(cell).toHaveValue("7");

    // 저장된 값 5로 고치면 넣은 것이 있으니 Esc로 닫히지 않는다.
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    await ui.keyboard("{Escape}");
    await outlastExit();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(quantity).toHaveValue("5");
  });

  it("FD5 품목 추가는 수량·상태·소유만 바꿔도 Esc로 닫히지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5)]);
    server.use(http.get("*/api/v1/partner", () => page([])));
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const name = "장부에 없던 품목 추가";

    async function openAdd() {
      await ui.click(await screen.findByRole("button", { name: "품목 추가" }));
      return screen.findByRole("dialog", { name });
    }
    async function pick(dialog: HTMLElement, label: RegExp, option: string) {
      await ui.click(within(dialog).getByRole("combobox", { name: label }));
      await ui.click(await screen.findByRole("option", { name: option }));
      // 고르기 목록이 다 닫혀야 Esc가 대화상자로 간다.
      await waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());
    }
    async function expectEscapeKeeps(dialog: HTMLElement) {
      await ui.keyboard("{Escape}");
      await outlastExit();
      expect(screen.getByRole("dialog", { name })).toBeInTheDocument();
      await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }

    let dialog = await openAdd();
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "12");
    await expectEscapeKeeps(dialog);

    dialog = await openAdd();
    await pick(dialog, /^상태/, "불량");
    await expectEscapeKeeps(dialog);

    dialog = await openAdd();
    await pick(dialog, /^소유/, "타사");
    await expectEscapeKeeps(dialog);
  });

  it("FD5 사유를 넣은 대화상자는 바깥을 누르거나 Esc를 눌러도 닫히지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("REVIEW", [plainLine(4)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    // 넣은 것이 없으면 Esc로 닫힌다.
    await ui.click(await screen.findByRole("button", { name: "실사 취소" }));
    await screen.findByRole("dialog", { name: "실사 취소" });
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "실사 취소" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 취소" });
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "범위 잘못 잡음");
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다. 그보다 오래 기다려야 잘못 닫힌 것이 드러난다.
    await ui.keyboard("{Escape}");
    await outlastExit();
    expect(screen.getByRole("dialog", { name: "실사 취소" })).toBeInTheDocument();
    await ui.click(document.querySelector(".MuiBackdrop-root")!);
    await outlastExit();
    expect(screen.getByRole("dialog", { name: "실사 취소" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/취소 사유/)).toHaveValue("범위 잘못 잡음");
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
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
