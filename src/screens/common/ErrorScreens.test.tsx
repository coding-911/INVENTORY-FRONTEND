import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { id: "user-1", loginId: "kim", name: "김창고", permissions: [] },
    }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  // 그리다 난 오류를 라우터와 React가 콘솔에 남긴다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  server.resetHandlers();
});
afterAll(() => server.close());

function Broken(): never {
  throw new Error("그리다 난 오류");
}

/** 진짜 라우트의 화면들 사이에 그리다 오류가 나는 화면을 하나 끼운다. */
const withBroken = (list: RouteObject[]): RouteObject[] =>
  list.flatMap((route) => {
    if (route.path === "*") return [{ path: "/broken", element: <Broken /> }, route];
    return route.children ? [{ ...route, children: withBroken(route.children) }] : [route];
  });

async function open(path: string) {
  const router = createMemoryRouter(withBroken(routes), { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return within(await screen.findByRole("main"));
}

const menu = () => screen.getByRole("navigation", { name: "주 메뉴" });

describe("열 수 없는 화면", () => {
  it("없는 주소면 화면 틀 안에 없는 화면이라고 알리고 홈으로 가는 버튼을 둔다", async () => {
    const main = await open("/no/such/screen");
    expect(main.getByRole("heading", { name: "없는 화면입니다" })).toBeInTheDocument();
    expect(main.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
    expect(menu()).toBeInTheDocument();
  });

  it("화면을 그리다 오류가 나도 메뉴는 남아 다른 화면으로 갈 수 있다", async () => {
    const main = await open("/broken");
    const title = "화면을 보여 주지 못했습니다";
    expect(await main.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(main.getByRole("button", { name: "새로고침" })).toBeInTheDocument();
    expect(menu()).toBeInTheDocument();

    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "내 계정 김창고" }));
    await ui.click(await screen.findByRole("menuitem", { name: "비밀번호 변경" }));
    expect(await main.findByRole("heading", { name: "비밀번호 변경" })).toBeInTheDocument();
    expect(main.queryByRole("heading", { name: title })).not.toBeInTheDocument();
  });
});
