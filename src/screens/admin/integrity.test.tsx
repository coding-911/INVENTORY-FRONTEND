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

  it("맨 위에 해결·월 마감 안내, 필터는 코드와 이름, 결과마다 고칠 방법 한 줄", async () => {
    me = withPermissions("AUDIT_VIEW");
    server.use(
      http.get("*/api/v1/admin/integrity-check", () =>
        ok({
          items: [
            {
              id: "0195f0b2-0000-7000-8000-0000000000f1",
              checkCode: "C1",
              checkName: "현재 재고 = 원장 합계",
              targetType: "STOCK_KEY",
              targetKey: "k",
              targetLabel: "재고 키",
              summary: "현재 재고 3 · 원장 합계 2",
              firstFoundAt: "2026-12-01T19:00:00Z",
              lastFoundAt: "2026-12-06T19:00:00Z",
            },
            {
              id: "0195f0b2-0000-7000-8000-0000000000f2",
              checkCode: "C5",
              checkName: "보유 재고 배정 합계 ≤ 자사 창고 정상 재고",
              targetType: "PRODUCT",
              targetKey: PRODUCT_ID,
              targetLabel: "01230850 UPS 3kVA",
              target: { type: "PRODUCT", id: PRODUCT_ID },
              summary: "배정 합계 5 · 정상 재고 3",
              firstFoundAt: "2026-12-01T19:00:00Z",
              lastFoundAt: "2026-12-06T19:00:00Z",
            },
          ],
          page: 1,
          size: 20,
          totalCount: 2,
        }),
      ),
    );
    const ui = userEvent.setup();
    open("/admin/integrity");
    const table = await screen.findByRole("table", { name: "정합성 점검 결과" });
    expect(
      screen.getByText(
        "고친 뒤 지금 실행을 누르면 해결로 바뀝니다. 해결 안 된 결과가 있으면 월 마감을 할 수 없습니다.",
      ),
    ).toBeInTheDocument();

    await within(table).findByText("배정 합계 5 · 정상 재고 3");
    const [c1, c5] = within(table).getAllByRole("row").slice(1);
    expect(c1).toHaveTextContent(
      "현재 재고가 처리 기록 합계와 다릅니다. 개발 담당자에게 알려 주세요.",
    );
    expect(c5).toHaveTextContent("배정이 정상 재고보다 많습니다. 배정을 줄이거나 해제하세요.");
    expect(c5).not.toHaveTextContent("개발 담당자");
    expect(within(c5!).getByRole("link", { name: "배정 현황" })).toHaveAttribute(
      "href",
      `/allocations?productId=${PRODUCT_ID}&sourceType=STOCK`,
    );

    await ui.click(screen.getByRole("combobox", { name: "점검" }));
    expect(
      await screen.findByRole("option", { name: "C5 보유 재고 배정 합계 ≤ 자사 창고 정상 재고" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "C14 검수 대기 배정 합계 ≤ 자사 창고 검수 대기 재고" }),
    ).toBeInTheDocument();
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
