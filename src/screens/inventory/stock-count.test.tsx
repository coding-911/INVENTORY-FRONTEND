import { focusManager, onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  serverMessage,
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
  HttpResponse.json({ status: 400, code, message: serverMessage(code), data }, { status: 400 });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });
const versionConflict = () =>
  HttpResponse.json(
    {
      status: 409,
      code: "VERSION_CONFLICT",
      message: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
      data: null,
    },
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
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});
afterAll(() => server.close());

interface Entry {
  lineId?: string;
  countedQuantity: number;
  recounted?: boolean;
  note?: string;
  serials?: string[];
}
/** 실사에 수량을 저장하고 version을 1 올린다. 다른 사람의 저장도 이것으로 흉내 낸다. */
function saveLines(entries: Entry[]) {
  const lines = (count.lines as (Record<string, unknown> & { bookQuantity: number })[]).map((l) => {
    const entry = entries.find((e) => e.lineId === l.id);
    if (!entry) return l;
    return {
      ...l,
      countedQuantity: entry.countedQuantity,
      difference: entry.countedQuantity - l.bookQuantity,
      recounted: entry.recounted ?? false,
      note: entry.note,
      serials: (entry.serials ?? [])
        .filter(Boolean)
        .map((serialNo) => ({ serialNo, result: "UNEXPECTED" })),
    };
  });
  count = { ...count, lines, version: (count.version as number) + 1 };
}
/** 실사 중 예외 처리로 랙이 book개가 됐다. 서버는 장부를 고치고 그 제품의 센 수량을 비우며 version을 올린다. */
function moveStock(book: number) {
  const lines = (count.lines as Record<string, unknown>[]).map((l) =>
    l.id === PLAIN_LINE
      ? { ...l, bookQuantity: book, countedQuantity: null, difference: null, recounted: false }
      : l,
  );
  count = { ...count, lines, version: (count.version as number) + 1 };
}
/**
 * 서버처럼 받은 version이 지금과 다르면 막고, 같으면 저장한 뒤 실사를 다시 읽어 답한다. reply를 주면 저장한 뒤 그때까지
 * 답하지 않는다.
 */
function checkVersions(reply: Promise<void> = Promise.resolve()) {
  server.use(
    http.patch("*/api/v1/inventory/stock-count/:id/line", async ({ request }) => {
      await record("line", request);
      const body = sent.at(-1)!.body as { version: number; lines: Entry[] };
      if (body.version !== count.version) return versionConflict();
      saveLines(body.lines);
      await reply;
      return ok(count);
    }),
    ...["submit", "cancel", "start"].map((action) =>
      http.post(`*/api/v1/inventory/stock-count/:id/${action}`, async ({ request }) => {
        await record(action, request);
        const { version } = sent.at(-1)!.body as { version: number };
        if (version !== count.version) return versionConflict();
        const status = { submit: "REVIEW", cancel: "CANCELLED", start: "IN_PROGRESS" }[action];
        count = { ...count, status, version: version + 1 };
        return ok(action === "submit" ? { stockCount: count, reviewRequestId: REVIEW } : count);
      }),
    ),
  );
}
/** 다른 탭에 갔다 온다. 실사를 자동으로 다시 받는다. */
const comeBack = () =>
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
const RELOAD = { name: "최신 내용 다시 보기" };
const STALE = /^최신 내용을 불러오지 못했습니다/;
const versionsSent = () => sent.map((s) => (s.body as { version: number }).version);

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

  it("주소의 위치를 접힌 칸을 펼쳐 이름으로 보이고, 제품을 고르면 주소에 담는다", async () => {
    server.use(
      http.get("*/api/v1/product/:id", () => ok(UPS)),
      http.get("*/api/v1/warehouse/location/:id", () => ok(A01)),
    );
    const ui = userEvent.setup();
    const router = open(`/stock/count?locationId=${A01.id}`);
    await screen.findByRole("table", { name: "실사 목록" });
    expect(screen.getByRole("button", { name: "조건 더 보기 (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "위치" })).toHaveValue("A-01 1층 선반"),
    );
    expect(urls[0]!.searchParams.get("locationId")).toBe(A01.id);
    expect(screen.queryByText(/조건 적용 중/)).not.toBeInTheDocument();
    await choose(ui, "제품", /UPS 3kVA/);
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get("productId")).toBe(UPS.id),
    );
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("productId")).toBe(UPS.id));
    expect(screen.getByRole("button", { name: "조건 더 보기 (2)" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("01230850 UPS 3kVA");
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

  it("실사 준비를 보내는 동안에는 닫을 수 없고, 응답을 못 받으면 닫을 때 목록을 다시 읽는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const reply = gate();
    server.use(
      http.post("*/api/v1/inventory/stock-count", async () => {
        await reply.opened;
        return HttpResponse.error();
      }),
    );
    open("/stock/count");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 준비" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 준비" });
    await choose(ui, "위치", /^A-01/);
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "취소" })).toBeDisabled(),
    );
    reply.release();
    expect(
      await within(dialog).findByText(/다시 보내기 전에 결과를 확인해 주세요/),
    ).toBeInTheDocument();
    expect(urls).toHaveLength(1);
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(urls).toHaveLength(2));
  });

  it("서버가 짚은 오류는 그 칸 옆에 보이고, 붙일 칸이 없는 것만 알림에 우리말 이름으로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.post("*/api/v1/inventory/stock-count", () =>
        fail("VALIDATION_FAILED", {
          errors: [
            { field: "scopes[0].locationId", code: "INACTIVE", message: "사용 중지된 위치입니다" },
            { field: "scopes[0].categoryId", code: "INVALID", message: "품목군이 맞지 않습니다" },
            { field: "assigneeId", code: "INVALID", message: "담당자가 될 수 없는 계정입니다" },
            { field: "note", code: "SIZE", message: "메모가 너무 깁니다" },
          ],
        }),
      ),
    );
    open("/stock/count");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "실사 준비" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 준비" });
    const location = within(dialog).getByRole("combobox", { name: "위치" });
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));
    await waitFor(() => expect(location).toHaveFocus());
    await choose(ui, "위치", /^A-01/);
    await ui.click(within(dialog).getByRole("button", { name: "준비" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("범위 1번 줄: 품목군이 맞지 않습니다");
    expect(alert).not.toHaveTextContent("사용 중지된 위치입니다");
    expect(location).toHaveAccessibleDescription("사용 중지된 위치입니다");
    expect(within(dialog).getByRole("combobox", { name: "담당자" })).toHaveAccessibleDescription(
      "담당자가 될 수 없는 계정입니다",
    );
    expect(within(dialog).getByRole("textbox", { name: "메모" })).toHaveAccessibleDescription(
      "메모가 너무 깁니다",
    );
  });

  it("조건을 지우면 실사 번호 칸도 비운다", async () => {
    const router = open("/stock/count?countNo=SC-1&sort=status,asc");
    const field = await screen.findByRole("textbox", { name: "실사 번호" });
    await userEvent.setup().click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(field).toHaveValue("");
    await waitFor(() => expect(router.state.location.search).toBe("?sort=status%2Casc"));
  });
});

describe("S-81 실사 상세", () => {
  it("세는 동안 장부를 숨긴 응답이면 장부·차이 열과 차이 보기를 빼고 넣은 시리얼만 보인다(OP2)", async () => {
    me = withPermissions("STOCK_OPERATE");
    const hide = (l: Record<string, unknown>) => ({ ...l, bookQuantity: null, difference: null });
    count = {
      ...countOf("IN_PROGRESS", [hide(serialLine(1, [{ serialNo: "SN-1" }])), hide(plainLine(4))]),
      bookHidden: true,
    };
    open(`/stock/count/${ID}`);
    const table = await screen.findByRole("table", { name: "실사 품목" });
    expect(
      screen.getByText(/세는 동안에는 장부 수량과 차이를 보이지 않습니다/),
    ).toBeInTheDocument();
    const head = within(table)
      .getAllByRole("columnheader")
      .map((c) => c.textContent);
    expect(head).not.toContain("장부");
    expect(head).not.toContain("차이");
    expect(screen.queryByRole("button", { name: /^차이/ })).not.toBeInTheDocument();
    const ui = userEvent.setup();
    await ui.click(within(table).getByRole("button", { name: /시리얼 대조/ }));
    const serials = await screen.findByRole("table", { name: /시리얼 대조 결과/ });
    expect(within(serials).getByText("SN-1")).toBeInTheDocument();
    expect(within(serials).getAllByRole("cell")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "실사표 인쇄(새 탭)" })).toHaveAttribute(
      "href",
      `/print/stock-count/${ID}`,
    );
  });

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

  it("저장은 표 아래 화면 아래쪽에 붙은 막대에 있고, 바뀐 줄이 있을 때만 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine()]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    expect(screen.queryByRole("region", { name: "수량 저장" })).not.toBeInTheDocument();
    await ui.type(cell, "4");
    const bar = screen.getByRole("region", { name: "수량 저장" });
    expect(bar).toHaveStyle({ position: "sticky", bottom: "0px" });
    const save = within(bar).getByRole("button", { name: "입력한 수량 저장 (1)" });
    // 표 위에는 저장 버튼이 없다.
    expect(screen.getAllByRole("button", { name: /입력한 수량 저장/ })).toEqual([save]);
    const table = screen.getByRole("table", { name: "실사 품목" });
    expect(table.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await ui.clear(cell);
    expect(screen.queryByRole("region", { name: "수량 저장" })).not.toBeInTheDocument();
  });

  it("저장 막대가 나타나거나 Tab으로 다음 수량 칸에 가면 그 칸을 막대 위로 올린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(), secondLine()]);
    const shown: Element[] = [];
    // jsdom에는 scrollIntoView가 없다.
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    try {
      open(`/stock/count/${ID}`);
      const ui = userEvent.setup();
      const first = await screen.findByLabelText("02000001 A-01 실물 수량");
      const second = screen.getByLabelText("02000002 A-01 실물 수량");
      await ui.click(first);
      shown.length = 0;
      await ui.keyboard("4");
      // 막대가 나타나면 넣고 있던 칸을 막대 높이만큼 띄워 올린다.
      const box = screen.getByRole("region", { name: "수량 저장" }).parentElement!;
      expect(box).toContainElement(screen.getByRole("table", { name: "실사 품목" }));
      expect(box.style.getPropertyValue("--save-bar")).toBe("0px");
      expect(shown).toEqual([first.closest("td")]);

      shown.length = 0;
      // 다음 줄의 수량 칸은 "입력" 버튼 다음이다.
      await ui.tab();
      await ui.tab();
      expect(second).toHaveFocus();
      expect(shown).toEqual([second.closest("td")]);

      await ui.clear(second);
      await ui.clear(first);
      expect(screen.queryByRole("region", { name: "수량 저장" })).not.toBeInTheDocument();
      expect(box.style.getPropertyValue("--save-bar")).toBe("");
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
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
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await ui.type(quantity, "880123456");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(quantity).toHaveAccessibleDescription(
      "시리얼 제품은 한 번에 10,000대까지 넣을 수 있습니다",
    );
    expect(sent).toHaveLength(0);
    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.type(within(dialog).getByLabelText("시리얼 (한 줄에 하나)"), "SN-1\nSN-2");
    expect(within(dialog).getByText("시리얼 2 / 수량 3 · 1대는 미확인")).toBeInTheDocument();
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

  it("품목 입력에서 같은 시리얼을 두 번 넣으면 보내지 않고 시리얼 칸으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine()]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const serials = within(dialog).getByLabelText("시리얼 (한 줄에 하나)");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "2");
    await ui.type(serials, "SN-1\nSN-1");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(serials).toHaveFocus());
    expect(serials).toHaveAccessibleDescription("두 번 넣은 시리얼이 있습니다: SN-1");
    expect(sent).toHaveLength(0);
  });

  it("품목 추가에서 꼭 넣을 칸이 비었으면 첫 칸으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "품목 추가" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "추가" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "제품" })).toHaveFocus(),
    );
    expect(sent).toHaveLength(0);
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

  it("U5-10 세기 전 시리얼 품목은 대조 결과 대신 '세기 전'이고 차이로 세지 않는다", async () => {
    count = countOf("IN_PROGRESS", [
      serialLine(undefined, [
        {
          serialNo: "SN-1",
          equipmentId: "0195f0b2-0000-7000-8000-00000000e001",
          result: "MISSING",
        },
        {
          serialNo: "SN-0",
          equipmentId: "0195f0b2-0000-7000-8000-00000000e002",
          result: "MISSING",
        },
      ]),
      plainLine(5),
    ]);
    open(`/stock/count/${ID}`);
    const table = await screen.findByRole("table", { name: "실사 품목" });
    expect(within(table).getByText("세기 전")).toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "01230850 A-01 시리얼 대조" }),
    ).not.toBeInTheDocument();
    expect(within(table).queryByText(/어긋남/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "미입력 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "차이 0" })).toBeInTheDocument();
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
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "승인자" })).toHaveFocus(),
    );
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

  it("OP2 장부를 숨긴 실사는 차이를 알 수 없으므로 승인자를 골라 낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = {
      ...countOf("IN_PROGRESS", [{ ...plainLine(4), bookQuantity: null, difference: null }]),
      bookHidden: true,
    };
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(dialog).queryByText(/차이가 없습니다/)).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    expect(await within(dialog).findByText("승인자를 골라 주세요")).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await choose(ui, "승인자", /박승인/);
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    await waitFor(() =>
      expect(sent[0]).toMatchObject({ path: "submit", body: { reviewerId: APPROVERS[1]!.id } }),
    );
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

  it("OP1 다른 실사로 옮기면 저장하지 않은 수량이 있다고 묻고, 앞 실사의 초안을 들고 가지 않는다", async () => {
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
    await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
    expect(await screen.findByText(/SC-20261207-000002/)).toBeInTheDocument();
    // 묻는 창이 다 닫혀야 뒤의 버튼을 찾을 수 있다.
    const submitButton = await screen.findByRole("button", { name: "제출" });
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();
    await ui.click(submitButton);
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

  it("OP1 표 저장의 칸 오류는 그 뒤에 다른 품목을 고쳐도 보낸 품목을 가리키고, 저장한 뒤에는 묻지 않고 나간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5), secondLine(4)]);
    patchReply = () =>
      fail("VALIDATION_FAILED", {
        errors: [{ field: "lines[0].countedQuantity", code: "MAX", message: "너무 큰 수량입니다" }],
      });
    const router = open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("02000002 A-01 실물 수량"), "0");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    const error = "02000002 A-01: 너무 큰 수량입니다";
    expect(await screen.findByText(error)).toBeInTheDocument();
    await ui.type(screen.getByLabelText("02000001 A-01 실물 수량"), "0");
    expect(screen.getByText(error)).toBeInTheDocument();

    patchReply = () => {
      count = countOf("IN_PROGRESS", [plainLine(50), secondLine(40)]);
      return ok(count);
    };
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (2)" }));
    expect(await screen.findByText("실사 품목 2개를 저장했습니다")).toBeInTheDocument();
    await act(() => router.navigate("/stock/count"));
    expect(await screen.findByRole("table", { name: "실사 목록" })).toBeInTheDocument();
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
    // 저장 버튼이 있던 막대의 같은 자리다.
    await ui.click(
      within(screen.getByRole("region", { name: "수량 저장" })).getByRole("button", {
        name: "최신 내용 다시 보기",
      }),
    );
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

  it("OP1 수량 칸에 바코드 같은 큰 수를 넣으면 보내지 않고 그 칸에 까닭을 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(5), secondLine(4)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000002 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "8801234567890");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    expect(
      await screen.findByText("수량을 잘못 넣은 칸이 있어 저장할 수 없습니다: 02000002 A-01"),
    ).toBeInTheDocument();
    await waitFor(() => expect(cell).toHaveFocus());
    expect(cell).toBeInvalid();
    expect(cell).toHaveAccessibleDescription("수량이 너무 큽니다. 다시 확인해 주세요");

    // 제출 대화상자의 "저장하고 계속"으로도 보내지 않는다.
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(within(dialog).getByText(/표에서 고쳐야 합니다: 02000002 A-01/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "저장하고 계속" })).not.toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it("OP1 숫자가 아닌 칸이 지금 보기에 숨어 있으면 저장할 때 전체로 바꾸고 그 품목을 알려 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [serialLine(), plainLine(5)]);
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const cell = await screen.findByLabelText("02000001 A-01 실물 수량");
    await ui.clear(cell);
    await ui.type(cell, "1a");
    // 랙은 세었고 차이가 없어 미입력 보기에 없다.
    await ui.click(screen.getByRole("button", { name: /^미입력/ }));
    expect(screen.queryByLabelText("02000001 A-01 실물 수량")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));

    expect(
      await screen.findByText("수량을 잘못 넣은 칸이 있어 저장할 수 없습니다: 02000001 A-01"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^전체/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("02000001 A-01 실물 수량")).toHaveValue("1a");
    await waitFor(() => expect(screen.getByLabelText("02000001 A-01 실물 수량")).toHaveFocus());
    expect(sent).toHaveLength(0);

    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    expect(
      within(dialog).getByText(/수량을 잘못 넣은 칸이 있어 표에서 고쳐야 합니다: 02000001 A-01/),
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
    const blocked = /수량을 잘못 넣은 칸이 있어 저장할 수 없습니다/;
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
      await ui.click(within(dialog).getByRole("button", { name: "취소" }));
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
    await waitFor(() => expect(within(dialog).getByLabelText(/취소 사유/)).toHaveFocus());
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "범위 잘못 잡음");
    await ui.click(within(dialog).getByRole("button", { name: "실사 취소" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 3, reason: "범위 잘못 잡음" });
    expect(await screen.findByText("취소")).toBeInTheDocument();
  });
});

describe("S-81 여럿이 함께 세는 실사", () => {
  const cellName = "02000001 A-01 실물 수량";
  const secondName = "02000002 A-01 실물 수량";

  async function start(...lines: unknown[]) {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", lines);
    open(`/stock/count/${ID}`);
    await screen.findByRole("table", { name: "실사 품목" });
    return userEvent.setup();
  }
  async function fill(ui: ReturnType<typeof userEvent.setup>, cell: HTMLElement, value: string) {
    await ui.clear(cell);
    await ui.type(cell, value);
  }

  it("품목 입력을 열고 닫은 뒤에도 제출·실사 취소·품목 추가 대화상자가 닫힌다", async () => {
    const ui = await start(plainLine(5));
    for (const [name, close] of [
      ["실사 취소", "닫기"],
      ["품목 추가", "취소"],
      ["제출", "제출"],
    ]) {
      await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
      await ui.click(
        within(await screen.findByRole("dialog")).getByRole("button", { name: "취소" }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await ui.click(screen.getByRole("button", { name }));
      const dialog = await screen.findByRole("dialog");
      await ui.click(within(dialog).getByRole("button", { name: close }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    expect(await screen.findByText(/승인 요청을 보냈습니다/)).toBeInTheDocument();
  });

  it("차이가 없으면 부호 없이 0으로 보인다", async () => {
    await start(plainLine(5));
    const table = screen.getByRole("table", { name: "실사 품목" });
    expect(within(table).getByText("0")).toBeInTheDocument();
    expect(within(table).queryByText("−0")).not.toBeInTheDocument();
  });

  it("같은 품목을 다른 사람이 저장했으면 다시 본 뒤 저장된 값을 보이고, 그다음에만 덮을 수 있다", async () => {
    const ui = await start(plainLine(5), secondLine());
    checkVersions();
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "1");
    await ui.type(screen.getByLabelText(secondName), "2");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (2)" }));
    await ui.click(await screen.findByRole("button", RELOAD));

    // 바뀐 품목에만 저장된 값을 보이고, 넣은 값은 그대로 둔다. 저장된 값으로 센 차이(−1)는 보이지 않는다.
    expect(await screen.findByText("저장된 값 4 · 다른 사람이 저장")).toBeInTheDocument();
    expect(screen.getAllByText(/다른 사람이 저장/)).toHaveLength(1);
    expect(cell).toHaveValue("1");
    expect(screen.queryByText("−1")).not.toBeInTheDocument();
    expect(count.version).toBe(4);

    await ui.click(await screen.findByRole("button", { name: "입력한 수량 저장 (2)" }));
    await waitFor(() => expect(count.version).toBe(5));
    expect(versionsSent()).toEqual([3, 4]);
    await waitFor(() => expect(screen.queryByText(/다른 사람이 저장/)).not.toBeInTheDocument());
    expect(cell).toHaveValue("1");
    expect(screen.getByText("−4")).toBeInTheDocument();
  });

  it("다른 탭에 갔다 와도 표의 저장은 넣기 시작한 때의 version으로 나가 충돌로 알려진다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "1");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    comeBack();
    expect(await screen.findByText("저장된 값 4 · 다른 사람이 저장")).toBeInTheDocument();
    expect(cell).toHaveValue("1");

    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    expect(await screen.findByText(/다른 사용자가 먼저 수정했습니다/)).toBeInTheDocument();
    expect(sent[0]!.body).toMatchObject({ version: 3 });
    expect(count.version).toBe(4);

    // 저장된 값으로 고치면 저장할 것이 없다.
    await ui.click(screen.getByRole("button", RELOAD));
    await fill(ui, cell, "4");
    expect(screen.queryByText(/다른 사람이 저장/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument();
  });

  it("넣었다가 저장된 값으로 되돌린 칸은 다른 사람이 저장한 값을 그대로 보인다", async () => {
    const ui = await start(plainLine(5), secondLine());
    checkVersions();
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "1");
    await fill(ui, cell, "5");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    comeBack();
    await waitFor(() => expect(cell).toHaveValue("4"));
    expect(screen.queryByText(/다른 사람이 저장/)).not.toBeInTheDocument();

    // 새로 넣기 시작한 값은 지금 version으로 나가 충돌하지 않는다.
    await ui.type(screen.getByLabelText(secondName), "7");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(count.version).toBe(5));
    expect(sent[0]!.body).toMatchObject({ version: 4 });
  });

  it("품목 대화상자는 연 때의 version으로 저장하고, 충돌하면 넣은 값을 둔 채 저장된 내용을 보인다", async () => {
    const ui = await start(serialLine(), plainLine(5));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "01230850 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    const serials = within(dialog).getByLabelText("시리얼 (한 줄에 하나)");
    await ui.type(quantity, "1");
    await ui.type(serials, "SN-1");
    saveLines([
      {
        lineId: SERIAL_LINE,
        countedQuantity: 2,
        recounted: true,
        note: "동료 메모",
        serials: ["SN-8", "SN-9"],
      },
    ]);
    comeBack();
    const others = /저장된 값 2 · 시리얼 SN-8, SN-9 · 다시 셈 · 메모 동료 메모/;
    expect(await within(dialog).findByText(others)).toBeInTheDocument();

    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    const reload = await within(dialog).findByRole("button", RELOAD);
    expect(within(dialog).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(sent[0]!.body).toMatchObject({ version: 3 });
    expect(count.version).toBe(4);
    await ui.click(reload);
    const save = await within(dialog).findByRole("button", { name: "저장" });
    expect(quantity).toHaveValue("1");
    expect(serials).toHaveValue("SN-1");
    expect(within(dialog).getByText(others)).toBeInTheDocument();

    await ui.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent[1]!.body).toMatchObject({
      version: 4,
      lines: [{ lineId: SERIAL_LINE, countedQuantity: 1, serials: ["SN-1"] }],
    });
  });

  it("다른 품목이 바뀌어 품목 대화상자가 충돌하면 저장된 내용 안내 없이 다시 저장할 수 있다", async () => {
    const ui = await start(serialLine(), plainLine(5));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "01230850 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "2");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    const save = await within(dialog).findByRole("button", { name: "저장" });
    expect(within(dialog).queryByText(/다른 사람이 이 품목을 저장했습니다/)).toBeNull();
    await ui.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent[1]!.body).toMatchObject({ version: 4 });
  });

  it("표의 초안으로 연 품목 대화상자는 그 초안을 넣기 시작한 때를 기준으로 한다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    await fill(ui, screen.getByLabelText(cellName), "1");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4, note: "뒤쪽 선반" }]);
    comeBack();
    await screen.findByText("저장된 값 4 · 다른 사람이 저장");
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/저장된 값 4 · 메모 뒤쪽 선반/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByRole("button", RELOAD)).toBeInTheDocument();
    expect(sent[0]!.body).toMatchObject({ version: 3 });
  });

  it("내가 품목 대화상자로 저장한 것은 표의 초안과 부딪히지 않는다", async () => {
    const ui = await start(plainLine(5), secondLine());
    checkVersions();
    await fill(ui, screen.getByLabelText(cellName), "4");
    await ui.click(screen.getByRole("button", { name: "02000002 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "7");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(count.version).toBe(5));
    expect(versionsSent()).toEqual([3, 4]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /입력한 수량 저장/ })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/다른 사용자가 먼저 수정했습니다/)).not.toBeInTheDocument();
  });

  it("표를 저장하는 동안 다시 고친 칸과 연 품목 대화상자는 내 저장을 다른 사람의 저장으로 보지 않는다", async () => {
    const ui = await start(plainLine(5), secondLine());
    const reply = gate();
    checkVersions(reply.opened);
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 저장된 값(5)과 같게 다시 고친 것도 저장이 끝나면 저장하지 않은 값이다.
    await fill(ui, cell, "5");
    await ui.click(screen.getByRole("button", { name: "02000002 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "7");
    reply.release();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "입력한 수량 저장 (1)", hidden: true }),
      ).toBeEnabled(),
    );
    expect(cell).toHaveValue("5");
    expect(screen.queryByText(/다른 사람이 저장/)).not.toBeInTheDocument();

    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(versionsSent()).toEqual([3, 4, 5]);
    await waitFor(() => expect(count.version).toBe(6));
  });

  it("제출 대화상자의 저장하고 계속도 충돌 뒤 다른 사람이 저장한 값을 보인다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    await fill(ui, screen.getByLabelText(cellName), "1");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await ui.click(within(dialog).getByRole("button", { name: "저장하고 계속" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    expect(
      await within(dialog).findByText(/02000001 A-01 저장된 값 4, 넣은 값 1/),
    ).toBeInTheDocument();
    await ui.click(await within(dialog).findByRole("button", { name: "저장하고 계속" }));
    expect(await within(dialog).findByText(/차이가 있는 품목이 1개 있습니다/)).toBeInTheDocument();
    expect(count.version).toBe(5);
  });

  it("제출이 충돌하면 고른 승인자를 둔 채 최신 내용을 다시 받아 낼 수 있다", async () => {
    const ui = await start(plainLine(4), secondLine(5));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await choose(ui, "승인자", /박승인/);
    saveLines([{ lineId: SECOND_LINE, countedQuantity: 3 }]);
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    expect(await within(dialog).findByText(/차이가 있는 품목이 2개 있습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "승인자" })).toHaveValue("박승인");
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    expect(await screen.findByText(/승인 요청을 보냈습니다/)).toBeInTheDocument();
    expect(sent[1]!.body).toEqual({ version: 4, reviewerId: APPROVERS[1]!.id });
  });

  it("제출 안내는 반려되어 실사가 바뀌면 내린다", async () => {
    const ui = await start(plainLine(4));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await choose(ui, "승인자", /박승인/);
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));
    expect(await screen.findByText(/승인 요청을 보냈습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    count = { ...count, status: "IN_PROGRESS", version: (count.version as number) + 1 };
    comeBack();
    expect(await screen.findByRole("button", { name: "제출" })).toBeInTheDocument();
    expect(screen.queryByText(/승인 요청을 보냈습니다/)).not.toBeInTheDocument();
  });

  it("실사 취소가 충돌하면 넣은 사유를 둔 채 다시 보낼 수 있고, 이미 취소됐으면 닫는다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "실사 취소" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 취소" });
    const reason = within(dialog).getByLabelText(/취소 사유/);
    await ui.type(reason, "범위 잘못 잡음");
    saveLines([]);
    await ui.click(within(dialog).getByRole("button", { name: "실사 취소" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    const again = await within(dialog).findByRole("button", { name: "실사 취소" });
    expect(reason).toHaveValue("범위 잘못 잡음");

    count = { ...count, status: "CANCELLED", version: 5 };
    await ui.click(again);
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "실사 취소" })).not.toBeInTheDocument();
  });

  it.each([
    { button: "실사 시작", confirm: "시작", before: "PREPARED", after: "IN_PROGRESS" },
    { button: "제출", confirm: "제출", before: "IN_PROGRESS", after: "REVIEW" },
  ])(
    "$confirm: 다른 사람이 먼저 했으면 최신 내용 다시 보기를 눌러 대화상자를 닫고 지금 상태를 본다",
    async ({ button, confirm, before, after }) => {
      me = withPermissions("STOCK_OPERATE");
      count = countOf(before, [plainLine(5)]);
      checkVersions();
      open(`/stock/count/${ID}`);
      const ui = userEvent.setup();
      await ui.click(await screen.findByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog");
      count = { ...count, status: after, version: 4 };
      await ui.click(within(dialog).getByRole("button", { name: confirm }));
      await ui.click(await within(dialog).findByRole("button", RELOAD));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.queryByRole("button", { name: button })).not.toBeInTheDocument();
      expect(sent).toHaveLength(1);
    },
  );

  /** 값을 넣는 대화상자의 닫는 버튼은 "취소"다. 확인·사유를 받는 것은 "닫기"다. */
  const closeName = (confirm: string) => (["저장", "추가"].includes(confirm) ? "취소" : "닫기");

  /** 충돌한 대화상자에서 최신 내용 다시 보기를 누르고 답이 오기 전에 닫는다. 답은 돌려주는 release로 준다. */
  async function closeWhileReading(
    ui: ReturnType<typeof userEvent.setup>,
    dialog: HTMLElement,
    close = "닫기",
  ) {
    const reload = await within(dialog).findByRole("button", RELOAD);
    const reply = gate();
    server.use(
      http.get("*/api/v1/inventory/stock-count/:id", async () => {
        await reply.opened;
        return ok(count);
      }),
    );
    await ui.click(reload);
    await ui.click(within(dialog).getByRole("button", { name: close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    return reply.release;
  }

  it.each([
    { button: "실사 시작", confirm: "시작", before: "PREPARED", after: "IN_PROGRESS" },
    { button: "제출", confirm: "제출", before: "IN_PROGRESS", after: "REVIEW" },
  ])(
    "$confirm: 닫은 뒤에 끝난 최신 내용 다시 보기는 그사이 연 대화상자를 닫지 않는다",
    async ({ button, confirm, before, after }) => {
      me = withPermissions("STOCK_OPERATE");
      count = countOf(before, [plainLine(5)]);
      checkVersions();
      open(`/stock/count/${ID}`);
      const ui = userEvent.setup();
      await ui.click(await screen.findByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog");
      count = { ...count, status: after, version: 4 };
      await ui.click(within(dialog).getByRole("button", { name: confirm }));
      const release = await closeWhileReading(ui, dialog);

      await ui.click(screen.getByRole("button", { name: "실사 취소" }));
      const cancel = await screen.findByRole("dialog", { name: "실사 취소" });
      await ui.type(within(cancel).getByLabelText(/취소 사유/), "범위 잘못 잡음");
      release();
      await waitFor(() => expect(screen.queryByText(button)).not.toBeInTheDocument());
      await outlastExit();
      expect(screen.getByRole("dialog", { name: "실사 취소" })).toBeInTheDocument();
      expect(within(cancel).getByLabelText(/취소 사유/)).toHaveValue("범위 잘못 잡음");
    },
  );

  it("닫은 뒤에 끝난 최신 내용 다시 보기는 그사이 연 품목 대화상자의 version을 바꾸지 않는다", async () => {
    const ui = await start(plainLine(5), secondLine(5));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const first = await screen.findByRole("dialog", { name: "02000001 랙 · A-01" });
    saveLines([{ lineId: SECOND_LINE, countedQuantity: 9 }]);
    await ui.click(within(first).getByRole("button", { name: "저장" }));
    const release = await closeWhileReading(ui, first, "취소");

    await ui.click(screen.getByRole("button", { name: "02000002 A-01 입력" }));
    const second = await screen.findByRole("dialog", { name: "02000002 랙 · A-01" });
    await fill(ui, within(second).getByLabelText(/실물 수량/), "4");
    release();
    await within(second).findByText(/다른 사람이 이 품목을 저장했습니다/);
    await ui.click(within(second).getByRole("button", { name: "저장" }));
    expect(await within(second).findByRole("button", RELOAD)).toBeInTheDocument();
    expect(versionsSent()).toEqual([3, 3]);
  });

  it("품목 추가가 충돌하면 넣은 값을 둔 채 다시 추가할 수 있다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    server.use(http.get("*/api/v1/product", () => page([{ ...RACK, serialManaged: false }])));
    await ui.click(screen.getByRole("button", { name: "품목 추가" }));
    const dialog = await screen.findByRole("dialog");
    await choose(ui, "제품", /랙/);
    await choose(ui, "위치", /^A-01/);
    await ui.type(within(dialog).getByLabelText("메모"), "구석에서 찾음");
    saveLines([]);
    await ui.click(within(dialog).getByRole("button", { name: "추가" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    const add = await within(dialog).findByRole("button", { name: "추가" });
    expect(within(dialog).getByLabelText("메모")).toHaveValue("구석에서 찾음");
    await ui.click(add);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent[1]!.body).toMatchObject({
      version: 4,
      lines: [{ productId: RACK.id, note: "구석에서 찾음" }],
    });
  });

  interface DialogCase {
    button: string;
    dialogName: string;
    confirm: string;
    method?: "patch";
    path: string;
    status?: string;
    /** 열기 전에 표에 넣는다. */
    before?: (ui: ReturnType<typeof userEvent.setup>) => Promise<void>;
    fill?: (ui: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => Promise<void>;
  }
  const DIALOGS: DialogCase[] = [
    {
      button: "실사 시작",
      dialogName: "실사 시작",
      confirm: "시작",
      path: "start",
      status: "PREPARED",
    },
    { button: "제출", dialogName: "실사 제출", confirm: "제출", path: "submit" },
    {
      button: "제출",
      dialogName: "실사 제출",
      confirm: "저장하고 계속",
      method: "patch",
      path: "line",
      before: (ui) => fill(ui, screen.getByLabelText(cellName), "4"),
    },
    {
      button: "실사 취소",
      dialogName: "실사 취소",
      confirm: "실사 취소",
      path: "cancel",
      fill: (ui, dialog) => ui.type(within(dialog).getByLabelText(/취소 사유/), "범위 잘못 잡음"),
    },
    {
      button: "02000001 A-01 입력",
      dialogName: "02000001 랙 · A-01",
      confirm: "저장",
      method: "patch",
      path: "line",
    },
    {
      button: "품목 추가",
      dialogName: "장부에 없던 품목 추가",
      confirm: "추가",
      method: "patch",
      path: "line",
      fill: async (ui) => {
        await choose(ui, "제품", /UPS/);
        await choose(ui, "위치", /^A-01/);
      },
    },
  ];
  /** 대화상자를 열어 채우고 보낸다. 서버는 respond로 답한다. */
  async function send(c: DialogCase, respond: () => Response | Promise<Response>) {
    me = withPermissions("STOCK_OPERATE");
    count = countOf(c.status ?? "IN_PROGRESS", [plainLine(5)]);
    server.use(
      http[c.method ?? "post"](`*/api/v1/inventory/stock-count/:id/${c.path}`, () => respond()),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    const button = await screen.findByRole("button", { name: c.button });
    await c.before?.(ui);
    await ui.click(button);
    const dialog = await screen.findByRole("dialog", { name: c.dialogName });
    await c.fill?.(ui, dialog);
    await ui.click(within(dialog).getByRole("button", { name: c.confirm }));
    return { ui, dialog };
  }

  it.each(DIALOGS)(
    "$dialogName($confirm): 보내는 동안에는 닫을 수 없고, 응답을 못 받으면 닫을 때 실사를 다시 읽는다. 연 동안에는 읽지 않는다",
    async (c) => {
      const reply = gate();
      const { ui, dialog } = await send(c, async () => {
        await reply.opened;
        count = { ...count, note: "반영된 실사", version: 4 };
        return HttpResponse.error();
      });
      const close = within(dialog).getByRole("button", { name: closeName(c.confirm) });
      await waitFor(() => expect(close).toBeDisabled());
      reply.release();
      expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByText("반영된 실사")).not.toBeInTheDocument();
      await ui.click(close);
      expect(await screen.findByText("반영된 실사")).toBeInTheDocument();
    },
  );

  it.each(DIALOGS)(
    "$dialogName($confirm): 응답을 못 받으면 처리 이력이 아닌 실사 상세를 새 탭으로 열게 한다",
    async (c) => {
      const { dialog } = await send(c, () => HttpResponse.error());
      expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
      expect(
        within(dialog).getByRole("link", { name: "실사 상세 새 탭으로 열기" }),
      ).toHaveAttribute("href", `/stock/count/${ID}`);
      expect(within(dialog).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    },
  );

  it.each(DIALOGS.filter((c) => c.path === "start" || c.path === "submit"))(
    "$dialogName: 키를 붙여 보낸 응답을 못 받으면 실사 상세에서 반영됐는지 보라고 한다",
    async (c) => {
      const { dialog } = await send(c, () => HttpResponse.error());
      expect(
        await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 실사 상세에서 반영됐는지/),
      ).toBeInTheDocument();
    },
  );

  it.each(DIALOGS)(
    "$dialogName($confirm): 충돌 뒤 최신 내용을 못 읽으면 넣은 값과 오류를 둔 채 알리고, 다시 누르면 읽는다",
    async (c) => {
      const { ui, dialog } = await send(c, versionConflict);
      const reload = await within(dialog).findByRole("button", RELOAD);
      const typed = () =>
        [...dialog.querySelectorAll<HTMLInputElement>("input, textarea")].map((e) => e.value);
      const before = typed();
      let down = true;
      server.use(
        http.get("*/api/v1/inventory/stock-count/:id", () =>
          down ? new HttpResponse(null, { status: 503 }) : ok(count),
        ),
      );
      await ui.click(reload);
      expect(await within(dialog).findByText(STALE)).toBeInTheDocument();
      expect(within(dialog).getByText(/다른 사용자가 먼저 수정했습니다/)).toBeInTheDocument();
      expect(typed()).toEqual(before);

      down = false;
      await ui.click(reload);
      await waitFor(() => expect(screen.queryByRole("button", RELOAD)).not.toBeInTheDocument());
      expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    },
  );

  it("인터넷이 끊겨 최신 내용을 못 읽으면 표에 넣은 값과 오류를 두고, 연결된 뒤 다시 받아 저장한다", async () => {
    const ui = await start(plainLine(5));
    checkVersions();
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "1");
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 4 }]);
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    const reload = await screen.findByRole("button", RELOAD);
    let offline = true;
    server.use(
      http.get("*/api/v1/inventory/stock-count/:id", () =>
        offline ? HttpResponse.error() : ok(count),
      ),
    );
    onlineManager.setOnline(false);
    await ui.click(reload);
    expect(await screen.findByText(STALE)).toBeInTheDocument();
    expect(screen.getByText(/다른 사용자가 먼저 수정했습니다/)).toBeInTheDocument();
    expect(cell).toHaveValue("1");

    offline = false;
    onlineManager.setOnline(true);
    await ui.click(reload);
    expect(await screen.findByText("저장된 값 4 · 다른 사람이 저장")).toBeInTheDocument();
    await ui.click(await screen.findByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(count.version).toBe(5));
    expect(versionsSent()).toEqual([3, 4]);
  });

  it.each([
    { view: "미입력", mine: undefined, theirs: 4 },
    { view: "차이", mine: 4, theirs: 5 },
  ])(
    "$view 보기: 다른 사람이 저장해 보기에서 빠질 품목도 넣은 값이 있으면 남고, 표 위에 이름을 알린다",
    async ({ view, mine, theirs }) => {
      const ui = await start(plainLine(mine), secondLine(5));
      checkVersions();
      await ui.click(screen.getByRole("button", { name: `${view} 1` }));
      expect(screen.queryByLabelText(secondName)).not.toBeInTheDocument();
      await fill(ui, screen.getByLabelText(cellName), "1");
      saveLines([{ lineId: PLAIN_LINE, countedQuantity: theirs }]);
      await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
      await ui.click(await screen.findByRole("button", RELOAD));

      expect(await screen.findByText(`저장된 값 ${theirs} · 다른 사람이 저장`)).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(
        `02000001 A-01 저장된 값 ${theirs}, 넣은 값 1`,
      );
      expect(screen.getByLabelText(cellName)).toHaveValue("1");
      expect(screen.queryByLabelText(secondName)).not.toBeInTheDocument();

      await ui.click(await screen.findByRole("button", { name: "입력한 수량 저장 (1)" }));
      await waitFor(() => expect(count.version).toBe(5));
      await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    },
  );

  it.each([
    { name: "저장된 수량이 비워진 품목", counted: 4, view: "차이" },
    { name: "세기 전이라 장부만 바뀐 품목", counted: undefined, view: "미입력" },
  ])(
    "$name: 충돌 뒤 다시 세라고 알리고, 보기에서 빠지지 않은 채 다시 넣어 새 version으로 저장한다",
    async ({ counted, view }) => {
      const ui = await start(plainLine(counted));
      checkVersions();
      await ui.click(screen.getByRole("button", { name: `${view} 1` }));
      const cell = screen.getByLabelText(cellName);
      await fill(ui, cell, "6");
      moveStock(3);
      await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
      await ui.click(await screen.findByRole("button", RELOAD));
      expect(await screen.findByText("재고 처리가 있었음 · 다시 세어 주세요")).toBeInTheDocument();
      const notice = /02000001 A-01 재고 처리가 있었음 · 다시 세어 주세요, 넣은 값 6/;
      expect(screen.getByRole("alert")).toHaveTextContent(notice);
      expect(screen.queryByText(/null|다른 사람이 저장/)).not.toBeInTheDocument();

      await ui.click(screen.getByRole("button", { name: "제출" }));
      const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
      expect(within(dialog).getByText(notice)).toBeInTheDocument();
      await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

      // 다시 센 값을 넣으면 알림이 사라진다.
      await fill(ui, cell, "3");
      expect(cell).toHaveValue("3");
      expect(screen.queryByText(/다시 세어 주세요/)).not.toBeInTheDocument();
      await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
      await waitFor(() => expect(count.version).toBe(5));
      expect(sent[1]!.body).toMatchObject({
        version: 4,
        lines: [{ lineId: PLAIN_LINE, countedQuantity: 3 }],
      });
    },
  );

  it("비워진 품목의 넣은 값을 지우지 않고 바로 덮어써도 다시 센 것으로 본다", async () => {
    const ui = await start(plainLine(4));
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "6");
    moveStock(3);
    comeBack();
    expect(await screen.findByText("재고 처리가 있었음 · 다시 세어 주세요")).toBeInTheDocument();
    await ui.type(cell, "3", { initialSelectionStart: 0, initialSelectionEnd: 1 });
    expect(cell).toHaveValue("3");
    expect(screen.queryByText(/다시 세어 주세요/)).not.toBeInTheDocument();
  });

  it.each([
    { name: "다시 센 값을 넣고", typed: "3" },
    { name: "앞에 넣은 값을 지우고", typed: "" },
  ])("차이 보기에서 비워진 품목에 $name 같은 줄의 입력으로 가도 줄이 남는다", async ({ typed }) => {
    const ui = await start(plainLine(4));
    await ui.click(screen.getByRole("button", { name: "차이 1" }));
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "6");
    moveStock(3);
    comeBack();
    await screen.findByText("재고 처리가 있었음 · 다시 세어 주세요");
    await ui.clear(cell);
    if (typed) await ui.type(cell, typed);

    const enter = screen.getByRole("button", { name: "02000001 A-01 입력" });
    // 브라우저는 포커스가 칸을 나간 뒤 버튼에 들어오기 전에도 화면을 그릴 수 있다.
    fireEvent.focusOut(cell, { relatedTarget: enter });
    expect(enter).toBeInTheDocument();
    await ui.tab();
    expect(enter).toHaveFocus();
    await ui.click(cell);
    await ui.click(enter);
    const dialog = await screen.findByRole("dialog", { name: "02000001 랙 · A-01" });
    expect(within(dialog).getByLabelText(/실물 수량/)).toHaveValue(typed);
  });

  it("미입력 보기에서 빠질 줄은 아래 줄을 누르는 도중에 빠지지 않고, 누른 품목이 열린 뒤 빠진다", async () => {
    const ui = await start(plainLine(), secondLine());
    await ui.click(screen.getByRole("button", { name: "미입력 2" }));
    const cell = screen.getByLabelText(cellName);
    await ui.click(cell);
    saveLines([{ lineId: PLAIN_LINE, countedQuantity: 5 }]);
    comeBack();
    await screen.findByRole("button", { name: "미입력 1" });
    expect(cell).toBeInTheDocument();

    const enter = screen.getByRole("button", { name: secondName.replace("실물 수량", "입력") });
    await ui.pointer({ keys: "[MouseLeft>]", target: enter });
    expect(cell).toBeInTheDocument();
    await ui.pointer({ keys: "[/MouseLeft]", target: enter });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(cell).not.toBeInTheDocument();
  });

  it("보기에서 빠질 품목도 그 줄의 입력을 열었다 닫으면 줄과 포커스가 남는다", async () => {
    const ui = await start(plainLine(4));
    await ui.click(screen.getByRole("button", { name: "차이 1" }));
    const cell = screen.getByLabelText(cellName);
    await fill(ui, cell, "6");
    moveStock(3);
    comeBack();
    await screen.findByText("재고 처리가 있었음 · 다시 세어 주세요");
    await ui.clear(cell);
    const enter = screen.getByRole("button", { name: "02000001 A-01 입력" });
    await ui.click(enter);
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(enter).toHaveFocus();
  });

  it("차이 보기에서 비워진 품목에 다시 넣은 값은 저장할 때까지 줄을 떠나도 보인다", async () => {
    const ui = await start(plainLine(4), secondLine(4));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "차이 2" }));
    const cell = screen.getByLabelText(cellName);
    moveStock(3);
    await fill(ui, cell, "6");
    comeBack();
    await screen.findByText("재고 처리가 있었음 · 다시 세어 주세요");
    await fill(ui, cell, "3");
    await ui.click(screen.getByLabelText(secondName));
    expect(screen.getByLabelText(cellName)).toHaveValue("3");
  });

  it("품목 대화상자도 비워진 품목은 다시 세라고 알리고 지금 장부 수량을 보인다", async () => {
    const ui = await start(plainLine(4));
    checkVersions();
    await ui.click(screen.getByRole("button", { name: "02000001 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByLabelText(/실물 수량/);
    await fill(ui, quantity, "6");
    moveStock(3);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    expect(
      await within(dialog).findByText("재고 처리가 있었음 · 다시 세어 주세요"),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/다른 사람이 이 품목을 저장했습니다/)).toBeNull();
    expect(within(dialog).getByText("장부 3")).toBeInTheDocument();
    await fill(ui, quantity, "3");
    await ui.click(await within(dialog).findByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent[1]!.body).toMatchObject({ version: 4, lines: [{ countedQuantity: 3 }] });
  });

  it("응답을 못 받은 내 저장을 품목 대화상자가 다른 사람의 저장으로 알리지 않는다", async () => {
    const ui = await start(serialLine());
    checkVersions();
    server.use(
      http.patch(
        "*/api/v1/inventory/stock-count/:id/line",
        async ({ request }) => {
          await record("line", request);
          saveLines((sent.at(-1)!.body as { lines: Entry[] }).lines);
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await ui.click(screen.getByRole("button", { name: "01230850 A-01 입력" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/실물 수량/), "2");
    await ui.type(within(dialog).getByLabelText("시리얼 (한 줄에 하나)"), "SN-2\nSN-1");
    await ui.type(within(dialog).getByLabelText("메모"), "안쪽 ");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await ui.click(await within(dialog).findByRole("button", RELOAD));
    const again = await within(dialog).findByRole("button", { name: "저장" });
    const theirs = /다른 사람이 이 품목을 저장했습니다/;
    expect(within(dialog).queryByText(theirs)).not.toBeInTheDocument();

    // 저장된 것과 다르게 고치면 덮게 되므로 알린다.
    await ui.type(within(dialog).getByLabelText("메모"), "선반");
    expect(within(dialog).getByText(theirs)).toBeInTheDocument();
    await ui.click(again);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(versionsSent()).toEqual([3, 3, 4]);
  });

  it.each([
    { button: "02000002 A-01 입력", confirm: "저장" },
    { button: "품목 추가", confirm: "추가" },
    { button: "제출", confirm: "저장하고 계속" },
  ])("표를 저장하는 동안에는 $confirm 버튼을 막아 내 저장끼리 부딪히지 않게 한다", async (c) => {
    const ui = await start(plainLine(5), secondLine(4));
    const reply = gate();
    checkVersions(reply.opened);
    await fill(ui, screen.getByLabelText(cellName), "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // 저장하는 동안 더 넣은 값은 저장이 끝나도 남는다.
    await fill(ui, screen.getByLabelText(secondName), "3");
    await ui.click(screen.getByRole("button", { name: c.button }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: c.confirm })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: closeName(c.confirm) })).toBeEnabled();
    reply.release();
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: c.confirm })).toBeEnabled(),
    );
  });

  it("저장의 응답에 다른 사람의 저장도 들었으면 남은 값은 앞 version으로 보내 충돌로 알게 한다", async () => {
    const ui = await start(plainLine(5), secondLine());
    const reply = gate();
    checkVersions(reply.opened);
    await fill(ui, screen.getByLabelText(cellName), "4");
    await ui.click(screen.getByRole("button", { name: "입력한 수량 저장 (1)" }));
    await waitFor(() => expect(count.version).toBe(4));
    await ui.type(screen.getByLabelText(secondName), "7");
    saveLines([{ lineId: SECOND_LINE, countedQuantity: 9 }]);
    reply.release();
    expect(await screen.findByText("저장된 값 9 · 다른 사람이 저장")).toBeInTheDocument();

    const save = screen.getByRole("button", { name: "입력한 수량 저장 (1)" });
    await waitFor(() => expect(save).toBeEnabled());
    await ui.click(save);
    expect(await screen.findByText(/다른 사용자가 먼저 수정했습니다/)).toBeInTheDocument();
    expect(versionsSent()).toEqual([3, 3]);
    expect((count.lines as { countedQuantity: number }[])[1]!.countedQuantity).toBe(9);
  });

  it("승인자를 고른 제출 대화상자는 Esc로 닫히지 않는다", async () => {
    const ui = await start(plainLine(4));
    await ui.click(screen.getByRole("button", { name: "제출" }));
    await screen.findByRole("dialog", { name: "실사 제출" });
    await choose(ui, "승인자", /박승인/);
    await waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());
    await ui.keyboard("{Escape}");
    await outlastExit();
    expect(screen.getByRole("dialog", { name: "실사 제출" })).toBeInTheDocument();
  });
});

describe("S-81 승인 요청 안내", () => {
  const APPROVER = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
  const OTHER = { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" };
  const review = (extra: Record<string, unknown> = {}) => ({
    id: REVIEW,
    requestType: "COUNT_DIFFERENCE",
    kind: "APPROVAL",
    status: "PENDING",
    requestedBy: { id: ME.id, name: ME.name },
    requestedAt: "2026-12-01T09:00:00+09:00",
    reviewer: APPROVER,
    ...extra,
  });
  const waiting = () =>
    screen
      .findByText(/^차이 승인을 기다리고 있습니다/)
      .then((text) => text.closest("[role=alert]")!);

  it("차이 승인 대기면 승인자와 그 요청으로 가는 링크를 대기 안내 한 줄에 보인다(내가 낸 요청)", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = { ...countOf("REVIEW", [plainLine(4)]), reviews: [review()] };
    open(`/stock/count/${ID}`);
    const alert = await waiting();
    expect(alert).toHaveTextContent("차이 승인을 기다리고 있습니다 · 승인자 박승인.");
    expect(
      within(alert as HTMLElement).getByRole("link", { name: "승인 요청 보기" }),
    ).toHaveAttribute("href", `/admin/review/${REVIEW}`);
    // 같은 요청을 승인 요청 안내에 또 적지 않는다.
    expect(screen.queryByText(/실사 차이 승인 대기/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "승인·확인 대기함" })).not.toBeInTheDocument();
  });

  it("방금 낸 요청은 제출 안내가 그 요청으로 가는 길을 주므로 대기 안내에는 링크를 또 달지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = countOf("IN_PROGRESS", [plainLine(4)]);
    server.use(
      http.post("*/api/v1/inventory/stock-count/:id/submit", async ({ request }) => {
        await record("submit", request);
        count = { ...countOf("REVIEW", count.lines as unknown[]), version: 4, reviews: [review()] };
        return ok({ stockCount: count, reviewRequestId: REVIEW });
      }),
    );
    open(`/stock/count/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "제출" }));
    const dialog = await screen.findByRole("dialog", { name: "실사 제출" });
    await choose(ui, "승인자", /박승인/);
    await ui.click(within(dialog).getByRole("button", { name: "제출" }));

    expect(await screen.findByRole("link", { name: "요청 보기" })).toHaveAttribute(
      "href",
      `/admin/review/${REVIEW}`,
    );
    const alert = await waiting();
    expect(alert).toHaveTextContent("차이 승인을 기다리고 있습니다 · 승인자 박승인.");
    expect(within(alert as HTMLElement).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /요청 보기$/ })).toHaveLength(1);
  });

  it("남이 낸 요청이고 APPROVE가 없으면 요청을 열 수 없으니 링크 없이 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = { ...countOf("REVIEW", [plainLine(4)]), reviews: [review({ requestedBy: OTHER })] };
    open(`/stock/count/${ID}`);
    const alert = await waiting();
    expect(within(alert as HTMLElement).queryByRole("link")).not.toBeInTheDocument();

    cleanup();
    me = withPermissions("APPROVE");
    open(`/stock/count/${ID}`);
    const approver = await waiting();
    expect(
      within(approver as HTMLElement).getByRole("link", { name: "승인 요청 보기" }),
    ).toBeInTheDocument();
  });

  it("반려돼 진행 중으로 돌아오면 담당자도 사유·결정한 사람·때를 본다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = {
      ...countOf("IN_PROGRESS", [plainLine(4)]),
      reviews: [
        review({
          requestedBy: OTHER,
          status: "REJECTED",
          decidedBy: APPROVER,
          decidedAt: "2026-12-01T15:04:00+09:00",
          decisionReason: "랙 수량을 다시 세 주세요",
        }),
      ],
    };
    open(`/stock/count/${ID}`);
    expect(
      await screen.findByText(
        "실사 차이 반려됨 · 사유: 랙 수량을 다시 세 주세요 · 박승인 · 2026-12-01 15:04",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^차이 승인을 기다리고 있습니다/)).not.toBeInTheDocument();
  });

  it("요청자가 실사를 취소해 닫힌 차이 승인 요청은 반려가 아니라 '거둠'으로 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    count = {
      ...countOf("CANCELLED", [plainLine(4)]),
      reviews: [
        review({
          status: "WITHDRAWN",
          decidedBy: { id: ME.id, name: ME.name },
          decidedAt: "2026-12-01T15:04:00+09:00",
          decisionReason: "실사 취소: 다시 준비",
        }),
      ],
    };
    open(`/stock/count/${ID}`);
    const notice = await screen.findByText(
      `실사 차이 거둠 · 사유: 실사 취소: 다시 준비 · ${ME.name} · 2026-12-01 15:04`,
    );
    expect(notice.closest("[role=alert]")).toHaveClass("MuiAlert-colorInfo");
    expect(screen.queryByText(/반려됨/)).not.toBeInTheDocument();
  });

  it("다른 사람의 예외 처리로 닫힌 요청은 '거둠', 요청자가 승인자로서 스스로 반려한 요청은 '반려됨'", async () => {
    me = withPermissions("STOCK_OPERATE", "APPROVE");
    count = {
      ...countOf("IN_PROGRESS", [plainLine(4)]),
      reviews: [
        review({
          status: "WITHDRAWN",
          decidedBy: { id: "0195f0b2-0000-7000-8000-0000000000f1", name: "한정정" },
          decidedAt: "2026-12-01T15:04:00+09:00",
          decisionReason: "실사 중 예외 처리로 다시 셉니다",
        }),
      ],
    };
    open(`/stock/count/${ID}`);
    const notice = await screen.findByText(
      "실사 차이 거둠 · 사유: 실사 중 예외 처리로 다시 셉니다 · 한정정 · 2026-12-01 15:04",
    );
    expect(notice.closest("[role=alert]")).toHaveClass("MuiAlert-colorInfo");
    cleanup();

    count = {
      ...countOf("IN_PROGRESS", [plainLine(4)]),
      reviews: [
        review({
          status: "REJECTED",
          reviewer: { id: ME.id, name: ME.name },
          decidedBy: { id: ME.id, name: ME.name },
          decidedAt: "2026-12-01T15:04:00+09:00",
          decisionReason: "수량 다시",
        }),
      ],
    };
    open(`/stock/count/${ID}`);
    const own = await screen.findByText(
      `실사 차이 반려됨 · 사유: 수량 다시 · ${ME.name} · 2026-12-01 15:04`,
    );
    expect(own.closest("[role=alert]")).toHaveClass("MuiAlert-colorWarning");
    expect(screen.queryByText(/거둠/)).not.toBeInTheDocument();
  });
});
