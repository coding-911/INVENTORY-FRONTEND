import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenError } from "./ErrorScreens";
import { lazyScreen, preloadScreens } from "./lazyScreen";

beforeEach(() => {
  // 못 받은 오류를 라우터와 React가 콘솔에 남긴다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function open(load: () => Promise<{ Target: () => React.ReactNode }>) {
  const Target = lazyScreen(load, "Target");
  const router = createMemoryRouter([
    {
      errorElement: <ScreenError />,
      children: [
        { path: "/", element: <Link to="/target">열기</Link> },
        { path: "/target", element: <Target /> },
      ],
    },
  ]);
  render(<RouterProvider router={router} />);
}

describe("열 때 받는 화면 (lazyScreen)", () => {
  it("받는 동안 앞 화면을 내리고 불러오는 중을 보인 뒤 화면을 연다", async () => {
    let arrive = () => {};
    open(
      () =>
        new Promise((resolve) => {
          arrive = () => resolve({ Target: () => <h1>대상 화면</h1> });
        }),
    );
    await userEvent.click(screen.getByRole("link", { name: "열기" }));
    expect(await screen.findByLabelText("불러오는 중")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "열기" })).not.toBeInTheDocument();
    arrive();
    expect(await screen.findByRole("heading", { name: "대상 화면" })).toBeInTheDocument();
  });

  it("미리 받은 화면은 불러오는 중을 거치지 않고 바로 연다", async () => {
    const load = vi.fn(() => Promise.resolve({ Target: () => <h1>대상 화면</h1> }));
    const Target = lazyScreen(load, "Target");
    await preloadScreens();
    expect(load).toHaveBeenCalledTimes(1);
    render(<Target />);
    expect(screen.getByRole("heading", { name: "대상 화면" })).toBeInTheDocument();
  });

  it("화면 파일을 받지 못하면 고장이 아니라 새로고침하라고 알린다", async () => {
    open(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    await userEvent.click(screen.getByRole("link", { name: "열기" }));
    expect(await screen.findByText(/화면 파일을 받지 못했습니다/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "새로고침" })).toBeInTheDocument();
    expect(screen.queryByText(/화면을 그리다 오류가 났습니다/)).not.toBeInTheDocument();
  });
});
