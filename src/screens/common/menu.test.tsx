import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김메뉴",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
let me: Record<string, unknown> = ME;
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () =>
    HttpResponse.json({ status: 200, code: "OK", message: "", data: me }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  localStorage.clear();
});
afterAll(() => server.close());

function open(path = "/") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function menu() {
  return screen.findByRole("navigation", { name: "주 메뉴" });
}

function linkNames(list: HTMLElement) {
  return within(list)
    .getAllByRole("link")
    .map((a) => a.textContent);
}

describe("왼쪽 메뉴", () => {
  it("권한이 없으면 승인·확인과 홈·프로젝트·재고·기준 정보만, 바로가기는 없다", async () => {
    open();
    const nav = await menu();
    expect(linkNames(nav).slice(0, 1)).toEqual(["승인·확인"]);
    expect(within(nav).queryByRole("list", { name: "바로가기" })).not.toBeInTheDocument();
    expect(linkNames(within(nav).getByRole("list", { name: "메뉴" }))).toEqual([
      "홈",
      "프로젝트",
      "재고",
      "기준 정보",
    ]);
  });

  it("권한으로 바로가기 기본값과 관리 메뉴가 정해지고, 관리는 보이는 첫 탭으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE", "DOCUMENT_MANAGE", "AUDIT_VIEW");
    open();
    const nav = await menu();
    expect(linkNames(within(nav).getByRole("list", { name: "바로가기" }))).toEqual([
      "입고",
      "검수",
      "출고",
      "거래 문서 만들기",
    ]);
    // 승인·확인은 바로가기가 아니라 그 위에 늘 있다.
    expect(linkNames(nav)[0]).toBe("승인·확인");
    expect(within(nav).getByRole("link", { name: "관리" })).toHaveAttribute(
      "href",
      "/admin/integrity",
    );
  });

  it("바로가기를 편집하면 이 사용자 몫으로 브라우저에 저장된다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    await ui.click(within(nav).getByRole("button", { name: "바로가기 편집" }));
    const dialog = await screen.findByRole("dialog", { name: "바로가기 편집" });
    await ui.click(within(dialog).getByRole("checkbox", { name: "검수" }));
    await ui.click(within(dialog).getByRole("checkbox", { name: "위치 옮기기" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const expected = ["입고", "위치 옮기기", "출고"];
    expect(linkNames(within(nav).getByRole("list", { name: "바로가기" }))).toEqual(expected);
    expect(JSON.parse(localStorage.getItem(`menu.shortcuts.${ME.id}`)!)).toEqual([
      "receipt",
      "issue",
      "transfer",
    ]);

    // 다시 열어도 그대로다.
    cleanup();
    open();
    expect(linkNames(within(await menu()).getByRole("list", { name: "바로가기" }))).toEqual(
      expected,
    );
  });

  it("바로가기 체크를 바꾼 뒤에는 바깥을 누르거나 Esc를 눌러도 닫히지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    const openDialog = async () => {
      await ui.click(within(nav).getByRole("button", { name: "바로가기 편집" }));
      return screen.findByRole("dialog", { name: "바로가기 편집" });
    };
    // 바꾼 것이 없으면 Esc로 닫힌다.
    await openDialog();
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const dialog = await openDialog();
    await ui.click(within(dialog).getByRole("checkbox", { name: "검수" }));
    await ui.keyboard("{Escape}");
    await ui.click(document.querySelector(".MuiDialog-container")!);
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole("dialog", { name: "바로가기 편집" })).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: "검수" })).not.toBeChecked();
  });

  it("승인·확인 옆에 대기 건수를 보이고, 없으면 숫자를 그리지 않는다", async () => {
    me = withPermissions("APPROVE");
    let pending = 3;
    const sizes: (string | null)[] = [];
    server.use(
      http.get("*/api/v1/admin/review", ({ request }) => {
        const url = new URL(request.url);
        sizes.push(url.searchParams.get("size"));
        expect(url.searchParams.getAll("status")).toEqual(["PENDING"]);
        return HttpResponse.json({
          status: 200,
          code: "OK",
          message: "",
          data: { items: [], page: 1, size: 1, totalCount: pending },
        });
      }),
    );
    open();
    const nav = await menu();
    const link = await within(nav).findByRole("link", { name: "승인·확인, 대기 3건" });
    expect(link).toHaveTextContent("3");
    expect(sizes[0]).toBe("1");

    pending = 0;
    cleanup();
    open();
    await waitFor(() => expect(sizes.length).toBeGreaterThan(1));
    expect(await within(await menu()).findByRole("link", { name: "승인·확인" })).toHaveTextContent(
      /^승인·확인$/,
    );
  });

  it("본문으로 건너뛰기는 초점만 본문으로 옮기고 주소는 그대로 둔다", async () => {
    const ui = userEvent.setup();
    const router = open();
    await menu();
    await ui.click(screen.getByRole("link", { name: "본문으로 건너뛰기" }));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(window.location.hash).toBe("");
    expect(router.state.location.hash).toBe("");
  });

  it("지금 화면의 바로가기나 큰 메뉴를 강조한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    server.use(
      http.get("*/api/v1/project/trade-document", () =>
        HttpResponse.json({
          status: 200,
          code: "OK",
          message: "",
          data: { items: [], page: 1, size: 50, totalCount: 0 },
        }),
      ),
    );
    open("/stock/receipt");
    const nav = await menu();
    expect(within(nav).getByRole("link", { name: "입고" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "재고" })).not.toHaveAttribute("aria-current");
  });
});
