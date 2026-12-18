import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

// S-03 알림.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const REVIEW_ID = "0195f0b2-0000-7000-8000-0000000009a2";
const REVIEW = {
  id: REVIEW_ID,
  requestType: "COUNT_DIFFERENCE",
  kind: "APPROVAL",
  target: { type: "STOCK_COUNT", id: "0195f0b2-0000-7000-8000-0000000009c1" },
  status: "PENDING",
  summary: "실사 차이 -1",
  requestedBy: { id: "0195f0b2-0000-7000-8000-000000000002", name: "이입고" },
  requestedAt: "2026-12-01T10:00:00+09:00",
  reviewer: { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" },
  version: 3,
};
const NOTE = {
  id: "0195f0b2-0000-7000-8000-0000000008a1",
  notificationType: "REVIEW_REJECTED",
  title: "요청이 반려되었습니다",
  message: "수량 다시 세기",
  target: { type: "REVIEW_REQUEST", id: REVIEW_ID },
  createdAt: "2026-12-01T11:00:00+09:00",
};
/** id 끝 세 자리만 다른 알림 n개. */
const notes = (count: number, from = 0, extra: object = {}) =>
  Array.from({ length: count }, (_, i) => ({
    ...NOTE,
    id: `0195f0b2-0000-7000-8000-000000008${String(from + i).padStart(3, "0")}`,
    title: `알림 ${from + i + 1}`,
    ...extra,
  }));

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let me: Record<string, unknown> = ME;
/** 서버에 있는 알림(조건에 맞는 것 전부)과 읽지 않은 수. 쪽은 요청의 page·size로 자른다. */
let feed: { items: object[]; unreadCount: number } = { items: [], unreadCount: 0 };
let pendingReviews = 0;
let urls: URL[] = [];
let reads: unknown[] = [];

const server = setupServer(
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/admin/notification", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const page = Number(url.searchParams.get("page") ?? 1);
    const size = Number(url.searchParams.get("size") ?? 20);
    return ok({
      items: feed.items.slice((page - 1) * size, page * size),
      page,
      size,
      totalCount: feed.items.length,
      unreadCount: feed.unreadCount,
    });
  }),
  http.post("*/api/v1/admin/notification/read", async ({ request }) => {
    reads.push(await request.json());
    return ok({ updatedCount: 1 });
  }),
  http.get("*/api/v1/admin/review", () =>
    ok({ items: [], page: 1, size: 5, totalCount: pendingReviews }),
  ),
  http.get("*/api/v1/admin/review/:id", () => ok(REVIEW)),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  feed = { items: [], unreadCount: 0 };
  pendingReviews = 0;
  urls = [];
  reads = [];
});
afterAll(() => server.close());

function open(path = "/admin/review") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function openList(buttonName = "알림") {
  const ui = userEvent.setup();
  await ui.click(await screen.findByRole("button", { name: buttonName }));
  return { ui, list: await screen.findByRole("region", { name: "알림 목록" }) };
}

describe("S-03 알림", () => {
  it("읽지 않은 수를 보이고, 알림을 누르면 읽음으로 바꾸고 대상으로 간다", async () => {
    feed = { items: [NOTE], unreadCount: 1 };
    const router = open();
    const { ui, list } = await openList("알림 1개 읽지 않음");
    await ui.click(within(list).getByText(/요청이 반려되었습니다/));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/review/${REVIEW_ID}`));
    expect(reads).toEqual([{ ids: [NOTE.id] }]);
  });

  it("이미 열어 둔 대상 화면의 알림을 눌러도 대상을 다시 읽어 새 상태를 보인다", async () => {
    const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
    const outReview = (status: string) => ({
      id: "0195f0b2-0000-7000-8000-0000000009c2",
      requestType: "LOAN_OUT",
      kind: "APPROVAL",
      status,
      requestedBy: { id: ME.id, name: ME.name },
      requestedAt: "2026-12-09T01:00:00+09:00",
      reviewer: REVIEW.reviewer,
    });
    let approval = "PENDING";
    let loanReads = 0;
    server.use(
      http.get("*/api/v1/loan/:id", () => {
        loanReads++;
        return ok({
          id: LOAN,
          loanNo: "LN-20261209-000001",
          direction: "OUT",
          status: "OPEN",
          preCutover: false,
          approval: { status: approval },
          reviews: [outReview(approval)],
          lines: [],
          changes: [],
          version: 4,
        });
      }),
    );
    feed = {
      items: [
        {
          ...NOTE,
          notificationType: "REVIEW_APPROVED",
          title: "승인 요청이 승인되었습니다",
          target: { type: "LOAN_DOCUMENT", id: LOAN },
        },
      ],
      unreadCount: 1,
    };
    const router = open(`/stock/loans/${LOAN}`);
    expect(await screen.findByText(/^대여 출고 승인 대기/)).toBeVisible();
    expect(loanReads).toBe(1);

    approval = "APPROVED";
    const { ui, list } = await openList("알림 1개 읽지 않음");
    await ui.click(within(list).getByText(/승인 요청이 승인되었습니다/));
    expect(await screen.findByText(/^대여 출고 승인됨/)).toBeVisible();
    expect(screen.queryByText(/^대여 출고 승인 대기/)).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`);
    expect(loanReads).toBe(2);
  });

  it("갈 화면이 없는 알림은 글로만 보이고, 읽음 버튼으로 읽는다", async () => {
    feed = {
      items: [{ ...NOTE, title: "새 종류 알림", target: { type: "UNKNOWN", id: TX } }],
      unreadCount: 1,
    };
    const router = open();
    const { ui, list } = await openList("알림 1개 읽지 않음");
    expect(await within(list).findByText(/새 종류 알림/)).toBeInTheDocument();
    // 누를 수 있는 버튼은 "모두 읽음"과 이 알림의 "읽음"뿐이다.
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    await ui.click(within(list).getByRole("button", { name: "새 종류 알림 읽음" }));
    await waitFor(() => expect(reads).toEqual([{ ids: [NOTE.id] }]));
    expect(router.state.location.pathname).toBe("/admin/review");
    expect(screen.getByRole("region", { name: "알림 목록" })).toBeInTheDocument();
  });

  it("갈 화면이 없는 알림을 이미 읽었으면 읽음 버튼이 없다", async () => {
    feed = {
      items: [{ ...NOTE, target: undefined, readAt: "2026-12-02T09:00:00+09:00" }],
      unreadCount: 0,
    };
    open();
    const { list } = await openList();
    expect(await within(list).findByText("요청이 반려되었습니다")).toBeInTheDocument();
    expect(within(list).getAllByRole("button")).toHaveLength(1);
  });

  it("알림이 없으면 수를 보이지 않고, 모두 읽음을 막는다", async () => {
    open();
    const { list } = await openList();
    expect(await within(list).findByText("알림이 없습니다.")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "모두 읽음" })).toBeDisabled();
  });

  it("안 읽은 알림은 굵게 보이고, 화면 읽기 프로그램에는 '안 읽음'을 앞에 읽는다(U4-8)", async () => {
    feed = {
      items: [NOTE, { ...notes(1)[0], title: "읽은 알림", readAt: "2026-12-02T09:00:00+09:00" }],
      unreadCount: 1,
    };
    open();
    const { list } = await openList("알림 1개 읽지 않음");
    const unread = await within(list).findByRole("button", {
      name: /^안 읽음 요청이 반려되었습니다/,
    });
    const read = within(list).getByRole("button", { name: /^읽은 알림/ });
    expect(within(unread).getByText("요청이 반려되었습니다")).toHaveStyle({ fontWeight: "700" });
    expect(within(read).getByText("읽은 알림")).not.toHaveStyle({ fontWeight: "700" });
    // 예전의 "●" 표시는 없다.
    expect(list).not.toHaveTextContent("●");
  });

  it("모두 읽음은 받아 온 알림 중 읽지 않은 것만 읽음으로 바꾼다(U4-8)", async () => {
    // 읽지 않은 것은 5개지만 받아 온 쪽에는 2개뿐이다.
    const [a, b, c] = notes(3);
    feed = { items: [a!, b!, { ...c!, readAt: "2026-12-02T09:00:00+09:00" }], unreadCount: 5 };
    open();
    const { ui, list } = await openList("알림 5개 읽지 않음");
    await within(list).findByText("알림 1");
    await ui.click(within(list).getByRole("button", { name: "모두 읽음" }));
    await waitFor(() => expect(reads).toEqual([{ ids: [a!.id, b!.id] }]));
  });

  it("20개씩 받고 '더 보기'로 다음 쪽을 이어 붙인다. 다 받으면 '더 보기'가 없다(U4-8)", async () => {
    feed = { items: notes(25), unreadCount: 25 };
    open();
    const { ui, list } = await openList("알림 25개 읽지 않음");
    expect(await within(list).findByText("알림 20")).toBeInTheDocument();
    expect(within(list).queryByText("알림 21")).not.toBeInTheDocument();

    await ui.click(within(list).getByRole("button", { name: "더 보기" }));
    expect(await within(list).findByText("알림 25")).toBeInTheDocument();
    expect(within(list).getByText("알림 1")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
    expect(urls.map((u) => u.searchParams.get("page"))).toContain("2");
  });

  it("'읽지 않은 것만'을 켜면 읽지 않은 알림만 받는다(U4-8)", async () => {
    feed = { items: [{ ...NOTE, readAt: "2026-12-02T09:00:00+09:00" }], unreadCount: 0 };
    open();
    const { ui, list } = await openList();
    await within(list).findByText("요청이 반려되었습니다");
    expect(urls.at(-1)!.searchParams.has("unreadOnly")).toBe(false);

    server.use(
      http.get("*/api/v1/admin/notification", ({ request }) => {
        urls.push(new URL(request.url));
        return ok({ items: [], page: 1, size: 20, totalCount: 0, unreadCount: 0 });
      }),
    );
    await ui.click(within(list).getByRole("switch", { name: "읽지 않은 것만" }));
    expect(await within(list).findByText("읽지 않은 알림이 없습니다.")).toBeInTheDocument();
    expect(urls.at(-1)!.searchParams.get("unreadOnly")).toBe("true");
    expect(within(list).queryByText("요청이 반려되었습니다")).not.toBeInTheDocument();
  });
});

describe("S-03 알림: 승인 요청 알림 묶기(U4-7)", () => {
  it("승인 요청 알림은 목록과 읽지 않은 수에서 빼고 받는다", async () => {
    open();
    await openList();
    await waitFor(() => expect(urls.length).toBeGreaterThan(0));
    for (const url of urls) {
      expect(url.searchParams.getAll("excludeTypes")).toEqual(["REVIEW_REQUESTED"]);
    }
  });

  it("APPROVE가 있으면 맨 위 한 줄로 기다리는 승인·확인 수를 보이고, 누르면 대기함으로 간다", async () => {
    me = { ...ME, permissions: ["APPROVE"] };
    pendingReviews = 3;
    feed = { items: [NOTE], unreadCount: 1 };
    const router = open(`/admin/review/${REVIEW_ID}`);
    const { ui, list } = await openList("알림 1개 읽지 않음");
    const row = await within(list).findByRole("button", { name: /처리할 승인·확인 3건/ });
    // 다른 알림은 그 아래에 그대로 있다.
    expect(within(list).getByText("요청이 반려되었습니다")).toBeInTheDocument();
    await ui.click(row);
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/review"));
    expect(screen.queryByRole("region", { name: "알림 목록" })).not.toBeInTheDocument();
  });

  it("APPROVE가 없으면 기다리는 요청이 있어도 그 줄이 없다", async () => {
    pendingReviews = 2;
    feed = { items: [NOTE], unreadCount: 1 };
    open();
    const { list } = await openList("알림 1개 읽지 않음");
    await within(list).findByText("요청이 반려되었습니다");
    expect(within(list).queryByText(/처리할 승인·확인/)).not.toBeInTheDocument();
  });

  it("APPROVE가 있어도 기다리는 요청이 없으면 그 줄이 없다", async () => {
    me = { ...ME, permissions: ["APPROVE"] };
    open();
    const { list } = await openList();
    await within(list).findByText("알림이 없습니다.");
    expect(within(list).queryByText(/처리할 승인·확인/)).not.toBeInTheDocument();
  });
});
