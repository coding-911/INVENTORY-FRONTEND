import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
import { notificationPath, targetPath } from "./reviews";

// S-90 승인·확인 대기함. 알림 목록(S-03)은 notification.test.tsx.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const LOAN = "0195f0b2-0000-7000-8000-0000000000b1";
const COUNT = "0195f0b2-0000-7000-8000-0000000009c1";
const CONFIRM_ID = "0195f0b2-0000-7000-8000-0000000009a1";
const APPROVAL_ID = "0195f0b2-0000-7000-8000-0000000009a2";
const DISPOSAL_ID = "0195f0b2-0000-7000-8000-0000000009a3";
const CONFIRM_REQUEST = {
  id: CONFIRM_ID,
  requestType: "UNPLANNED_RECEIPT",
  kind: "CONFIRM",
  target: { type: "STOCK_TRANSACTION", id: TX },
  status: "PENDING",
  summary: "발주 없이 입고 ST-20261201-000001",
  requestedBy: { id: "0195f0b2-0000-7000-8000-000000000002", name: "이입고" },
  requestedAt: "2026-12-01T10:00:00+09:00",
  reviewer: { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" },
  version: 0,
};
const APPROVAL_REQUEST = {
  ...CONFIRM_REQUEST,
  id: APPROVAL_ID,
  requestType: "COUNT_DIFFERENCE",
  kind: "APPROVAL",
  target: { type: "STOCK_COUNT", id: COUNT },
  summary: "실사 차이 · SC-20261201-001 · 수량 차이 1줄",
  version: 3,
};
const DISPOSAL_REQUEST = {
  ...APPROVAL_REQUEST,
  id: DISPOSAL_ID,
  requestType: "DISPOSAL",
  target: { type: "STOCK_TRANSACTION", id: TX },
  summary: "폐기 · ST-20261202-000001 · 3개 · 침수",
  requestedAt: "2026-12-02T10:00:00+09:00",
  version: 1,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = serverMessage(code)) =>
  HttpResponse.json({ status, code, message, data: null }, { status });

let me: Record<string, unknown> = ME;
let requests: Record<string, typeof CONFIRM_REQUEST> = {};
/** 요청 대상의 상세(처리 묶음·대차·실사). 없으면 404. */
let targets: Record<string, unknown> = {};
let urls: URL[] = [];
let posts: { path: string; body: unknown; key: string | null }[] = [];

const target = (id: string) => (targets[id] ? ok(targets[id]) : fail(404, "NOT_FOUND"));

const server = setupServer(
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/admin/review", ({ request }) => {
    const url = new URL(request.url);
    const size = url.searchParams.get("size");
    // 메뉴의 대기 건수(size=5)와 보기 전환의 건수(size=1)는 빼고 대기함 목록 요청만 모은다.
    if (size !== "5" && size !== "1") urls.push(url);
    // 서버처럼 상태(없으면 대기)·구분·내 요청으로 거른다.
    const statuses = url.searchParams.getAll("status");
    const kind = url.searchParams.get("kind");
    const mine = url.searchParams.get("mine") === "true";
    const found = Object.values(requests).filter(
      (r) =>
        (statuses.length ? statuses : ["PENDING"]).includes(r.status) &&
        (!kind || r.kind === kind) &&
        (!mine || r.requestedBy.id === me.id),
    );
    return ok({ items: found, page: 1, size: 50, totalCount: found.length });
  }),
  http.get("*/api/v1/admin/review/:id", ({ params }) => {
    const found = requests[params.id as string];
    return found ? ok(found) : fail(404, "NOT_FOUND", "없는 요청입니다");
  }),
  http.post("*/api/v1/admin/review/:id/:action", async ({ request, params }) => {
    const path = `${params.id as string}/${params.action as string}`;
    posts.push({ path, body: await request.json(), key: request.headers.get("Idempotency-Key") });
    const decided = {
      ...requests[params.id as string]!,
      status: { approve: "APPROVED", reject: "REJECTED", confirm: "CONFIRMED" }[
        params.action as "approve"
      ],
      decidedBy: { id: ME.id, name: ME.name },
      decidedAt: "2026-12-01T11:00:00+09:00",
    };
    requests = { ...requests, [decided.id]: decided };
    return ok(decided);
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) => target(params.id as string)),
  http.get("*/api/v1/loan/:id", ({ params }) => target(params.id as string)),
  http.get("*/api/v1/inventory/stock-count/:id", ({ params }) => target(params.id as string)),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  requests = {};
  targets = {};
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

const queue = () => screen.findByRole("list", { name: "승인·확인 요청 목록" });
/** 오른쪽 상세. 위 보기 전환에도 "승인"이 있어 처리 버튼은 이 안에서 찾는다. */
const detail = () => screen.findByRole("region", { name: "요청 상세" });

describe("S-90 승인·확인 대기함", () => {
  it("APPROVE가 없으면 '내 요청': 보기 전환·처리 버튼이 없고, 끝난 요청까지 최근 순으로 본다", async () => {
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    const router = open("/admin/review");
    expect(await screen.findByRole("heading", { name: "내 요청" })).toBeInTheDocument();
    const row = await within(await queue()).findByRole("link", { name: /ST-20261201-000001/ });
    expect(screen.queryByRole("group", { name: "보기" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("나에게 온 요청만")).not.toBeInTheDocument();
    // 요청한 사람은 나이므로 줄에는 승인자만 쓴다.
    expect(row).toHaveTextContent("승인자 박승인");
    expect(row).not.toHaveTextContent("이입고");
    expect(row).toHaveTextContent("사후 확인");
    expect(urls[0]!.searchParams.getAll("status")).toEqual([
      "PENDING",
      "APPROVED",
      "REJECTED",
      "WITHDRAWN",
      "CONFIRMED",
    ]);
    expect(urls[0]!.searchParams.getAll("sort")).toEqual(["requestedAt,desc"]);
    expect(urls[0]!.searchParams.has("kind")).toBe(false);
    expect(urls[0]!.searchParams.has("mine")).toBe(false);

    await userEvent.setup().click(row);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/review/${CONFIRM_ID}`));
    const panel = await detail();
    expect(
      (await within(panel).findByText("승인자", { selector: "dt" })).nextElementSibling,
    ).toHaveTextContent("박승인");
    expect(
      within(panel).getByText("승인 권한자 누구나 처리합니다. 고른 승인자: 박승인"),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(within(panel).queryByRole("button", { name: "확인" })).not.toBeInTheDocument();
    // 두 단이라 목록이 그대로 있다.
    expect(within(await queue()).getByRole("link", { current: "page" })).toHaveTextContent(
      "ST-20261201-000001",
    );
  });

  it("APPROVE면 '승인 N | 사후 확인 N | 내 요청 N'으로 나눠 보고, 기본은 대기 중인 승인 요청을 오래된 순으로", async () => {
    me = withPermissions("APPROVE");
    requests = {
      [APPROVAL_ID]: APPROVAL_REQUEST,
      [DISPOSAL_ID]: { ...DISPOSAL_REQUEST, reviewer: { id: ME.id, name: ME.name } },
      [CONFIRM_ID]: { ...CONFIRM_REQUEST, requestedBy: { id: ME.id, name: ME.name } },
    };
    const router = open("/admin/review");
    expect(await screen.findByRole("heading", { name: "승인·확인 대기함" })).toBeInTheDocument();
    const views = screen.getByRole("group", { name: "보기" });
    expect(await within(views).findByRole("button", { name: "승인 요청 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await within(views).findByRole("button", { name: "사후 확인 1" })).toBeInTheDocument();
    expect(await within(views).findByRole("button", { name: "내 요청 1" })).toBeInTheDocument();
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]!.searchParams.get("kind")).toBe("APPROVAL");
    expect(urls[0]!.searchParams.has("status")).toBe(false);
    expect(urls[0]!.searchParams.getAll("sort")).toEqual(["requestedAt,asc"]);

    // 고른 승인자가 나인 요청은 "나에게". 처리는 누구나 하므로 걸러 두지 않는다.
    const rows = within(await queue()).getAllByRole("link");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("이입고 → 박승인");
    expect(rows[0]).not.toHaveTextContent("나에게");
    expect(rows[1]).toHaveTextContent("이입고 → 김조회");
    expect(rows[1]).toHaveTextContent("나에게");
    expect(screen.queryByLabelText("나에게 온 요청만")).not.toBeChecked();

    const ui = userEvent.setup();
    await ui.click(within(views).getByRole("button", { name: "사후 확인 1" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("kind")).toBe("CONFIRM"));
    expect(router.state.location.search).toBe("?view=confirm");

    await ui.click(within(views).getByRole("button", { name: "내 요청 1" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("mine")).toBe("true"));
    expect(urls.at(-1)!.searchParams.has("kind")).toBe(false);
    expect(urls.at(-1)!.searchParams.getAll("status")).toHaveLength(5);
    expect(urls.at(-1)!.searchParams.getAll("sort")).toEqual(["requestedAt,desc"]);
    expect(within(await queue()).getByRole("link")).toHaveTextContent("승인자 박승인");
  });

  it("필터·순서는 주소에 담아 보낸다", async () => {
    me = withPermissions("APPROVE");
    const router = open(
      "/admin/review?view=confirm&status=PENDING&status=CONFIRMED&requestType=SERIAL_CHANGE&assignedToMe=true",
    );
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]!.searchParams.getAll("status")).toEqual(["PENDING", "CONFIRMED"]);
    expect(urls[0]!.searchParams.get("kind")).toBe("CONFIRM");
    expect(urls[0]!.searchParams.get("requestType")).toBe("SERIAL_CHANGE");
    expect(urls[0]!.searchParams.get("assignedToMe")).toBe("true");
    expect(screen.getByLabelText("나에게 온 요청만")).toBeChecked();

    const ui = userEvent.setup();
    await ui.click(screen.getByRole("combobox", { name: "순서" }));
    await ui.click(await screen.findByRole("option", { name: "최근 처리부터" }));
    await waitFor(() =>
      expect(urls.at(-1)!.searchParams.getAll("sort")).toEqual(["decidedAt,desc"]),
    );
    expect(router.state.location.search).toContain("sort=decidedAt%2Cdesc");
  });

  it("보기가 없는 옛 주소·연 요청은 그 구분의 대기열을 보인다", async () => {
    me = withPermissions("APPROVE");
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    open(`/admin/review/${CONFIRM_ID}`);
    expect(
      await within(await screen.findByRole("group", { name: "보기" })).findByRole("button", {
        name: /사후 확인/,
        pressed: true,
      }),
    ).toBeInTheDocument();
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("kind")).toBe("CONFIRM"));
  });

  it("줄을 고르면 오른쪽에 열고, 처리하면 다음 건을, 마지막이면 '처리할 요청이 없습니다'", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST, [DISPOSAL_ID]: DISPOSAL_REQUEST };
    const router = open("/admin/review");
    const ui = userEvent.setup();
    expect(await screen.findByText("목록에서 고르세요.")).toBeInTheDocument();
    const rows = within(await queue()).getAllByRole("link");
    await ui.click(rows[0]!);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/review/${APPROVAL_ID}`),
    );
    expect(router.state.location.search).toBe("?view=approval");

    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "승인" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/review/${DISPOSAL_ID}`),
    );
    expect(await screen.findByText("요청을 승인했습니다")).toBeInTheDocument();
    // 처리한 건의 대화상자와 승인 버튼이 없어지므로 다음 건의 제목으로 포커스를 옮긴다.
    const next = await screen.findByRole("heading", { name: "폐기 승인 요청", level: 2 });
    await waitFor(() => expect(next).toHaveFocus());
    await waitFor(async () => expect(within(await queue()).getAllByRole("link")).toHaveLength(1));

    await ui.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/반려 사유/), "사진 없음");
    await ui.click(within(dialog).getByRole("button", { name: "반려" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/review"));
    const none = await screen.findByText("처리할 요청이 없습니다");
    // 남은 건이 없으면 목록 자리로 포커스를 옮긴다.
    await waitFor(() => expect(document.activeElement).toContainElement(none));
    expect(posts.map((p) => p.path)).toEqual([`${APPROVAL_ID}/approve`, `${DISPOSAL_ID}/reject`]);
  });

  it("보던 쪽의 마지막 건이 빠져 쪽이 없어지면 마지막 쪽으로 옮긴다", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
    // 서버처럼 쪽을 나눈다(한 쪽 50건). 2쪽은 비어 있다.
    server.use(
      http.get("*/api/v1/admin/review", ({ request }) => {
        const url = new URL(request.url);
        const page = Number(url.searchParams.get("page") ?? "1");
        const found = Object.values(requests).filter((r) => r.status === "PENDING");
        if (url.searchParams.get("size") !== "5" && url.searchParams.get("size") !== "1")
          urls.push(url);
        return ok({
          items: page === 1 ? found : [],
          page,
          size: 50,
          totalCount: found.length,
        });
      }),
    );
    const router = open("/admin/review?view=approval&page=2");
    expect(
      await within(await queue()).findByRole("link", { name: /SC-20261201-001/ }),
    ).toBeInTheDocument();
    expect(router.state.location.search).not.toContain("page=2");
    expect(urls.at(-1)!.searchParams.get("page") ?? "1").toBe("1");
    expect(screen.queryByText("처리할 요청이 없습니다")).not.toBeInTheDocument();
  });

  it("보기를 바꾸면 그 구분에 없는 요청 유형 필터를 풀고, 요청 유형 칸에는 그 구분의 유형만 보인다", async () => {
    me = withPermissions("APPROVE");
    const router = open("/admin/review?view=approval&requestType=DISPOSAL");
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("requestType")).toBe("DISPOSAL"));
    const ui = userEvent.setup();

    await ui.click(screen.getByRole("combobox", { name: "요청 유형" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["전체", "폐기", "대여 출고", "동급 모델 정산", "실사 차이"]);
    await ui.keyboard("{Escape}");

    const views = screen.getByRole("group", { name: "보기" });
    await ui.click(within(views).getByRole("button", { name: /사후 확인/ }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("kind")).toBe("CONFIRM"));
    expect(urls.at(-1)!.searchParams.has("requestType")).toBe(false);
    expect(router.state.location.search).toBe("?view=confirm");

    // 옛 주소처럼 구분에 맞지 않는 유형이 남아 있어도 늘 0건이 되지 않게 쓰지 않는다.
    cleanup();
    urls = [];
    open("/admin/review?view=approval&requestType=SERIAL_CHANGE");
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("kind")).toBe("APPROVAL"));
    expect(urls.at(-1)!.searchParams.has("requestType")).toBe(false);
  });

  it("끝난 것도 보는 목록에서는 처리해도 그 요청에 머문다", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST, [DISPOSAL_ID]: DISPOSAL_REQUEST };
    const router = open(
      `/admin/review/${APPROVAL_ID}?view=approval&status=PENDING&status=APPROVED`,
    );
    const ui = userEvent.setup();
    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "승인" }));
    expect(
      await within(await detail()).findByText("승인됨", { selector: ".MuiChip-label" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/admin/review/${APPROVAL_ID}`);
    // 승인 버튼과 대화상자가 함께 없어지므로 그 요청의 제목으로 포커스를 옮긴다(화면 처음으로 가지 않게).
    const title = screen.getByRole("heading", { name: "실사 차이 승인 요청", level: 2 });
    await waitFor(() => expect(title).toHaveFocus());
  });

  it("거둔 요청은 목록과 상세에서 '거둠', 요청자가 스스로 반려한 것은 '반려됨'", async () => {
    const rejected = {
      ...APPROVAL_REQUEST,
      status: "REJECTED",
      requestedBy: { id: ME.id, name: ME.name },
      decidedBy: { id: ME.id, name: ME.name },
      decidedAt: "2026-12-01T15:04:00+09:00",
    };
    const withdrawn = { ...rejected, status: "WITHDRAWN", decisionReason: "실사 취소: 다시 준비" };
    const ownRejected = {
      ...rejected,
      id: DISPOSAL_ID,
      summary: "실사 차이 · SC-20261202-001 · 수량 차이 1줄",
      requestedAt: "2026-12-02T10:00:00+09:00",
      decisionReason: "수량 다시",
    };
    requests = { [APPROVAL_ID]: withdrawn, [DISPOSAL_ID]: ownRejected };
    open(`/admin/review/${APPROVAL_ID}`);
    const rows = within(await queue());
    expect(await rows.findByRole("link", { name: /SC-20261201-001/ })).toHaveTextContent("거둠");
    const own = rows.getByRole("link", { name: /SC-20261202-001/ });
    expect(own).toHaveTextContent("반려됨");
    expect(own).not.toHaveTextContent("거둠");
    const panel = await detail();
    expect(
      await within(panel).findByText("거둠", { selector: ".MuiChip-label" }),
    ).toBeInTheDocument();
    expect(within(panel).queryByText("반려됨")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "요청 거두기" })).not.toBeInTheDocument();
  });

  it("RL4 요청한 사람은 대기 중인 승인 요청을 거두고, 남의 요청·확인 요청에는 거두기가 없다", async () => {
    const mine = { ...APPROVAL_REQUEST, requestedBy: { id: ME.id, name: ME.name } };
    requests = { [APPROVAL_ID]: mine, [DISPOSAL_ID]: DISPOSAL_REQUEST };
    const sent: { body: unknown; key: string | null }[] = [];
    server.use(
      http.post("*/api/v1/admin/review/:id/withdraw", async ({ request }) => {
        sent.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
        requests = { ...requests, [APPROVAL_ID]: { ...mine, status: "WITHDRAWN", version: 4 } };
        return ok(requests[APPROVAL_ID]);
      }),
    );
    open(`/admin/review/${APPROVAL_ID}`);
    const ui = userEvent.setup();
    const panel = await detail();
    // APPROVE가 없어도 내 요청은 거둔다. 승인·반려 버튼은 없다.
    await ui.click(await within(panel).findByRole("button", { name: "요청 거두기" }));
    expect(within(panel).queryByRole("button", { name: "승인" })).not.toBeInTheDocument();
    const dialog = await screen.findByRole("dialog", { name: "요청 거두기" });
    await ui.type(within(dialog).getByLabelText("사유 (선택)"), "수량을 다시 센다");
    await ui.click(within(dialog).getByRole("button", { name: "요청 거두기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 3, reason: "수량을 다시 센다" });
    expect(sent[0]!.key).toBeTruthy();
    expect(await screen.findByText("요청을 거뒀습니다")).toBeInTheDocument();
    expect(
      await within(await detail()).findByText("거둠", { selector: ".MuiChip-label" }),
    ).toBeInTheDocument();
  });

  it("RL4 승인자라도 남이 올린 요청에는 거두기가 없고, 확인 요청은 요청한 사람에게도 없다", async () => {
    me = withPermissions("APPROVE");
    requests = {
      [APPROVAL_ID]: APPROVAL_REQUEST,
      [CONFIRM_ID]: { ...CONFIRM_REQUEST, requestedBy: { id: ME.id, name: ME.name } },
    };
    open(`/admin/review/${APPROVAL_ID}`);
    const panel = await detail();
    await within(panel).findByRole("button", { name: "승인" });
    expect(within(panel).queryByRole("button", { name: "요청 거두기" })).not.toBeInTheDocument();
  });

  it("처리한 뒤 앞 쪽을 못 읽으면 다시 시도하지 않고 바로 목록으로 간다", async () => {
    me = withPermissions("APPROVE");
    requests = { [DISPOSAL_ID]: DISPOSAL_REQUEST };
    let previousReads = 0;
    server.use(
      http.get("*/api/v1/admin/review", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("page") === "1" && url.searchParams.get("size") === "20") {
          previousReads += 1;
          return fail(500, "INTERNAL_ERROR");
        }
        const found = Object.values(requests).filter((r) => r.status === "PENDING");
        return ok({ items: found, page: 2, size: 20, totalCount: 20 + found.length });
      }),
    );
    const router = open(`/admin/review/${DISPOSAL_ID}?view=approval&size=20&page=2`);
    // 목록으로 옮긴 때까지 앞 쪽을 읽은 수(옮긴 뒤 목록이 그 쪽을 읽는 것은 따로다).
    let readsWhenLeft: number | undefined;
    router.subscribe((state) => {
      if (state.location.pathname === "/admin/review") readsWhenLeft ??= previousReads;
    });
    const ui = userEvent.setup();
    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "승인" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/review"));
    expect(readsWhenLeft).toBe(1);
  });

  it("마지막 쪽의 하나 남은 요청을 처리하면 앞 쪽의 마지막 건을 열고 주소의 쪽도 맞춘다", async () => {
    me = withPermissions("APPROVE");
    // 한 쪽 20건: 1쪽은 오래된 폐기 19건과 실사 차이(1쪽의 마지막), 2쪽은 폐기 하나.
    const older = Array.from({ length: 19 }, (_, i) => {
      const day = String(i + 1).padStart(2, "0");
      return {
        ...DISPOSAL_REQUEST,
        id: `0195f0b2-0000-7000-8000-0000000008${day}`,
        requestedAt: `2026-11-${day}T10:00:00+09:00`,
        summary: `폐기 · ST-202611${day}-000001 · 1개 · 파손`,
      };
    });
    requests = {
      ...Object.fromEntries(older.map((r) => [r.id, r])),
      [APPROVAL_ID]: APPROVAL_REQUEST,
      [DISPOSAL_ID]: DISPOSAL_REQUEST,
    };
    // 서버처럼 오래된 순으로 쪽을 나눈다.
    server.use(
      http.get("*/api/v1/admin/review", ({ request }) => {
        const url = new URL(request.url);
        const page = Number(url.searchParams.get("page") ?? "1");
        const size = Number(url.searchParams.get("size") ?? "50");
        const found = Object.values(requests)
          .filter((r) => r.status === "PENDING")
          .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
        return ok({
          items: found.slice((page - 1) * size, page * size),
          page,
          size,
          totalCount: found.length,
        });
      }),
    );
    const router = open(`/admin/review/${DISPOSAL_ID}?view=approval&size=20&page=2`);
    const ui = userEvent.setup();
    expect(
      (await within(await queue()).findAllByRole("link")).map((row) => row.textContent),
    ).toEqual([expect.stringContaining("ST-20261202-000001")]);
    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "승인" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/review/${APPROVAL_ID}`),
    );
    expect(new URLSearchParams(router.state.location.search).get("page")).toBe("1");
    const title = await screen.findByRole("heading", { name: "실사 차이 승인 요청", level: 2 });
    await waitFor(() => expect(title).toHaveFocus());
    expect(
      await within(await queue()).findByRole("link", { name: /SC-20261201-001/ }),
    ).toHaveAttribute("aria-current", "page");
    expect(posts.map((p) => p.path)).toEqual([`${DISPOSAL_ID}/approve`]);
  });

  it('상세의 "← 목록"으로 돌아가면 방금 본 줄을 보이고 그 줄로 포커스를 옮긴다', async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST, [DISPOSAL_ID]: DISPOSAL_REQUEST };
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const router = open(`/admin/review/${DISPOSAL_ID}?view=approval`);
      const ui = userEvent.setup();
      await within(await detail()).findByRole("button", { name: "승인" });
      await ui.click(screen.getByRole("link", { name: "← 목록" }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/admin/review"));
      expect(router.state.location.search).toBe("?view=approval");
      const row = within(await queue()).getByRole("link", { name: /ST-20261202-000001/ });
      await waitFor(() => expect(row).toHaveFocus());
      await waitFor(() => expect(scrolled).toEqual([row]));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("확인 요청은 확인으로 처리한다(중복 요청 키 없음)", async () => {
    me = withPermissions("APPROVE");
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    const router = open(`/admin/review/${CONFIRM_ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "확인" }));
    expect(screen.queryByRole("button", { name: "승인" })).not.toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모 (선택)"), "실물 확인함");
    await ui.click(within(dialog).getByRole("button", { name: "확인" }));

    expect(await screen.findByText("요청을 확인했습니다")).toBeInTheDocument();
    expect(await screen.findByText("처리할 요청이 없습니다")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/review");
    expect(router.state.location.search).toBe("?view=confirm");
    expect(posts).toEqual([
      { path: `${CONFIRM_ID}/confirm`, body: { version: 0, note: "실물 확인함" }, key: null },
    ]);
  });

  it("확인의 응답을 못 받으면 키가 없는 동작으로 안내하고, 닫으면 처리된 상태를 다시 읽는다", async () => {
    me = withPermissions("APPROVE");
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    let sends = 0;
    server.use(
      http.post("*/api/v1/admin/review/:id/confirm", () => {
        sends += 1;
        if (sends > 1) return fail(400, "REVIEW_ALREADY_DECIDED");
        requests = { [CONFIRM_ID]: { ...CONFIRM_REQUEST, status: "CONFIRMED" } };
        return HttpResponse.error();
      }),
    );
    open(`/admin/review/${CONFIRM_ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "확인" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "확인" }));
    expect(
      await within(dialog).findByText(/다시 보내기 전에 결과를 확인해 주세요/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/같은 버튼을 다시 누르세요/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "요청 상세 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/admin/review/${CONFIRM_ID}`,
    );

    await ui.click(within(dialog).getByRole("button", { name: "확인" }));
    expect(await within(dialog).findByText("이미 처리된 승인·확인 요청입니다")).toBeInTheDocument();
    expect(screen.getByText("대기", { selector: ".MuiChip-label" })).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("확인됨", { selector: ".MuiChip-label" })).toBeInTheDocument();
  });

  it.each(["승인", "반려"])(
    "%s의 응답을 못 받으면 처리 이력이 아닌 요청 상세에서 반영됐는지 보게 한다",
    async (decision) => {
      me = withPermissions("APPROVE");
      requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
      server.use(
        http.post(`*/api/v1/admin/review/:id/${decision === "승인" ? "approve" : "reject"}`, () =>
          HttpResponse.error(),
        ),
      );
      open(`/admin/review/${APPROVAL_ID}`);
      const ui = userEvent.setup();
      await ui.click(await within(await detail()).findByRole("button", { name: decision }));
      const dialog = await screen.findByRole("dialog");
      if (decision === "반려") await ui.type(within(dialog).getByLabelText(/반려 사유/), "다시 셈");
      await ui.click(within(dialog).getByRole("button", { name: decision }));
      expect(
        await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 요청 상세에서 반영됐는지/),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("link", { name: "요청 상세 새 탭으로 열기" }),
      ).toHaveAttribute("href", `/admin/review/${APPROVAL_ID}`);
      expect(within(dialog).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    },
  );

  it("승인 요청의 반려는 사유가 필요하고 중복 요청 키를 보낸다", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
    open(`/admin/review/${APPROVAL_ID}`);
    const ui = userEvent.setup();
    expect(await within(await detail()).findByRole("button", { name: "승인" })).toBeInTheDocument();
    // 실사 차이는 실사 상세(S-81)로 간다.
    expect(screen.getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      `/stock/count/${COUNT}`,
    );
    await ui.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "반려" }));
    expect(await within(dialog).findByText("반려 사유를 넣어 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await ui.type(within(dialog).getByLabelText(/반려 사유/), "수량 다시 세기");
    await ui.click(within(dialog).getByRole("button", { name: "반려" }));

    expect(await screen.findByText("요청을 반려했습니다")).toBeInTheDocument();
    expect(posts[0]).toMatchObject({
      path: `${APPROVAL_ID}/reject`,
      body: { version: 3, reason: "수량 다시 세기" },
    });
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("승인의 응답을 잃은 뒤 연 채 다시 읽어 와도 같은 버튼이 같은 요청을 보낸다", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
    const approvals: { body: unknown; key: string | null }[] = [];
    server.use(
      http.post("*/api/v1/admin/review/:id/approve", async ({ request }) => {
        approvals.push({
          body: await request.json(),
          key: request.headers.get("Idempotency-Key"),
        });
        requests = { [APPROVAL_ID]: { ...APPROVAL_REQUEST, status: "APPROVED", version: 4 } };
        return approvals.length === 1 ? HttpResponse.error() : ok(requests[APPROVAL_ID]);
      }),
    );
    open(`/admin/review/${APPROVAL_ID}`);
    const ui = userEvent.setup();
    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "승인" });
    await ui.click(submit);
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByText("승인됨", { selector: ".MuiChip-label" })).toBeInTheDocument();
    focusManager.setFocused(undefined);
    await ui.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(approvals).toHaveLength(2);
    expect(approvals[1]).toEqual(approvals[0]);
  });

  it("이미 처리된 요청이면 이유를 알린다", async () => {
    me = withPermissions("APPROVE");
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
    server.use(
      http.post("*/api/v1/admin/review/:id/approve", () => fail(409, "REVIEW_ALREADY_DECIDED")),
    );
    open(`/admin/review/${APPROVAL_ID}`);
    const ui = userEvent.setup();
    await ui.click(await within(await detail()).findByRole("button", { name: "승인" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "승인" }));
    expect(await within(dialog).findByText("이미 처리된 승인·확인 요청입니다")).toBeInTheDocument();
  });
});

describe("S-90 승인할 내용(대상 요약)", () => {
  const PRODUCT_A = { id: "p-a", itemCode: "UPS-10K", productName: "UPS 10kVA" };
  const PRODUCT_B = { id: "p-b", itemCode: "UPS-10K-N", productName: "UPS 10kVA 신형" };
  const LOCATION = { id: "l-1", locationCode: "A-01", locationName: "본사 1열" };

  /** 요청 상세를 열고 "승인할 내용"(또는 "확인할 내용") 칸을 돌려준다. */
  async function summaryOf(request: typeof CONFIRM_REQUEST, title = "승인할 내용") {
    me = withPermissions("APPROVE");
    requests = { [request.id]: request };
    open(`/admin/review/${request.id}`);
    return screen.findByRole("region", { name: title });
  }

  it("폐기: 처리할 줄(수량·시리얼·위치)과 사유, 버튼은 요약 바로 아래", async () => {
    targets = {
      [TX]: {
        id: TX,
        transactionType: "DISPOSAL",
        status: "DRAFT",
        reason: "침수",
        lines: [
          {
            id: "e1",
            lineNo: 1,
            itemCodeSnapshot: "UPS-10K",
            productNameSnapshot: "UPS 10kVA",
            quantityDelta: -1,
            equipment: { id: "eq-1", serialNo: "SN-001" },
            location: LOCATION,
          },
          {
            id: "e2",
            lineNo: 2,
            itemCodeSnapshot: "BAT-12V",
            productNameSnapshot: "배터리",
            quantityDelta: -2,
            location: LOCATION,
          },
        ],
      },
    };
    const summary = await summaryOf(DISPOSAL_REQUEST);
    const table = await within(summary).findByRole("table", { name: "폐기할 품목" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("UPS-10K");
    expect(rows[1]).toHaveTextContent("SN-001");
    expect(rows[1]).toHaveTextContent("A-01 본사 1열");
    expect(within(rows[2]!).getAllByRole("cell")[2]).toHaveTextContent(/^2$/);
    expect(
      within(summary).getByText("사유", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("침수");
    const approve = within(await detail()).getByRole("button", { name: "승인" });
    expect(
      summary.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      approve.compareDocumentPosition(screen.getByText("요청한 사람", { selector: "dt" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("발주 없이 입고: 입고한 줄·업체·사유", async () => {
    targets = {
      [TX]: {
        id: TX,
        transactionType: "UNPLANNED_RECEIPT",
        status: "POSTED",
        counterpartyPartner: { id: "pt-1", partnerName: "한빛전기" },
        reasonCode: "SAMPLE",
        reason: "시연용",
        lines: [
          {
            id: "e1",
            lineNo: 1,
            itemCodeSnapshot: "UPS-10K",
            productNameSnapshot: "UPS 10kVA",
            quantityDelta: 3,
            location: LOCATION,
          },
        ],
      },
    };
    const summary = await summaryOf(CONFIRM_REQUEST, "확인할 내용");
    expect(await within(summary).findByRole("table", { name: "입고한 품목" })).toHaveTextContent(
      "UPS 10kVA",
    );
    expect(
      within(summary).getByText("업체", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("한빛전기");
    expect(
      within(summary).getByText("사유", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("샘플 — 시연용");
  });

  it("대여 출고: 대차 품목·업체·기한", async () => {
    targets = {
      [LOAN]: {
        id: LOAN,
        loanNo: "LN-20261201-001",
        direction: "OUT",
        partner: { id: "pt-2", partnerName: "가온시스템" },
        dueDate: "2026-12-31",
        lines: [{ id: "ll-1", lineNo: 1, product: PRODUCT_A, quantity: 2 }],
      },
    };
    const summary = await summaryOf({
      ...APPROVAL_REQUEST,
      requestType: "LOAN_OUT",
      target: { type: "LOAN_DOCUMENT", id: LOAN },
      summary: "대여 LN-20261201-001 · 가온시스템 · 품목 1줄",
    });
    expect(await within(summary).findByRole("table", { name: "대여할 품목" })).toHaveTextContent(
      "UPS-10KUPS 10kVA2",
    );
    expect(
      within(summary).getByText("업체", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("가온시스템");
    expect(
      within(summary).getByText("기한", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("2026-12-31");
  });

  it("동급 모델 정산: 승인 대기 정산 줄만 '원래 제품 → 대체 제품'으로", async () => {
    targets = {
      [LOAN]: {
        id: LOAN,
        loanNo: "LN-20261201-001",
        direction: "IN",
        partner: { id: "pt-2", partnerName: "가온시스템" },
        lines: [{ id: "ll-1", lineNo: 1, product: PRODUCT_A, quantity: 2 }],
        settlements: [
          { id: "s-1", lineNo: 1, product: PRODUCT_A, quantity: 1, status: "POSTED" },
          { id: "s-2", lineNo: 1, product: PRODUCT_B, quantity: 1, status: "PENDING_APPROVAL" },
        ],
      },
    };
    const summary = await summaryOf({
      ...APPROVAL_REQUEST,
      requestType: "EQUIVALENT_SETTLEMENT",
      target: { type: "LOAN_DOCUMENT", id: LOAN },
      summary: "LN-20261201-001 동급 모델 정산: UPS-10K → UPS-10K-N 1개",
    });
    const table = await within(summary).findByRole("table", { name: "승인할 정산" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("UPS-10K UPS 10kVA→UPS-10K-N UPS 10kVA 신형1");
  });

  it("동급 모델 정산: 처리가 끝난 요청도 그 요청으로 만든 정산 줄을 보인다", async () => {
    targets = {
      [LOAN]: {
        id: LOAN,
        loanNo: "LN-20261201-001",
        direction: "IN",
        partner: { id: "pt-2", partnerName: "가온시스템" },
        lines: [{ id: "ll-1", lineNo: 1, product: PRODUCT_A, quantity: 3 }],
        settlements: [
          {
            id: "s-1",
            lineNo: 1,
            product: PRODUCT_B,
            quantity: 1,
            status: "WITHDRAWN",
            reviewRequestId: "other-request",
          },
          {
            id: "s-2",
            lineNo: 1,
            product: PRODUCT_B,
            quantity: 2,
            status: "POSTED",
            reviewRequestId: APPROVAL_ID,
          },
          // 다음 요청의 승인 대기 줄은 끝난 요청에 섞이지 않는다.
          { id: "s-3", lineNo: 1, product: PRODUCT_B, quantity: 1, status: "PENDING_APPROVAL" },
        ],
      },
    };
    const summary = await summaryOf({
      ...APPROVAL_REQUEST,
      requestType: "EQUIVALENT_SETTLEMENT",
      target: { type: "LOAN_DOCUMENT", id: LOAN },
      status: "APPROVED",
      summary: "LN-20261201-001 동급 모델 정산: UPS-10K → UPS-10K-N 2개",
    });
    const table = await within(summary).findByRole("table", { name: "요청한 정산" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("UPS-10K UPS 10kVA→UPS-10K-N UPS 10kVA 신형2");
  });

  it("실사 차이: 차이가 있는 줄과 어긋난 시리얼만", async () => {
    const line = {
      product: PRODUCT_A,
      location: LOCATION,
      bookQuantity: 2,
      countedQuantity: 2,
      difference: 0,
      serials: [],
    };
    targets = {
      [COUNT]: {
        id: COUNT,
        countNo: "SC-20261201-001",
        status: "REVIEW",
        lines: [
          { ...line, id: "c-1" },
          { ...line, id: "c-2", product: PRODUCT_B, countedQuantity: 1, difference: -1 },
          {
            ...line,
            id: "c-3",
            product: { id: "p-c", itemCode: "PDU-01", productName: "PDU" },
            serials: [
              { serialNo: "SN-1", result: "MATCHED" },
              { serialNo: "SN-9", result: "MISSING" },
              { serialNo: "SN-7", result: "UNEXPECTED" },
            ],
          },
          { ...line, id: "c-4", countedQuantity: null, difference: null },
        ],
      },
    };
    const summary = await summaryOf(APPROVAL_REQUEST);
    const table = await within(summary).findByRole("table", { name: "차이가 있는 품목" });
    const rows = within(table).getAllByRole("row");
    // 머리, 차이 줄 둘, 시리얼이 어긋난 줄 아래의 시리얼 차이 한 줄.
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent("UPS-10K-N");
    expect(rows[1]).toHaveTextContent("−1");
    expect(rows[2]).toHaveTextContent("PDU-01");
    expect(rows[3]).toHaveTextContent("시리얼 차이: 장부에만 있음 SN-9 · 실물에만 있음 SN-7");
    expect(table).not.toHaveTextContent("SN-1");
  });

  it('표는 상세 칸(1280 폭에서 약 590px)에 들어가게 줄바꿈하되 코드는 "-" 뒤에서만, 숫자는 한 줄로 둔다', async () => {
    const name = "Dell PowerEdge R760 랙서버 2U 듀얼 CPU";
    targets = {
      [COUNT]: {
        id: COUNT,
        countNo: "SC-20261201-001",
        status: "REVIEW",
        lines: [
          {
            id: "c-1",
            product: { id: "p-d", itemCode: "SRV-R760", productName: name },
            location: { id: "l-2", locationCode: "AQU4597-RACK-07-SHELF-3" },
            bookQuantity: 3,
            countedQuantity: 1,
            difference: -2,
            serials: [
              { serialNo: "SQU459711-0001-ABCDEFG", result: "MISSING" },
              { serialNo: "XQU459711-0002-HIJKLMN", result: "UNEXPECTED" },
            ],
          },
        ],
      },
    };
    const summary = await summaryOf(APPROVAL_REQUEST);
    const table = await within(summary).findByRole("table", { name: "차이가 있는 품목" });
    expect(table).not.toHaveStyle({ whiteSpace: "nowrap" });
    // 시리얼 차이는 열이 아니라 그 줄 아래 한 줄이다(표가 넓어지지 않게).
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Item Code", "제품명", "위치", "장부", "실물", "차이"]);
    const [, line, serials] = within(table).getAllByRole("row");
    const cells = within(line!).getAllByRole("cell");
    expect(cells.map((c) => c.dataset.label)).toEqual([
      "Item Code",
      "제품명",
      "위치",
      "장부",
      "실물",
      "차이",
    ]);
    // 코드(Item Code·위치·시리얼)는 "-" 뒤에서만 줄을 바꾼다: 글자 중간에서 끊기면 다른 코드로 읽힌다.
    const breaksOnlyAfterHyphens = (cell: HTMLElement, code: string) => {
      const span = [...cell.querySelectorAll("span")].find((el) => el.textContent === code)!;
      expect(span).toHaveStyle({ overflowWrap: "normal", wordBreak: "normal" });
      expect(span.querySelectorAll("wbr")).toHaveLength(code.split("-").length - 1);
      expect(span.innerHTML.replace(/<wbr>/g, "")).toBe(code);
    };
    expect(cells[0]).not.toHaveStyle({ whiteSpace: "nowrap" });
    breaksOnlyAfterHyphens(cells[2]!, "AQU4597-RACK-07-SHELF-3");
    expect(cells[1]).toHaveTextContent(name);
    expect(cells[1]).toHaveStyle({ overflowWrap: "anywhere" });
    expect(cells[2]).toHaveStyle({ overflowWrap: "anywhere" });
    expect(cells[5]).toHaveStyle({ whiteSpace: "nowrap" });
    const serialCell = within(serials!).getByRole("cell");
    expect(serialCell).toHaveAttribute("colspan", "6");
    expect(serialCell).toHaveStyle({ overflowWrap: "anywhere" });
    expect(serialCell).toHaveTextContent(
      "시리얼 차이: 장부에만 있음 SQU459711-0001-ABCDEFG · 실물에만 있음 XQU459711-0002-HIJKLMN",
    );
    breaksOnlyAfterHyphens(serialCell, "SQU459711-0001-ABCDEFG");
    breaksOnlyAfterHyphens(serialCell, "XQU459711-0002-HIJKLMN");
  });

  it("시리얼 변경: 요약의 '전 → 후'를 크게 보이고 장비로 가는 링크", async () => {
    const summary = await summaryOf(
      {
        ...CONFIRM_REQUEST,
        requestType: "SERIAL_CHANGE",
        target: { type: "EQUIPMENT", id: TX },
        summary: "시리얼 SN-OLD → SN-NEW",
      },
      "확인할 내용",
    );
    expect(within(summary).getByText("시리얼 SN-OLD → SN-NEW")).toHaveClass("MuiTypography-h6");
    expect(within(summary).getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      `/equipment/${TX}`,
    );
  });

  it("대차 기한 변경: 요청마다 그 변경의 '전 → 후'·사유·바꾼 사람과 지금 기한", async () => {
    targets = {
      [LOAN]: {
        id: LOAN,
        loanNo: "LN-20261201-001",
        changes: [
          {
            field: "dueDate",
            oldValue: "2026-11-30",
            newValue: "2026-12-15",
            reason: "첫 연장",
            changedAt: "2026-11-20T10:00:00+09:00",
          },
          { field: "note", reason: "메모", changedAt: "2026-12-02T10:00:00+09:00" },
          {
            field: "dueDate",
            oldValue: "2026-12-15",
            newValue: "2026-12-31",
            reason: "고객 요청",
            changedBy: { name: "이입고" },
            // 서버 시계가 조금 달라 요청 시각보다 살짝 앞서 적혀도 이 요청을 만든 변경이다.
            changedAt: "2026-12-01T09:59:59.900+09:00",
          },
          // 확인 전에 한 번 더 바꾼 것은 다른 요청이 확인한다.
          {
            field: "dueDate",
            oldValue: "2026-12-31",
            newValue: "2027-01-20",
            reason: "2차 연장",
            changedBy: { name: "최재고" },
            changedAt: "2026-12-03T09:00:00+09:00",
          },
        ],
        dueDate: "2027-01-20",
      },
    };
    const summary = await summaryOf(
      {
        ...CONFIRM_REQUEST,
        requestType: "LOAN_DUE_CHANGE",
        target: { type: "LOAN_DOCUMENT", id: LOAN },
        summary: "LN-20261201-001 기한 2026-12-15 → 2026-12-31",
      },
      "확인할 내용",
    );
    expect(
      await within(summary).findByText("LN-20261201-001 기한 2026-12-15 → 2026-12-31"),
    ).toHaveClass("MuiTypography-h6");
    expect(
      (await within(summary).findByText("사유", { selector: "dt" })).nextElementSibling,
    ).toHaveTextContent("고객 요청");
    expect(
      within(summary).getByText("바꾼 사람", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("이입고 · 2026-12-01 09:59");
    expect(summary).not.toHaveTextContent("첫 연장");
    expect(summary).not.toHaveTextContent("2차 연장");
    expect(
      within(summary).getByText("지금 기한", { selector: "dt" }).nextElementSibling,
    ).toHaveTextContent("2027-01-20");
    const info = await detail();
    expect(within(info).getByText("내용", { selector: "dt" }).nextElementSibling).toHaveTextContent(
      "LN-20261201-001 기한 2026-12-15 → 2026-12-31",
    );
  });

  it("대상을 못 읽으면 요청 요약 한 줄과 대상 보기로 물러선다", async () => {
    server.use(http.get("*/api/v1/inventory/stock-transaction/:id", () => fail(403, "FORBIDDEN")));
    const summary = await summaryOf(DISPOSAL_REQUEST);
    expect(
      await within(summary).findByText("대상 내용을 불러오지 못해 요청 요약만 보입니다."),
    ).toBeInTheDocument();
    expect(within(summary).getByText(DISPOSAL_REQUEST.summary)).toBeInTheDocument();
    expect(within(summary).getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
  });
});

describe("알림·요청이 여는 화면", () => {
  // 백엔드 Notification·ReviewRequests가 만드는 종류 전부.
  it.each([
    ["REVIEW_REQUESTED", "REVIEW_REQUEST", "/admin/review/"],
    ["REVIEW_REJECTED", "REVIEW_REQUEST", "/admin/review/"],
    // 실사 담당자가 받는 반려 알림과 승인 알림은 대상 자체로 간다(요청은 APPROVE가 없으면 404).
    ["REVIEW_REJECTED", "STOCK_COUNT", "/stock/count/"],
    ["REVIEW_APPROVED", "STOCK_TRANSACTION", "/stock/transactions/"],
    ["REVIEW_APPROVED", "LOAN_DOCUMENT", "/stock/loans/"],
    ["ALLOCATION_RELEASED", "ALLOCATION", "/allocations/"],
    ["WARRANTY_EXPIRING", "EQUIPMENT", "/equipment/"],
    ["ATTACHMENT_MISSING", "TRADE_DOCUMENT", "/trade-documents/"],
  ])("알림 %s(%s)은 %s", (notificationType, type, path) => {
    expect(notificationPath({ notificationType, target: { type, id: TX } })).toBe(path + TX);
  });

  it("대상이 없는 알림: 정합성 점검은 점검 결과로, 여러 대의 보증 만료는 만료 30일 안 목록으로", () => {
    expect(notificationPath({ notificationType: "INTEGRITY_ALERT" })).toBe("/admin/integrity");
    expect(notificationPath({ notificationType: "WARRANTY_EXPIRING" })).toBe(
      "/warranty?expiringWithinDays=30",
    );
  });

  it.each([
    ["STOCK_TRANSACTION", "/stock/transactions/"],
    ["STOCK_COUNT", "/stock/count/"],
    ["LOAN_DOCUMENT", "/stock/loans/"],
    ["EQUIPMENT", "/equipment/"],
  ])("요청 대상 %s는 %s", (type, path) => {
    expect(targetPath({ type, id: TX })).toBe(path + TX);
  });

  it("모르는 대상은 갈 화면이 없다", () => {
    expect(targetPath({ type: "UNKNOWN", id: TX })).toBeUndefined();
    expect(targetPath({ type: "ALLOCATION" })).toBeUndefined();
  });
});
