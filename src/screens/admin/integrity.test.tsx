import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-95 정합성 점검과 점검 알림.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김점검",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const PRODUCT_ID = "0195f0b2-0000-7000-8000-0000000000d1";
const LOCATION_ID = "0195f0b2-0000-7000-8000-0000000000c1";

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let me: Record<string, unknown> = ME;
let integrityQueries: URLSearchParams[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.post("*/api/v1/admin/integrity-check/run", () =>
    ok({ openCount: 1, newCount: 1, resolvedCount: 2 }),
  ),
  http.get("*/api/v1/admin/integrity-check", ({ request }) => {
    integrityQueries.push(new URL(request.url).searchParams);
    return ok({
      items: [
        {
          id: "0195f0b2-0000-7000-8000-0000000000f1",
          checkCode: "C1",
          checkName: "현재 재고 = 원장 합계",
          targetType: "STOCK_KEY",
          targetKey: `${PRODUCT_ID}|${LOCATION_ID}|AVAILABLE|OWN|`,
          targetLabel: "01230850 UPS 3kVA · A-01 1층 선반 · 정상 · 자사",
          target: { type: "PRODUCT", id: PRODUCT_ID },
          summary: "현재 재고 3 · 원장 합계 2",
          detail: { balanceQuantity: 3, ledgerQuantity: 2 },
          firstFoundAt: "2026-12-01T19:00:00Z",
          lastFoundAt: "2026-12-06T19:00:00Z",
        },
      ],
      page: 1,
      size: 20,
      totalCount: 1,
    });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  integrityQueries = [];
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

describe("S-95 정합성 점검", () => {
  it("AUDIT_VIEW가 없으면 들어오지 못하고 메뉴도 없다", async () => {
    open("/admin/integrity");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "정합성 점검" })).not.toBeInTheDocument();
    expect(integrityQueries).toHaveLength(0);
  });

  it("해결 안 된 결과가 기본이고, 필터는 주소에 남는다", async () => {
    me = withPermissions("AUDIT_VIEW");
    const ui = userEvent.setup();
    const router = open("/admin/integrity");
    const table = await screen.findByRole("table", { name: "정합성 점검 결과" });
    expect(await within(table).findByText("C1 현재 재고 = 원장 합계")).toBeInTheDocument();
    expect(within(table).getByText("현재 재고 3 · 원장 합계 2")).toBeInTheDocument();
    expect(
      within(table).getByRole("link", { name: /01230850 UPS 3kVA · A-01 1층 선반 · 정상 · 자사/ }),
    ).toHaveAttribute("href", `/products/${PRODUCT_ID}`);
    expect(integrityQueries[0]!.get("openOnly")).toBe("true");
    expect(screen.getByText("총 1건")).toBeInTheDocument();

    await ui.click(screen.getByRole("checkbox", { name: "해결 안 된 것만" }));
    await waitFor(() => expect(router.state.location.search).toBe("?openOnly=false"));
    await waitFor(() => expect(integrityQueries.at(-1)!.get("openOnly")).toBe("false"));

    await ui.click(screen.getByRole("button", { name: "지금 실행" }));
    expect(await screen.findByText(/점검을 마쳤습니다/)).toBeInTheDocument();
  });

  it.each([
    { path: "/admin/integrity", text: "해결 안 된 결과가 없습니다." },
    { path: "/admin/integrity?openOnly=false", text: "점검 결과가 없습니다." },
  ])("결과가 없으면 조건에 맞게 알린다: $path", async (c) => {
    me = withPermissions("AUDIT_VIEW");
    server.use(
      http.get("*/api/v1/admin/integrity-check", () =>
        ok({ items: [], page: 1, size: 50, totalCount: 0 }),
      ),
    );
    open(c.path);
    expect(await screen.findByText(c.text)).toBeInTheDocument();
  });
});

describe("점검 알림", () => {
  it("누르면 S-95로 간다", async () => {
    me = withPermissions("AUDIT_VIEW");
    server.use(
      http.get("*/api/v1/admin/notification", () =>
        ok({
          items: [
            {
              id: "0195f0b2-0000-7000-8000-0000000000f9",
              notificationType: "INTEGRITY_ALERT",
              title: "정합성 점검에서 어긋난 것이 나왔습니다",
              message: "새로 걸린 것 1건, 해결되지 않은 것 1건",
              createdAt: "2026-12-07T04:00:00+09:00",
            },
          ],
          page: 1,
          size: 20,
          totalCount: 1,
          unreadCount: 1,
        }),
      ),
      http.post("*/api/v1/admin/notification/read", () => ok({ updatedCount: 1 })),
    );
    const ui = userEvent.setup();
    const router = open("/admin/review");
    await ui.click(await screen.findByRole("button", { name: "알림 1개 읽지 않음" }));
    await ui.click(await screen.findByText(/정합성 점검에서 어긋난 것이 나왔습니다/));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/integrity"));
  });
});
