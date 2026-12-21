import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";
import { daysBefore, today } from "../common/work";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "ADMIN", name: "관리" },
  permissions: ["STOCK_ADJUST"],
  mustChangePassword: false,
};
const CABLE = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "09990001",
  productName: "전원 케이블",
  serialManaged: false,
  isActive: true,
};
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" },
  isActive: true,
};

const LINES = "/api/v1/inventory/stock-transaction/line";
const OPENING = "*/api/v1/inventory/opening";

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message: string) =>
  HttpResponse.json({ status, code, message, data: null }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

/** 처리 이력의 초기 재고 줄(전원 케이블 @ A-01, 정상, 자사). */
const opened = (transactionNo: string, quantityDelta: number) => ({
  transaction: {
    id: `0195f0b2-0000-7000-8000-000000${transactionNo.slice(-6)}`,
    transactionNo,
    transactionType: "OPENING",
    businessDate: "2026-11-30",
    status: "POSTED",
  },
  line: {
    id: `0195f0b2-0000-7000-8000-0000aa${transactionNo.slice(-6)}`,
    lineNo: 1,
    product: { id: CABLE.id, itemCode: CABLE.itemCode, productName: CABLE.productName },
    location: A01,
    stockCondition: "AVAILABLE",
    ownerType: "OWN",
    quantityDelta,
  },
});

let me = ME;
let openedLines: ReturnType<typeof opened>[] = [];
/** 처리 이력 줄 조회를 붙잡거나 실패시킨다. 값을 돌려주면 그것으로 답한다. */
let beforeLines: (recent: boolean) => Promise<Response | undefined> | Response | undefined;
let posts: { lines: unknown[] }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", () => page([])),
  http.get("*/api/v1/product", () => page([CABLE])),
  http.get("*/api/v1/product/:id", () => ok(CABLE)),
  http.get("*/api/v1/warehouse/location", () => page([A01])),
  http.get("*/api/v1/inventory/cutover", () =>
    ok({ cutoverDate: daysBefore(today(), 1), locked: false, version: 1 }),
  ),
  http.get(`*${LINES}`, async ({ request }) => {
    // 최근 목록은 제품 없이, 줄마다 이미 넣은 것은 제품·위치로 찾는다.
    const recent = !new URL(request.url).searchParams.has("productId");
    return (await beforeLines(recent)) ?? page(openedLines);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  me = ME;
  openedLines = [];
  beforeLines = () => undefined;
  posts = [];
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function open(path = "/admin/opening") {
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
  return queryClient;
}

/** 초기 재고 넣기 요청을 받아 두고 respond로 답한다. */
function onPost(respond: () => Response | Promise<Response>) {
  server.use(
    http.post(OPENING, async ({ request }) => {
      posts.push((await request.json()) as { lines: unknown[] });
      return respond();
    }),
  );
}

type Ui = ReturnType<typeof userEvent.setup>;

async function pick(ui: Ui, box: HTMLElement, label: string, option: RegExp) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

/** n번 줄에 전원 케이블 @ A-01을 고른다. */
async function fillLine(ui: Ui, n: number) {
  const line = await screen.findByRole("rowgroup", { name: `${n}번 줄` });
  await pick(ui, line, "제품", /전원 케이블/);
  await pick(ui, line, "위치", /^A-01/);
  return line;
}

async function openConfirm(ui: Ui) {
  await ui.click(screen.getByRole("button", { name: "초기 재고 넣기" }));
  return screen.findByRole("dialog", { name: "초기 재고 넣기" });
}

/** 확인 창을 열고, 이미 넣은 것을 다시 읽어 버튼이 풀리면 넣는다. */
async function submit(ui: Ui) {
  const confirm = await openConfirm(ui);
  const button = within(confirm).getByRole("button", { name: "넣기" });
  await waitFor(() => expect(button).toBeEnabled());
  await ui.click(button);
  return confirm;
}

describe("S-84 초기 재고 넣기: 이미 넣은 것 다시 읽기", () => {
  it("응답을 잃으면 최근 목록과 겹침 경고를 다시 읽어 반영된 것을 보인다", async () => {
    // 서버는 넣었지만 앞단이 오류 코드 없이 504를 준다.
    onPost(() => {
      openedLines = [opened("ST-20261130-000006", 6)];
      return new HttpResponse("Gateway Timeout", { status: 504 });
    });
    open();
    const ui = userEvent.setup();
    const line = await fillLine(ui, 1);
    expect(await screen.findByText("넣은 초기 재고 0줄")).toBeInTheDocument();
    await submit(ui);

    expect(await screen.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(await screen.findByText("넣은 초기 재고 1줄")).toBeInTheDocument();
    expect(await within(line).findByText(/이미 6개 넣었습니다/)).toBeInTheDocument();
    expect(posts).toHaveLength(1);
  });

  it("확인 창을 열 때 다시 읽어, 줄을 채운 뒤 다른 사람이 넣은 것을 알린다", async () => {
    open();
    const ui = userEvent.setup();
    await fillLine(ui, 1);
    expect(await screen.findByText("넣은 초기 재고 0줄")).toBeInTheDocument();
    // 그 사이 다른 사람이 같은 제품·위치로 넣는다. 다시 읽는 응답은 붙잡아 둔다.
    openedLines = [opened("ST-20261130-000011", 11)];
    let release: () => void = () => undefined;
    const held = new Promise<undefined>((resolve) => {
      release = () => resolve(undefined);
    });
    beforeLines = () => held;

    const confirm = await openConfirm(ui);
    expect(within(confirm).getByText(/겹치는지 확인하는 중입니다/)).toBeInTheDocument();
    expect(within(confirm).getByRole("button", { name: "넣기" })).toBeDisabled();
    release();
    expect(
      await within(confirm).findByText(
        "1줄은 이미 넣은 초기 재고와 제품·위치·상태가 같아 수량이 더해집니다.",
      ),
    ).toBeInTheDocument();
    expect(within(confirm).getByRole("button", { name: "넣기" })).toBeEnabled();
  });
});

describe("S-84 초기 재고 넣기: 같은 줄", () => {
  it("이번에 넣는 줄끼리 제품·위치·상태가 같으면 줄과 확인 창에 알리고 막지 않는다", async () => {
    onPost(() => ok({ id: "t1", transactionNo: "ST-20261130-000001" }, 201));
    open();
    const ui = userEvent.setup();
    const first = await fillLine(ui, 1);
    await ui.click(screen.getByRole("button", { name: "줄 추가" }));
    const second = await fillLine(ui, 2);
    expect(within(first).getByText(/^2번 줄과 제품·위치·상태가 같습니다/)).toBeInTheDocument();
    expect(within(second).getByText(/^1번 줄과 제품·위치·상태가 같습니다/)).toBeInTheDocument();

    // 상태가 다르면 다른 재고다.
    await pick(ui, second, "상태", /^불량$/);
    expect(screen.queryByText(/번 줄과 제품·위치·상태가 같습니다/)).not.toBeInTheDocument();
    await pick(ui, second, "상태", /^정상$/);

    const confirm = await openConfirm(ui);
    expect(
      within(confirm).getByText(
        "2줄은 이번에 넣는 다른 줄과 제품·위치·상태가 같아 수량이 더해집니다.",
      ),
    ).toBeInTheDocument();
    const button = within(confirm).getByRole("button", { name: "넣기" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.lines).toHaveLength(2);
  });

  it("INV60 대차에 연결하면 대차 품목까지 같은 줄만 알린다", async () => {
    const loanLine = (n: number) => ({
      id: `0195f0b2-0000-7000-8000-0000000000e${n}`,
      lineNo: n,
      product: CABLE,
      quantity: 5,
      movedQuantity: 0,
    });
    server.use(
      http.get("*/api/v1/loan/:id", () =>
        ok({
          id: "loan-1",
          loanNo: "LN-20261130-000001",
          direction: "IN",
          partner: { id: "p1", partnerName: "버티브코리아" },
          settlementMethod: "IN_KIND",
          status: "OPEN",
          preCutover: true,
          lines: [loanLine(1), loanLine(2)],
        }),
      ),
    );
    open("/admin/opening?loanId=loan-1");
    const ui = userEvent.setup();
    const first = await screen.findByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, first, "대차 품목", /^1\. .*전원 케이블/);
    await pick(ui, first, "위치", /^A-01/);
    await ui.click(screen.getByRole("button", { name: "줄 추가" }));
    const second = screen.getByRole("rowgroup", { name: "2번 줄" });
    await pick(ui, second, "대차 품목", /^2\. .*전원 케이블/);
    await pick(ui, second, "위치", /^A-01/);
    expect(screen.queryByText(/번 줄과 제품·위치·상태가 같습니다/)).not.toBeInTheDocument();

    await pick(ui, second, "대차 품목", /^1\. .*전원 케이블/);
    expect(within(first).getByText(/^2번 줄과 제품·위치·상태가 같습니다/)).toBeInTheDocument();
  });
});

describe("S-84 넣은 초기 재고 목록", () => {
  it("읽기 전과 못 읽었을 때는 줄 수를 말하지 않고, 다시 확인하면 읽는다", async () => {
    openedLines = [opened("ST-20261130-000006", 6)];
    let release: () => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      release = () => resolve(fail(500, "INTERNAL_ERROR", "서버 문구"));
    });
    beforeLines = () => held;
    open().setDefaultOptions({ queries: { retry: false } });
    const ui = userEvent.setup();
    const section = within(await screen.findByRole("region", { name: "넣은 초기 재고" }));
    expect(section.getByText("불러오는 중입니다.")).toBeInTheDocument();
    expect(section.queryByText(/\d줄/)).not.toBeInTheDocument();

    release();
    const recheck = await section.findByRole("button", { name: "다시 확인" });
    expect(section.getByRole("alert")).toBeInTheDocument();
    expect(section.queryByText("불러오는 중입니다.")).not.toBeInTheDocument();
    expect(section.queryByText(/\d줄|아직 넣은 초기 재고가 없습니다/)).not.toBeInTheDocument();

    beforeLines = () => undefined;
    await ui.click(recheck);
    expect(await section.findByText("넣은 초기 재고 1줄")).toBeInTheDocument();
    expect(section.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("다시 읽다 실패하고 있으면 앞서 읽은 줄 수를 지금 것처럼 보이지 않는다", async () => {
    onPost(() => new HttpResponse("Bad Gateway", { status: 502 }));
    // 첫 실패 뒤 다시 시도하기 전에 머문다.
    open().setDefaultOptions({ queries: { retryDelay: 60_000 } });
    const ui = userEvent.setup();
    await fillLine(ui, 1);
    expect(await screen.findByText("아직 넣은 초기 재고가 없습니다.")).toBeInTheDocument();
    const confirm = await openConfirm(ui);
    const button = within(confirm).getByRole("button", { name: "넣기" });
    await waitFor(() => expect(button).toBeEnabled());
    beforeLines = (recent) => (recent ? new HttpResponse("", { status: 502 }) : undefined);
    await ui.click(button);

    expect(await screen.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(await screen.findByText("불러오는 중입니다.")).toBeInTheDocument();
    expect(screen.queryByText("넣은 초기 재고 0줄")).not.toBeInTheDocument();
    expect(screen.queryByText("아직 넣은 초기 재고가 없습니다.")).not.toBeInTheDocument();
  });

  it("모두 보기는 최근 넣은 것부터, 넣던 줄을 잃지 않게 링크는 새 탭으로 연다", async () => {
    openedLines = [opened("ST-20261130-000006", 6)];
    onPost(() => ok({ id: "t1", transactionNo: "ST-20261130-000007" }, 201));
    open();
    const ui = userEvent.setup();
    const all = await screen.findByRole("link", { name: "처리 이력에서 모두 보기" });
    expect(all).toHaveAttribute(
      "href",
      "/stock/transactions?view=line&transactionType=OPENING&sort=transactionNo,desc",
    );
    await fillLine(ui, 1);
    await submit(ui);
    for (const link of [
      all,
      screen.getByRole("link", { name: "ST-20261130-000006" }),
      await screen.findByRole("link", { name: "ST-20261130-000007" }),
    ]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noreferrer");
    }
  });
});

describe("S-84 넣은 초기 재고 묶음", () => {
  it("처리 × 제품 × 위치 × 상태로 묶어, 장비 205대를 넣어도 다른 품목이 밀려나지 않는다", async () => {
    const UPS = {
      id: "0195f0b2-0000-7000-8000-0000000000b1",
      itemCode: "01230850",
      productName: "UPS",
    };
    const recentTx = opened("ST-20261130-000009", 1).transaction;
    const ups = Array.from({ length: 205 }, (_, i) => ({
      transaction: recentTx,
      line: {
        ...opened("ST-20261130-000009", 1).line,
        id: `ups-${i}`,
        lineNo: i + 1,
        product: UPS,
        quantityDelta: 1,
        equipment: { id: `e-${i}`, serialNo: `SN-${i}` },
      },
    }));
    // 같은 처리의 마지막 줄과 앞서 넣은 처리는 둘째 쪽에 온다.
    const rows = [
      ...ups,
      { ...opened("ST-20261130-000009", 4), transaction: recentTx },
      opened("ST-20261130-000006", 6),
    ];
    const asked: URLSearchParams[] = [];
    server.use(
      http.get(`*${LINES}`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query);
        const size = Number(query.get("size"));
        const at = (Number(query.get("page")) - 1) * size;
        return ok({ items: rows.slice(at, at + size), page: 1, size, totalCount: rows.length });
      }),
    );
    open();
    const section = within(await screen.findByRole("region", { name: /넣은 초기 재고/ }));
    expect(await section.findByText("넣은 초기 재고 3줄")).toBeInTheDocument();
    const table = section.getByRole("table", { name: "넣은 초기 재고" });
    const shown = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole("cell")
          .map((c) => c.textContent),
      );
    expect(shown).toEqual([
      ["ST-20261130-000009", "01230850 UPS", "A-01", "정상", "자사", "장비 205대"],
      ["ST-20261130-000009", "09990001 전원 케이블", "A-01", "정상", "자사", "4"],
      ["ST-20261130-000006", "09990001 전원 케이블", "A-01", "정상", "자사", "6"],
    ]);
    // 넣은 시각의 반대 순으로, 목록 최대 크기씩 읽는다.
    expect(asked.map((q) => q.get("page"))).toEqual(["1", "2"]);
    expect(asked[0]!.get("size")).toBe("200");
    expect(asked[0]!.getAll("sort")).toEqual(["createdAt,DESC"]);
    expect(section.queryByText(/최근 \d+줄을 보입니다/)).not.toBeInTheDocument();
  });
});

describe("S-84 넣은 초기 재고 줄 수", () => {
  it("최근 5줄만 보이고 표 안에서 따로 스크롤하지 않는다", async () => {
    openedLines = Array.from({ length: 7 }, (_, i) => opened(`ST-20261130-00001${i}`, i + 1));
    open();
    const section = within(await screen.findByRole("region", { name: /넣은 초기 재고/ }));
    const table = await section.findByRole("table", { name: "넣은 초기 재고" });
    expect(within(table).getAllByRole("row").slice(1)).toHaveLength(5);
    expect(section.getByText("최근 5줄을 보입니다.")).toBeInTheDocument();
    expect(section.getByText("넣은 초기 재고 7줄")).toBeInTheDocument();
    expect(table.parentElement).not.toHaveStyle({ maxHeight: "320px" });
  });
});

describe("S-84 첫 월 마감 뒤", () => {
  it("기준일이 속한 달이 마감됐으면 폼을 열지 않고 재고 조정을 쓰라고 안내한다", async () => {
    const periods: string[] = [];
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) => {
        periods.push(String(params.period));
        return ok({ period: params.period, status: "CLOSED", events: [], unfinishedCountNos: [] });
      }),
    );
    open();
    expect(
      await screen.findByText(
        "첫 월 마감 뒤에는 초기 재고를 넣을 수 없습니다. 재고 조정을 쓰세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "초기 재고 넣기" })).not.toBeInTheDocument();
    expect(periods).toContain(daysBefore(today(), 1).slice(0, 7));
    expect(screen.getByRole("link", { name: "넣은 초기 재고 보기" })).toHaveAttribute(
      "href",
      "/stock/transactions?view=line&transactionType=OPENING&sort=transactionNo,desc",
    );
  });

  it("마감 전이면 폼을 연다", async () => {
    open();
    expect(await screen.findByRole("form", { name: "초기 재고 넣기" })).toBeInTheDocument();
    expect(screen.queryByText(/첫 월 마감 뒤에는/)).not.toBeInTheDocument();
  });
});

describe("S-84 기준일 정하기", () => {
  const CUTOVER = "*/api/v1/inventory/cutover";
  const first = daysBefore(today(), 1);
  const second = daysBefore(today(), 2);

  async function openDialog(ui: Ui) {
    await ui.click(await screen.findByRole("button", { name: "기준일 정하기" }));
    return screen.findByRole("dialog", { name: "기준일 정하기" });
  }

  async function setDate(ui: Ui, dialog: HTMLElement, date: string) {
    await ui.clear(within(dialog).getByLabelText(/^기준일/));
    await ui.type(within(dialog).getByLabelText(/^기준일/), date);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
  }

  it("보내는 중에는 닫을 수 없고, 응답을 못 받으면 실패했다고 하지 않으며, 닫으면 다시 읽어 정해진 기준일을 보인다", async () => {
    let cutover = { cutoverDate: first, locked: false, version: 1 };
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    server.use(
      http.get(CUTOVER, () => ok(cutover)),
      http.patch(CUTOVER, async () => {
        cutover = { cutoverDate: second, locked: false, version: 2 };
        await held;
        return HttpResponse.error();
      }),
    );
    open();
    const ui = userEvent.setup();
    let dialog = await openDialog(ui);
    await setDate(ui, dialog, second);
    const cancel = within(dialog).getByRole("button", { name: "취소" });
    await waitFor(() => expect(cancel).toBeDisabled());
    reply();
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "기준일", hidden: true });
    expect(section).toHaveTextContent(first);

    await ui.click(cancel);
    await waitFor(() => expect(section).toHaveTextContent(second));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await openDialog(ui);
    expect(within(dialog).getByLabelText(/^기준일/)).toHaveValue(second);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("다른 사람이 먼저 정했으면 최신 내용 다시 보기로 새 기준일에서 다시 연다", async () => {
    let cutover = { cutoverDate: first, locked: false, version: 1 };
    const versions: unknown[] = [];
    server.use(
      http.get(CUTOVER, () => ok(cutover)),
      http.patch(CUTOVER, async ({ request }) => {
        versions.push(((await request.json()) as { version: number }).version);
        cutover = { cutoverDate: second, locked: false, version: 5 };
        return versions.length === 1 ? fail(409, "VERSION_CONFLICT", "먼저 수정") : ok(cutover);
      }),
    );
    open();
    const ui = userEvent.setup();
    let dialog = await openDialog(ui);
    await setDate(ui, dialog, daysBefore(today(), 3));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("region", { name: "기준일" })).toHaveTextContent(second);

    dialog = await openDialog(ui);
    expect(within(dialog).getByLabelText(/^기준일/)).toHaveValue(second);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(versions).toEqual([1, 5]));
  });
});

describe("S-84 성공 안내", () => {
  it("넣는 중에는 확인 창을 닫지 못해, 끝나기 전에 다음 줄을 넣다가 지워지는 일이 없다", async () => {
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    onPost(async () => {
      await held;
      return ok({ id: "t1", transactionNo: "ST-20261130-000001" }, 201);
    });
    open();
    const ui = userEvent.setup();
    await fillLine(ui, 1);
    const confirm = await submit(ui);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(within(confirm).getByRole("button", { name: "닫기" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    reply();
    expect(await screen.findByText(/초기 재고를 넣었습니다/)).toBeInTheDocument();
    await waitFor(() => expect(confirm).not.toBeInTheDocument());
  });

  it("다시 넣으면 앞 처리의 성공 안내를 지운다", async () => {
    let first = true;
    onPost(() => {
      if (!first) return fail(409, "SERIAL_ALREADY_EXISTS", "이미 등록된 시리얼입니다");
      first = false;
      return ok({ id: "t1", transactionNo: "ST-20261130-000001" }, 201);
    });
    open();
    const ui = userEvent.setup();
    await fillLine(ui, 1);
    await submit(ui);
    expect(await screen.findByText(/초기 재고를 넣었습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await fillLine(ui, 1);
    await submit(ui);
    await waitFor(() => expect(posts).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const form = screen.getByRole("form", { name: "초기 재고 넣기" });
    expect(within(form).getByRole("alert")).toHaveTextContent("이미 등록된 시리얼입니다");
    expect(screen.queryByText(/초기 재고를 넣었습니다/)).not.toBeInTheDocument();
  });
});

describe("처음 시작의 초기 단가 탭", () => {
  it("COST_VIEW에게만 초기 단가 탭을 보인다", async () => {
    me = { ...ME, permissions: ["STOCK_ADJUST", "COST_VIEW"] };
    open();
    expect(await screen.findByRole("tab", { name: "초기 단가" })).toHaveAttribute(
      "href",
      "/admin/opening/costs",
    );
  });

  it("COST_VIEW가 없으면 초기 단가 탭이 없다", async () => {
    server.use(http.get("*/api/v1/inventory/cutover", () => ok({ locked: false })));
    open();
    expect(await screen.findByText("기준일을 먼저 정해 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "초기 단가" })).not.toBeInTheDocument();
  });
});
