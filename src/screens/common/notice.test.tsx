import { ThemeProvider } from "@mui/material";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useNavigate } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { theme } from "../../theme";
import { NoticeProvider, useNotice } from "./notice";

const restore = vi.fn();

function FormScreen() {
  const notify = useNotice();
  const navigate = useNavigate();
  return (
    <>
      <button
        onClick={() => {
          notify({ message: "본사 창고를 저장했습니다" });
          void navigate("/list");
        }}
      >
        저장
      </button>
      <button
        onClick={() =>
          notify({ message: "삭제했습니다", action: { label: "되살리기", onClick: restore } })
        }
      >
        삭제
      </button>
    </>
  );
}

function open() {
  const frame = (
    <ThemeProvider theme={theme}>
      <NoticeProvider>
        <Outlet />
      </NoticeProvider>
    </ThemeProvider>
  );
  const router = createMemoryRouter([
    {
      element: frame,
      children: [
        { path: "/", element: <FormScreen /> },
        { path: "/list", element: <h1>목록 화면</h1> },
      ],
    },
  ]);
  render(<RouterProvider router={router} />);
  return { router, ui: userEvent.setup() };
}

const gone = () => waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
const pass = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("끝난 일 알림", () => {
  it("화면을 옮겨도 남고, 화면을 눌러도 닫히지 않으며, 닫기를 누르면 사라진다", async () => {
    const { ui } = open();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "저장" }));
    const list = await screen.findByRole("heading", { name: "목록 화면" });
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("본사 창고를 저장했습니다");

    // 바깥 클릭은 뜬 다음부터 듣고, 닫히면 사라지는 효과(195ms) 동안은 남아 있다.
    await pass(20);
    await ui.click(list);
    await pass(400);
    expect(notice).toBeInTheDocument();

    await ui.click(within(notice).getByRole("button", { name: "닫기" }));
    await gone();
  });

  it("알림 안의 동작을 누르면 그 일을 하고 닫힌다", async () => {
    const { ui } = open();
    await ui.click(screen.getByRole("button", { name: "삭제" }));
    await ui.click(await screen.findByRole("button", { name: "되살리기" }));
    expect(restore).toHaveBeenCalledOnce();
    await gone();
  });

  it("떠 있을 때 또 알리면 새 것으로 바꾼다", async () => {
    const { router, ui } = open();
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await act(() => router.navigate("/"));
    await ui.click(screen.getByRole("button", { name: "삭제" }));
    expect(screen.getByRole("status")).toHaveTextContent(/^삭제했습니다/);
  });
});
