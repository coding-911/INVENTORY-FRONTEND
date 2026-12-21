import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import {
  REVIEW_KINDS,
  REVIEW_STATUSES,
  reviewKindLabel,
  useNotifications,
  useReviewCounts,
} from "./reviews";

// S-90 대기함의 상태·구분 이름(CP8)과 보기 전환 건수, S-03 알림 조회.

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let urls: URL[] = [];
const server = setupServer(
  http.get("*/api/v1/admin/review", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const totalCount =
      url.searchParams.get("mine") === "true"
        ? 2
        : url.searchParams.get("kind") === "CONFIRM"
          ? 5
          : 7;
    return ok({ items: [], page: 1, size: 1, totalCount });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls = [];
});
afterAll(() => server.close());

function wrapper(permissions: string[]) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: "u1", name: "박승인", permissions });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("이름", () => {
  it("상태는 '~됨'으로 구분·버튼 이름과 겹치지 않는다", () => {
    expect(REVIEW_STATUSES.map((s) => s.label)).toEqual([
      "대기",
      "승인됨",
      "반려됨",
      "거둠",
      "확인됨",
    ]);
    expect(REVIEW_KINDS.map((k) => k.label)).toEqual(["승인 요청", "사후 확인"]);
    expect(reviewKindLabel("APPROVAL")).toBe("승인 요청");
  });
});

describe("useReviewCounts", () => {
  it("APPROVE면 대기 중인 승인 요청·사후 확인·내 요청을 한 건씩만 받아 전체 수로 센다", async () => {
    const { result } = renderHook(() => useReviewCounts(), { wrapper: wrapper(["APPROVE"]) });
    await waitFor(() => expect(result.current).toEqual({ approval: 7, confirm: 5, mine: 2 }));
    const asked = urls.map((u) => Object.fromEntries(u.searchParams));
    expect(asked).toEqual(
      expect.arrayContaining([
        { status: "PENDING", kind: "APPROVAL", page: "1", size: "1" },
        { status: "PENDING", kind: "CONFIRM", page: "1", size: "1" },
        { status: "PENDING", mine: "true", page: "1", size: "1" },
      ]),
    );
    expect(asked).toHaveLength(3);
  });

  it("APPROVE가 없으면 세지 않는다(내 요청만 오므로 보기 전환이 없다)", async () => {
    const { result } = renderHook(() => useReviewCounts(), { wrapper: wrapper(["STOCK_OPERATE"]) });
    // 요청이 나갔다면 이 사이에 잡힌다.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(urls).toHaveLength(0);
    expect(result.current).toEqual({ approval: undefined, confirm: undefined, mine: undefined });
  });
});

describe("useNotifications", () => {
  const note = (n: number) => ({
    id: `n${n}`,
    notificationType: "REVIEW_REJECTED",
    title: `알림 ${n}`,
    createdAt: "2026-12-01T09:00:00+09:00",
  });

  /** 알림 45개를 20개씩 답한다. shift만큼 앞에 새 알림이 온 것처럼 밀어서 답한다. */
  function notifications(shift = () => 0) {
    server.use(
      http.get("*/api/v1/admin/notification", ({ request }) => {
        const url = new URL(request.url);
        urls.push(url);
        const page = Number(url.searchParams.get("page"));
        const size = Number(url.searchParams.get("size"));
        const all = Array.from({ length: 45 }, (_, i) => note(i + 1));
        const start = (page - 1) * size - shift();
        return ok({
          items: all.slice(Math.max(start, 0), start + size),
          page,
          size,
          totalCount: 45,
          unreadCount: 3,
        });
      }),
    );
  }

  it("기본은 조건 없이 최근 20개와 읽지 않은 수", async () => {
    notifications();
    const { result } = renderHook(() => useNotifications(), { wrapper: wrapper([]) });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(20));
    expect(result.current.data).toMatchObject({ unreadCount: 3, totalCount: 45 });
    expect(result.current.hasNextPage).toBe(true);
    expect(urls.map((u) => u.search)).toEqual(["?size=20&page=1"]);
  });

  it("읽지 않은 것만·뺄 종류를 서버에 보낸다", async () => {
    notifications();
    const { result } = renderHook(
      () =>
        useNotifications({
          unreadOnly: true,
          excludeTypes: ["REVIEW_REQUESTED", "INTEGRITY_ALERT"],
        }),
      { wrapper: wrapper([]) },
    );
    await waitFor(() => expect(result.current.data?.items).toHaveLength(20));
    expect(urls[0]!.searchParams.get("unreadOnly")).toBe("true");
    expect(urls[0]!.searchParams.getAll("excludeTypes")).toEqual([
      "INTEGRITY_ALERT",
      "REVIEW_REQUESTED",
    ]);
  });

  it("더 받으면 다음 쪽을 이어 붙이고, 다 받으면 더 없다", async () => {
    notifications();
    const { result } = renderHook(() => useNotifications(), { wrapper: wrapper([]) });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(20));
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.data?.items).toHaveLength(40));
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.data?.items).toHaveLength(45));
    expect(result.current.hasNextPage).toBe(false);
    expect(result.current.data?.items.map((n) => n.id)).toEqual(
      Array.from({ length: 45 }, (_, i) => `n${i + 1}`),
    );
  });

  it("쪽을 받는 사이에 새 알림이 와 밀린 알림은 한 번만 둔다", async () => {
    let shift = 0;
    notifications(() => shift);
    const { result } = renderHook(() => useNotifications(), { wrapper: wrapper([]) });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(20));
    shift = 2; // 둘째 쪽은 n19부터 온다.
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.data?.items).toHaveLength(38));
    const ids = result.current.data!.items.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
