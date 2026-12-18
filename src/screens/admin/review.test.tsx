import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
import { notificationPath, targetPath } from "./reviews";

// S-90 승인·확인 대기함, S-03 알림.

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
const CONFIRM_ID = "0195f0b2-0000-7000-8000-0000000009a1";
const APPROVAL_ID = "0195f0b2-0000-7000-8000-0000000009a2";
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
  target: { type: "STOCK_COUNT", id: "0195f0b2-0000-7000-8000-0000000009c1" },
  summary: "실사 차이 -1",
  version: 3,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = serverMessage(code)) =>
  HttpResponse.json({ status, code, message, data: null }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let requests: Record<string, typeof CONFIRM_REQUEST> = {};
let urls: URL[] = [];
let posts: { path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/admin/review", ({ request }) => {
    const url = new URL(request.url);
    // 메뉴의 대기 건수(size=5)는 빼고 대기함 목록 요청만 모은다.
    if (url.searchParams.get("size") !== "5") urls.push(url);
    return page(Object.values(requests));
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
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  requests = {};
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

describe("S-90 승인·확인 대기함", () => {
  it("APPROVE가 없어도 목록을 본다. 내 요청만 오므로 '내가 낸 요청만'과 처리 버튼은 없다", async () => {
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    const router = open("/admin/review");
    const link = await screen.findByRole("link", { name: CONFIRM_REQUEST.summary });
    expect(screen.queryByLabelText("내가 낸 요청만")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("나에게 온 요청만")).not.toBeInTheDocument();
    expect(screen.getByRole("table", { name: "승인·확인 요청 목록" })).toHaveTextContent("박승인");
    // 상태를 고르지 않으면 서버 기본값(대기)을 쓴다.
    expect(urls[0]!.searchParams.has("status")).toBe(false);

    await userEvent.setup().click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/review/${CONFIRM_ID}`));
    expect(
      (await screen.findByText("승인자", { selector: "dt" })).nextElementSibling,
    ).toHaveTextContent("박승인");
    expect(screen.getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(screen.queryByRole("button", { name: "확인" })).not.toBeInTheDocument();
  });

  it("줄 어디를 눌러도 상세로 가고, 기본은 최근 요청부터다", async () => {
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    const router = open("/admin/review");
    const ui = userEvent.setup();
    await screen.findByText("이입고");
    await ui.click(screen.getByRole("button", { name: "요청한 때" }));
    await waitFor(() =>
      expect(urls.at(-1)!.searchParams.getAll("sort")).toEqual(["requestedAt,asc"]),
    );
    await ui.click(screen.getByRole("button", { name: "처리한 때" }));
    await waitFor(() =>
      expect(urls.at(-1)!.searchParams.getAll("sort")).toEqual(["decidedAt,desc"]),
    );
    await ui.click(await screen.findByText("이입고"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/review/${CONFIRM_ID}`));
  });

  it("필터는 주소에 담아 보낸다", async () => {
    me = withPermissions("APPROVE");
    open("/admin/review?status=PENDING&status=CONFIRMED&kind=CONFIRM&mine=true&assignedToMe=true");
    await screen.findByRole("table", { name: "승인·확인 요청 목록" });
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]!.searchParams.getAll("status")).toEqual(["PENDING", "CONFIRMED"]);
    expect(urls[0]!.searchParams.get("kind")).toBe("CONFIRM");
    expect(urls[0]!.searchParams.get("mine")).toBe("true");
    expect(urls[0]!.searchParams.get("assignedToMe")).toBe("true");
    expect(screen.getByLabelText("내가 낸 요청만")).toBeChecked();
    expect(screen.getByLabelText("나에게 온 요청만")).toBeChecked();
  });

  it("확인 요청은 확인으로 처리한다(중복 요청 키 없음)", async () => {
    me = withPermissions("APPROVE");
    requests = { [CONFIRM_ID]: CONFIRM_REQUEST };
    open(`/admin/review/${CONFIRM_ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "확인" }));
    expect(screen.queryByRole("button", { name: "승인" })).not.toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모 (선택)"), "실물 확인함");
    await ui.click(within(dialog).getByRole("button", { name: "확인" }));

    expect(await screen.findByText("확인됨", { selector: ".MuiChip-label" })).toBeInTheDocument();
    expect(await screen.findByText("요청을 확인했습니다")).toBeInTheDocument();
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
      await ui.click(await screen.findByRole("button", { name: decision }));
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
    expect(await screen.findByRole("button", { name: "승인" })).toBeInTheDocument();
    // 실사 차이는 실사 상세(S-81)로 간다.
    expect(screen.getByRole("link", { name: "대상 보기" })).toHaveAttribute(
      "href",
      "/stock/count/0195f0b2-0000-7000-8000-0000000009c1",
    );
    await ui.click(screen.getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "반려" }));
    expect(await within(dialog).findByText("반려 사유를 넣어 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await ui.type(within(dialog).getByLabelText(/반려 사유/), "수량 다시 세기");
    await ui.click(within(dialog).getByRole("button", { name: "반려" }));

    expect(await screen.findByText("반려됨", { selector: ".MuiChip-label" })).toBeInTheDocument();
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
    await ui.click(await screen.findByRole("button", { name: "승인" }));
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
    await ui.click(await screen.findByRole("button", { name: "승인" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "승인" }));
    expect(await within(dialog).findByText("이미 처리된 승인·확인 요청입니다")).toBeInTheDocument();
  });
});

describe("S-03 알림", () => {
  const NOTE = {
    id: "0195f0b2-0000-7000-8000-0000000008a1",
    notificationType: "REVIEW_REJECTED",
    title: "요청이 반려되었습니다",
    message: "수량 다시 세기",
    target: { type: "REVIEW_REQUEST", id: APPROVAL_ID },
    createdAt: "2026-12-01T11:00:00+09:00",
  };
  let reads: unknown[] = [];

  function notifications(unreadCount: number, note: object = NOTE) {
    server.use(
      http.get("*/api/v1/admin/notification", () =>
        ok({ items: [note], page: 1, size: 20, totalCount: 1, unreadCount }),
      ),
      http.post("*/api/v1/admin/notification/read", async ({ request }) => {
        reads.push(await request.json());
        return ok({ updatedCount: 1 });
      }),
    );
  }
  afterEach(() => {
    reads = [];
  });

  it("읽지 않은 수를 보이고, 알림을 누르면 읽음으로 바꾸고 대상으로 간다", async () => {
    notifications(1);
    requests = { [APPROVAL_ID]: APPROVAL_REQUEST };
    const router = open("/admin/review");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "알림 1개 읽지 않음" }));
    const list = await screen.findByRole("region", { name: "알림 목록" });
    await ui.click(within(list).getByText(/요청이 반려되었습니다/));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/admin/review/${APPROVAL_ID}`),
    );
    expect(reads).toEqual([{ ids: [NOTE.id] }]);
  });

  it("갈 화면이 없는 알림은 글로만 보이고, 읽음 버튼으로 읽는다", async () => {
    notifications(1, { ...NOTE, title: "새 종류 알림", target: { type: "UNKNOWN", id: TX } });
    const router = open("/admin/review");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "알림 1개 읽지 않음" }));
    const list = await screen.findByRole("region", { name: "알림 목록" });
    expect(within(list).getByText(/새 종류 알림/)).toBeInTheDocument();
    // 누를 수 있는 것은 "모두 읽음"과 이 알림의 "읽음"뿐이다.
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    await ui.click(within(list).getByRole("button", { name: "새 종류 알림 읽음" }));
    await waitFor(() => expect(reads).toEqual([{ ids: [NOTE.id] }]));
    expect(router.state.location.pathname).toBe("/admin/review");
    expect(screen.getByRole("region", { name: "알림 목록" })).toBeInTheDocument();
  });

  it("갈 화면이 없는 알림을 이미 읽었으면 읽음 버튼이 없다", async () => {
    notifications(0, { ...NOTE, target: undefined, readAt: "2026-12-02T09:00:00+09:00" });
    open("/admin/review");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "알림" }));
    const list = await screen.findByRole("region", { name: "알림 목록" });
    expect(await within(list).findByText("요청이 반려되었습니다")).toBeInTheDocument();
    expect(within(list).getAllByRole("button")).toHaveLength(1);
  });

  it("모두 읽음", async () => {
    notifications(1);
    open("/admin/review");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "알림 1개 읽지 않음" }));
    await ui.click(await screen.findByRole("button", { name: "모두 읽음" }));
    await waitFor(() => expect(reads).toEqual([{ all: true }]));
  });

  it("알림이 없으면 수를 보이지 않는다", async () => {
    open("/admin/review");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "알림" }));
    expect(await screen.findByText("알림이 없습니다.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "모두 읽음" })).toBeDisabled();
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
