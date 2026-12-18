import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { REVIEW_KINDS, REVIEW_STATUSES, reviewKindLabel, useReviewCounts } from "./reviews";

// S-90 대기함의 상태·구분 이름(CP8)과 보기 전환 건수.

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
    expect(REVIEW_STATUSES.map((s) => s.label)).toEqual(["대기", "승인됨", "반려됨", "확인됨"]);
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
