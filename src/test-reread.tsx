import { focusManager, onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { productKeys } from "./api/invalidation";
import { createQueryClient } from "./queryClient";
import { routes } from "./router";
import { daysBefore, today } from "./screens/common/work";
import {
  A01,
  CABLE,
  DELIVERY,
  doc,
  EQUIPMENT,
  gone,
  LOAN_IN,
  month,
  ok,
  OTHER,
  page,
  PROJECT,
  PURCHASE,
  tradeLine,
  TRANSACTION,
  UPS,
} from "./test-fixtures";

// 입력 화면은 열린 뒤 다시 읽기(창으로 돌아올 때, 처리 뒤)가 실패하거나 다른 내용을 가져와도 넣던 값을 지우지 않는다.
// 사례는 폴더마다 *-reread.test.tsx에 둔다. 화면 문구는 사례가 넘기고, 여기에는 공통 부품(QueryState)의 것만 둔다.

/** 최신 내용을 못 읽었다는 알림. */
export const STALE = /^최신 내용을 불러오지 못했습니다/;
/** 폼을 새 내용으로 다시 여는 버튼. */
const REOPEN = "다시 열기";
export const RETRY = "다시 시도";
export const LOADING = "불러오는 중";
/** 화면을 떠날 때 가는 곳. */
const ELSEWHERE = "/me/password";

/** 서버의 상태. 테스트마다 처음으로 돌아간다. */
export const api = {
  /** 하나를 읽는 API의 답. 여기 없으면 빈 목록이고, undefined면 404다. */
  answers: {} as Record<string, unknown>,
  /** 내 정보를 뺀 모든 조회가 502를 받는다(서버를 다시 켜는 중). */
  down: false,
  /** 내 정보 조회만 502를 받는다. */
  meDown: false,
  /** 인터넷이 끊겨 조회가 서버에 닿지 않는다. */
  offline: false,
  reads: [] as string[],
};

let held: (path: string) => boolean = () => false;
let released: Promise<void>;
/** 이 조회의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
export function hold(match: (path: string) => boolean = () => true) {
  let release = () => {};
  held = match;
  released = new Promise((resolve) => {
    release = () => {
      held = () => false;
      resolve();
    };
  });
  return release;
}

export const server = setupServer(
  http.get("*/api/v1/user/me", () =>
    api.meDown
      ? new HttpResponse("Bad Gateway", { status: 502 })
      : ok({
          id: "user-1",
          loginId: "kim",
          name: "김창고",
          role: { id: "role-1", code: "ADMIN", name: "관리" },
          permissions: [
            "STOCK_OPERATE",
            "STOCK_ADJUST",
            "DOCUMENT_MANAGE",
            "PARTNER_MANAGE",
            "PRODUCT_MANAGE",
            "MASTER_MANAGE",
            "USER_MANAGE",
            "RECORD_CORRECT",
            "CLOSING",
          ],
          mustChangePassword: false,
        }),
  ),
  http.get("*/api/v1/*", async ({ request }) => {
    const path = new URL(request.url).pathname.replace("/api/v1", "");
    api.reads.push(path);
    if (held(path)) await released;
    if (api.offline) return HttpResponse.error();
    if (api.down) return new HttpResponse("Bad Gateway", { status: 502 });
    if (path in api.answers) {
      return api.answers[path] === undefined ? gone() : ok(api.answers[path]);
    }
    return page([]);
  }),
);

/** 서버를 켜고 테스트마다 상태를 되돌린다. 파일 맨 위에서 한 번 부른다. */
export function startServer() {
  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    held = () => false;
    Object.assign(api, {
      down: false,
      meDown: false,
      offline: false,
      reads: [],
      answers: {
        "/product/product-1": CABLE,
        "/product/product-2": UPS,
        "/product/product-3": OTHER,
        "/project/project-1": { ...PROJECT, documents: [PURCHASE], version: 1 },
        "/loan/loan-1": LOAN_IN,
        "/delivery/delivery-1": DELIVERY,
        "/equipment/equipment-1": EQUIPMENT,
        "/equipment/equipment-1/warranty": { status: "UNKNOWN", changes: [] },
        "/inventory/stock-transaction/tx-1": TRANSACTION,
        "/inventory/cutover": { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 },
        ...month("OPEN"),
        "/user/approver": [],
      },
    } satisfies typeof api);
  });
  afterEach(() => {
    server.resetHandlers();
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  });
  afterAll(() => server.close());
}

export function open(path: string) {
  const queryClient = createQueryClient();
  // 실패를 바로 본다(기본은 세 번 더 읽은 뒤다).
  queryClient.setDefaultOptions({ queries: { retry: false } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

/** 다른 창에 다녀온다. 이 화면이 보는 것을 모두 다시 읽는다. */
export function comeBack() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}

/** 화면에 보이는 글과 칸의 값. */
export const shown = () =>
  [
    document.body.textContent,
    ...[...document.querySelectorAll("input, textarea")].map(
      (el) => (el as HTMLInputElement).value,
    ),
  ].join(" ");
/** 지금부터 폼에 이 글이 잠깐이라도 보였는지 지켜본다. */
export function watchForm(text: RegExp) {
  let seen = false;
  const observer = new MutationObserver(() => {
    seen ||= [...document.forms].some((form) => text.test(form.textContent));
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}
export const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

interface Case {
  name: string;
  path: string;
  /** 조회 답을 바꾼다. */
  answers?: Record<string, unknown>;
  /** 넣을 칸. 여럿이면 첫 칸. */
  field: string | RegExp;
}

export async function typeIn(c: Omit<Case, "name">) {
  Object.assign(api.answers, c.answers);
  const { queryClient } = open(c.path);
  const ui = userEvent.setup();
  const field = (await screen.findAllByLabelText<HTMLInputElement>(c.field))[0]!;
  await ui.type(field, "12");
  const typed = field.value;
  expect(typed).toMatch(/12$/);
  const expectKept = async () => {
    // 폼이 새로 만들어졌다면 그려질 때까지 기다린다.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(field).toBeInTheDocument();
    expect(field.value).toBe(typed);
  };
  return { queryClient, ui, field, expectKept };
}

/** 열어 둔 화면이 다시 읽다 실패한다. */
export function rereadFails(cases: Case[]) {
  it.each(cases)(
    "$name: 다시 읽다 실패하면 넣던 값을 두고 한 줄로 알리며, 다시 시도하면 알림이 사라진다",
    async (c) => {
      const { ui, expectKept } = await typeIn(c);
      api.down = true;
      comeBack();
      await screen.findByText(STALE);
      await expectKept();
      expect(screen.getAllByText(STALE)).toHaveLength(1);

      api.down = false;
      await ui.click(screen.getByRole("button", { name: RETRY }));
      await waitFor(() => expect(screen.queryByText(STALE)).not.toBeInTheDocument());
      await expectKept();
    },
  );
}

/** 열어 둔 화면이 다른 내용을 읽어 온다. notice는 그때 보일 안내. */
export function rereadKeeps(cases: (Case & { later: Record<string, unknown>; notice?: RegExp })[]) {
  it.each(cases)("$name → 넣던 값은 그대로 둔다", async (c) => {
    const { expectKept } = await typeIn(c);
    Object.assign(api.answers, c.later);
    api.reads = [];
    comeBack();
    const changed = Object.keys(c.later)[0]!;
    await waitFor(() => expect(api.reads).toContain(changed));
    if (c.notice) expect(await screen.findByText(c.notice)).toBeInTheDocument();
    await expectKept();
  });
}

/** 주소의 프로젝트(project-1)로 채우는 만들기 폼을, 그 프로젝트를 못 읽고 연다. */
export function projectReadLate(cases: Case[]) {
  it.each(cases)("$name: 채울 프로젝트를 못 읽고 연 폼은 다시 읽는 동안에도 남는다", async (c) => {
    api.down = true;
    const { expectKept } = await typeIn(c);
    api.down = false;
    let read = false;
    server.use(
      http.get("*/api/v1/project/project-1", async () => {
        await delay(30);
        read = true;
        return ok(api.answers["/project/project-1"]);
      }),
    );
    comeBack();
    await waitFor(() => expect(read).toBe(true));
    await expectKept();
  });
}

/** 저장이 버전 충돌로 막힌 수정 폼. */
interface Conflict extends Case {
  /** 읽고 고치는 API. */
  api: string;
  value: object;
  /** 다른 사람이 고친 칸. 기본은 메모(note). */
  key?: string;
  /** 저장 버튼과 충돌 뒤에 나오는 버튼. */
  save: string;
  reload: string;
}

async function saveIntoConflict(c: Conflict) {
  server.use(
    http.patch(`*/api/v1${c.api}`, () =>
      HttpResponse.json(
        { status: 409, code: "VERSION_CONFLICT", message: "먼저 수정했습니다", data: null },
        { status: 409 },
      ),
    ),
  );
  const typed = await typeIn({ ...c, answers: { ...c.answers, [c.api]: c.value } });
  await typed.ui.click(screen.getByRole("button", { name: c.save }));
  const again = await screen.findByRole("button", { name: c.reload });
  const theirs = { ...c.value, [c.key ?? "note"]: "다른 사람 메모", version: 2 };
  return { ...typed, again, theirs };
}

/** 충돌 뒤 최신 내용을 다시 읽다 실패한다(서버 오류, 인터넷 끊김). */
export function conflictReloadFails(cases: Conflict[]) {
  it.each(cases)(
    "$name: 충돌 뒤 최신 내용을 못 읽으면 넣던 값과 오류를 두고, 다시 누르면 새 내용으로 채운다",
    async (c) => {
      const { ui, field, expectKept, again, theirs } = await saveIntoConflict(c);
      api.down = true;
      api.reads = [];
      await ui.click(again);
      await waitFor(() => expect(api.reads).toContain(c.api));
      await expectKept();
      expect(again).toBeInTheDocument();

      api.down = false;
      api.answers[c.api] = theirs;
      await ui.click(again);
      await waitFor(() => expect(field).toHaveValue("다른 사람 메모"));
      expect(again).not.toBeInTheDocument();
    },
  );

  it.each(cases)(
    "$name: 인터넷이 끊겨 최신 내용을 못 읽으면 앞서 읽은 내용으로 채우지 않고 알린다",
    async (c) => {
      const { ui, field, expectKept, again, theirs } = await saveIntoConflict(c);
      api.offline = true;
      onlineManager.setOnline(false);
      await ui.click(again);
      await expectKept();
      expect(again).toBeInTheDocument();
      expect(await screen.findByText(STALE)).toBeInTheDocument();

      api.offline = false;
      onlineManager.setOnline(true);
      api.answers[c.api] = theirs;
      await ui.click(again);
      await waitFor(() => expect(field).toHaveValue("다른 사람 메모"));
      expect(again).not.toBeInTheDocument();
    },
  );
}

export interface Opening {
  name: string;
  path: string;
  /** 앞서 연 때의 답과 그때 보인 것. */
  old: Record<string, unknown>;
  before: Look;
  /** 다시 열 때의 답과 그때 보일 것. */
  later: Record<string, unknown>;
  after: Look;
}

/**
 * 화면에서 볼 것. 글(화면 전체의 글과 칸 값에 맞는 정규식), 표 줄의 칸 값, 또는 그것들 모두.
 * 표 줄은 그 줄의 글에 맞는 정규식(row)으로 찾고, 칸은 열 이름 → 칸 글로 본다(cells: { 잔량: "5" }).
 */
export type Look = RegExp | RowCells | Look[];
export interface RowCells {
  row: RegExp;
  cells: Record<string, string>;
}

/** 표에서 row에 맞는 줄의 열 이름 칸 글. 줄이나 열이 없으면 undefined. */
export function cellText(row: RegExp, column: string): string | undefined {
  for (const table of document.querySelectorAll("table")) {
    const head = [...(table.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent.trim());
    const at = head.indexOf(column);
    if (at < 0) continue;
    for (const body of table.tBodies) {
      for (const tr of body.rows) {
        if (row.test(tr.textContent)) return tr.cells[at]?.textContent.trim();
      }
    }
  }
  return undefined;
}

/** 지금 화면이 look과 맞는지와, 무엇이 보이는지. */
function compare(look: Look): { ok: boolean; seen: string } {
  if (Array.isArray(look)) {
    const each = look.map(compare);
    return { ok: each.every((e) => e.ok), seen: each.map((e) => e.seen).join(" / ") };
  }
  if (look instanceof RegExp) return { ok: look.test(shown()), seen: shown() };
  const got = Object.fromEntries(
    Object.keys(look.cells).map((column) => [column, cellText(look.row, column)]),
  );
  return {
    ok: Object.entries(look.cells).every(([column, value]) => got[column] === value),
    seen: `${look.row} ${JSON.stringify(got)}`,
  };
}
const explain = (look: Look) =>
  JSON.stringify(look, (_, v: unknown) => (v instanceof RegExp ? String(v) : v));
export const matches = (look: Look) => compare(look).ok;
/** look이 보일 때까지 기다린다. */
export const sees = (look: Look) =>
  waitFor(() => {
    const { ok, seen } = compare(look);
    expect(ok, `보여야 할 것: ${explain(look)}\n보이는 것: ${seen}`).toBe(true);
  });

/** 화면을 열었다가 다른 화면으로 간다. 읽은 것이 캐시에 남는다. */
export async function leave(c: Pick<Opening, "path" | "old" | "before">) {
  Object.assign(api.answers, c.old);
  const { router } = open(c.path);
  await sees(c.before);
  await act(() => router.navigate(ELSEWHERE));
  await waitFor(() => expect(matches(c.before)).toBe(false));
  return router;
}

/** 떠났던 화면을 다시 연다. */
export function opensFresh(cases: Opening[]) {
  it.each(cases)(
    "$name: 다시 열면 새로 읽을 때까지 불러오는 중을 보이고 옛 내용은 보이지 않는다",
    async (c) => {
      const router = await leave(c);
      Object.assign(api.answers, c.later);
      const release = hold();
      await act(() => router.navigate(c.path));
      expect(await screen.findByLabelText(LOADING)).toBeInTheDocument();
      expect(matches(c.before)).toBe(false);
      release();
      await sees(c.after);
      expect(screen.queryByLabelText(LOADING)).not.toBeInTheDocument();
    },
  );
}

/** 넣던 값이 있는 화면에서 옮긴다. 떠날지 먼저 묻는다. */
async function leaveTyped(router: ReturnType<typeof open>["router"], to: string | number) {
  await act(() => (typeof to === "string" ? router.navigate(to) : router.navigate(to)));
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
}

/** 두 문서 사이를 뒤로·앞으로 오간다. left는 잔량(남은 수)이 n일 때 볼 것. */
export function backAndForth(
  cases: {
    name: string;
    paths: [string, string];
    of: (id: number, left: number) => Record<string, unknown>;
    field: string;
    left: (n: number) => Look;
  }[],
) {
  it.each(cases)(
    "$name: 넣다가 떠나면 묻고, 두 문서를 뒤로·앞으로 오가도 새 잔량과 빈 칸으로 연다",
    async ({ paths, of, field, left }) => {
      Object.assign(api.answers, of(1, 5), of(2, 4));
      const { router } = open(paths[0]);
      await sees(left(5));
      await userEvent.setup().type(screen.getByLabelText(field), "3");
      await leaveTyped(router, paths[1]);
      await sees(left(4));
      Object.assign(api.answers, of(1, 2));
      await act(() => router.navigate(-1));
      await sees(left(2));
      expect(screen.getByLabelText(field)).toHaveValue("");
      Object.assign(api.answers, of(2, 1));
      await act(() => router.navigate(1));
      await sees(left(1));
    },
  );
}

/** 인터넷이 끊긴 채 앞서 연 대상으로 돌아간다. path는 id가 -2로 끝나는 대상의 주소. */
export function offlineBack(
  cases: {
    name: string;
    path: string;
    of: (id: number) => Record<string, unknown>;
    field: RegExp;
  }[],
) {
  it.each(cases)(
    "$name: 넣다가 떠나면 묻고, 인터넷이 끊긴 채 다른 대상으로 돌아가면 앞 대상의 폼을 이어 쓰지 않는다",
    async ({ path, of, field }) => {
      Object.assign(api.answers, of(1), of(2));
      const { router } = open(path);
      await screen.findByLabelText(field);
      await act(() => router.navigate(path.replace("-2", "-1")));
      await settle();
      const typed = await screen.findByLabelText(field);
      await userEvent.setup().type(typed, "첫 대상");
      onlineManager.setOnline(false);
      await leaveTyped(router, -1);
      await settle();
      expect(router.createHref(router.state.location)).toBe(path);
      expect(typed).not.toBeInTheDocument();
      expect(screen.getByLabelText(field)).toHaveValue("");
    },
  );
}

/** 열어 둔 화면이 바뀐 내용을 읽어 온다. shows는 그때 보일 새 내용. */
export function rereadShows(cases: (Case & { later: Record<string, unknown>; shows: Look })[]) {
  it.each(cases)("$name → 새 내용이 보이고 넣던 값은 그대로 둔다", async (c) => {
    const { expectKept } = await typeIn(c);
    expect(matches(c.shows)).toBe(false);
    Object.assign(api.answers, c.later);
    comeBack();
    await sees(c.shows);
    await expectKept();
    expect(screen.queryByRole("button", { name: REOPEN })).not.toBeInTheDocument();
  });
}

/** 잔량 2에 5를 넣어 막힌 뒤 잔량이 5로 는다. */
export function leftGrows(
  cases: {
    name: string;
    path: string;
    of: (left: number) => Record<string, unknown>;
    field: string;
    submit: string;
    /** 잔량 2보다 많다는 오류와, 수량이 얼마든 그 오류에 있는 말. */
    over: RegExp;
    error: RegExp;
    /** 잔량 5가 보인다. */
    after: Look;
  }[],
) {
  it.each(cases)("$name: 잔량이 늘면 넣던 수량이 많다는 오류가 사라진다", async (c) => {
    Object.assign(api.answers, c.of(2));
    open(c.path);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(c.field), "5");
    await ui.click(screen.getByRole("button", { name: c.submit }));
    expect(await screen.findByText(c.over)).toBeInTheDocument();
    Object.assign(api.answers, c.of(5));
    comeBack();
    await sees(c.after);
    await waitFor(() => expect(screen.queryByText(c.error)).not.toBeInTheDocument());
  });
}

/** 열어 둔 거래 문서(document-1)의 1번 품목이 케이블에서 OTHER로 바뀐다. 처음 보는 제품과 앞서 읽은 제품을 모두 본다. */
export function productSwapped(
  cases: {
    name: string;
    path: string;
    document: object;
    /** 바뀐 줄에 더 넣을 값. */
    extra?: object;
    field: string;
    submit: string;
    /** 막는 안내와, 다시 열면 보일 새 품목. */
    notice: RegExp;
    after: Look;
  }[],
) {
  it.each(
    cases.flatMap((c) => [
      { ...c, read: false, product: "처음 보는 제품" },
      { ...c, read: true, product: "앞서 읽은 제품" },
    ]),
  )(
    "$name: 같은 품목의 제품이 바뀌면($product) 보내지 못하게 막고, 다시 열면 새 제품으로 넣는다",
    async (c) => {
      const { queryClient, ui, expectKept } = await typeIn({
        path: c.path,
        answers: doc(c.document),
        field: new RegExp(`^${c.field}`),
      });
      if (c.read) queryClient.setQueryData(productKeys.detail(OTHER.id), OTHER);
      Object.assign(
        api.answers,
        doc({ ...c.document, version: 2, lines: [tradeLine(1, OTHER, c.extra)] }),
      );
      comeBack();
      const again = await screen.findByRole("button", { name: REOPEN });
      expect(screen.getByText(c.notice)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: c.submit })).toBeDisabled();
      await expectKept();

      await ui.click(again);
      await sees(c.after);
      expect(screen.getByLabelText(c.field)).toHaveValue("");
      expect(screen.getByRole("button", { name: c.submit })).toBeEnabled();
      expect(screen.queryByRole("button", { name: REOPEN })).not.toBeInTheDocument();
    },
  );
}

interface Sending {
  name: string;
  path: string;
  /** 다시 읽는 API와 보내는 API. */
  api: string;
  post: string;
  of: (left: number) => Record<string, unknown>;
  field: string;
  location: RegExp;
  /** 사유를 꼭 넣는 화면의 칸. */
  reason?: RegExp;
  submit: string;
  /** 남은 것보다 많다는 오류. */
  error: RegExp;
  /** 돌아오면 남은 수량 2가 보인다. */
  after: Look;
}

/** 5개 중 3개를 넣고 보낸다. 서버가 받으면 2개가 남는다. */
async function sendThree(c: Sending, onPosted = () => {}) {
  Object.assign(api.answers, c.of(5), {
    "/warehouse/location": { items: [A01], page: 1, size: 50, totalCount: 1 },
  });
  server.use(
    http.post(`*/api/v1${c.post}`, () => {
      Object.assign(api.answers, c.of(2));
      onPosted();
      return ok({ id: "tx-1" });
    }),
  );
  const { router } = open(c.path);
  const ui = userEvent.setup();
  await ui.type(await screen.findByLabelText(c.field), "3");
  await ui.click(screen.getByRole("combobox", { name: c.location }));
  await ui.click(await screen.findByRole("option", { name: /A-01/ }));
  if (c.reason) await ui.type(screen.getByLabelText(c.reason), "고장");
  api.reads = [];
  const submit = screen.getByRole("button", { name: c.submit });
  const form = submit.closest("form");
  expect(form).toBeInTheDocument();
  const seen = watchForm(c.error);
  await ui.click(submit);
  /** 보낸 폼이 사라지고 만든 처리로 갔다. */
  const moved = () =>
    waitFor(() => {
      expect(router.state.location.pathname).toBe("/stock/transactions/tx-1");
      expect(form).not.toBeInTheDocument();
    });
  return { router, seen, moved };
}

/** 일부만 보낸다. 보낸 뒤 줄어든 잔량 때문에 오류가 보이면 안 된다. */
export function sendsPart(cases: Sending[]) {
  it.each(cases)(
    "$name: 일부만 보내고 돌아오면 남은 수량으로 열고, 보낸 뒤 화면을 옮기기 전에 오류를 보이지 않는다",
    async (c) => {
      let release = () => {};
      const { router, moved } = await sendThree(c, () => {
        release = hold((path) => path !== c.api);
      });
      await waitFor(() => expect(api.reads).toContain(c.api));
      await settle();
      expect(shown()).not.toMatch(c.error);
      release();
      await moved();

      await act(() => router.navigate(c.path));
      await sees(c.after);
    },
  );

  it.each(cases)("$name: 보낸 뒤 화면을 옮기는 사이에도 오류가 잠깐 보이지 않는다", async (c) => {
    const { seen, moved } = await sendThree(c);
    await moved();
    expect(seen()).toBe(false);
  });
}
