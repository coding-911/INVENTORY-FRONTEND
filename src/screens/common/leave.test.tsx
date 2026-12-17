import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useEffect, useState } from "react";
import {
  createMemoryRouter,
  Link,
  RouterProvider,
  useNavigate,
  useSearchParams,
} from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { layoutHandlers } from "../../test-handlers";
import { AppLayout } from "./AppLayout";
import { useLeaveGuard } from "./leave";

// 저장하지 않은 값을 두고 떠나기. 화면 틀(AppLayout)에 시험용 폼 화면을 넣어 본다.

let logouts: number;
const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () =>
    ok({ id: "user-1", loginId: "kim", name: "김창고", permissions: [] }),
  ),
  http.post("*/api/v1/user/logout", () => {
    logouts += 1;
    return ok(null);
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  logouts = 0;
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

/** 폼마다 마지막으로 받은 release. 떠난 뒤 늦게 온 응답이 부르는 것을 흉내 낸다. */
const releases = new Map<string, () => void>();

function Form({ label }: { label: string }) {
  const [text, setText] = useState("");
  const release = useLeaveGuard(text !== "");
  const navigate = useNavigate();
  useEffect(() => void releases.set(label, release), [label, release]);
  return (
    <>
      <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} />
      <button
        onClick={() => {
          release();
          void navigate("/list");
        }}
      >
        {label} 저장
      </button>
    </>
  );
}

function FormScreen() {
  const [search] = useSearchParams();
  return (
    <>
      <h1>문서 {search.get("documentId")}</h1>
      <Form label="메모" />
      <Form label="사유" />
      <Link to="/list">목록으로</Link>
      <Link to="?documentId=2">다른 문서</Link>
      <Link to="/other">다른 폼</Link>
    </>
  );
}

async function open() {
  const router = createMemoryRouter(
    [
      {
        element: <AppLayout />,
        children: [
          { path: "/form", element: <FormScreen /> },
          { path: "/list", element: <h1>목록 화면</h1> },
          {
            path: "/other",
            element: (
              <>
                <Form label="비고" />
                <Link to="/list">목록으로</Link>
              </>
            ),
          },
        ],
      },
      { path: "/login", element: <h1>로그인 화면</h1> },
    ],
    { initialEntries: ["/list", "/form?documentId=1"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const ui = userEvent.setup();
  const note = await screen.findByRole("textbox", { name: "메모" });

  /** 떠날지 묻는 창에서 고르고, 창이 닫힐 때까지 기다린다. */
  async function answer(button: "계속 입력" | "저장하지 않고 나가기") {
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
    await ui.click(within(dialog).getByRole("button", { name: button }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  }
  return { router, ui, note, answer };
}

const heading = (name: string) => screen.findByRole("heading", { name });
const follow = (name: string) => userEvent.click(screen.getByRole("link", { name }));

/** 새로고침하거나 탭을 닫을 때 브라우저가 먼저 묻게 했는지. */
function asksOnUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("저장하지 않은 값을 두고 떠나기", () => {
  it("넣던 값이 있으면 묻고, 계속 입력하면 그대로 남고, 나가면 간다", async () => {
    const { router, ui, note, answer } = await open();
    await ui.type(note, "넣던 값");
    await follow("목록으로");
    await answer("계속 입력");
    expect(router.state.location.pathname).toBe("/form");
    expect(note).toBeInTheDocument();
    expect(note).toHaveValue("넣던 값");

    await follow("목록으로");
    await answer("저장하지 않고 나가기");
    expect(await heading("목록 화면")).toBeInTheDocument();
  });

  it("넣은 값을 도로 지웠으면 묻지 않는다", async () => {
    const { ui, note } = await open();
    await ui.type(note, "값");
    await ui.clear(note);
    await follow("목록으로");
    expect(await heading("목록 화면")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("저장한 뒤(release)에는 화면의 다른 폼에 넣던 값이 있어도 묻지 않고 간다", async () => {
    const { ui, note } = await open();
    await ui.type(note, "값");
    await ui.type(screen.getByRole("textbox", { name: "사유" }), "값");
    await ui.click(screen.getByRole("button", { name: "메모 저장" }));
    expect(await heading("목록 화면")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("떠난 화면의 저장이 늦게 끝나도 지금 화면에서 넣던 값은 그대로 묻는다", async () => {
    await open();
    await userEvent.type(screen.getByLabelText("메모"), "가");
    const late = releases.get("메모")!;
    await follow("다른 폼");
    await userEvent.click(screen.getByRole("button", { name: "저장하지 않고 나가기" }));
    await userEvent.type(await screen.findByLabelText("비고"), "나");
    late();
    await userEvent.click(await screen.findByRole("link", { name: "목록으로" }));
    expect(screen.getByRole("button", { name: "저장하지 않고 나가기" })).toBeInTheDocument();
    expect(screen.getByLabelText("비고")).toHaveValue("나");
  });

  it("같은 화면의 주소 조건만 바뀌거나 뒤로 가도 묻고, #만 바뀌면 묻지 않는다", async () => {
    const { router, ui, note, answer } = await open();
    await ui.type(note, "값");
    await follow("다른 문서");
    await answer("계속 입력");
    expect(await heading("문서 1")).toBeInTheDocument();

    await act(() => router.navigate(-1));
    await answer("계속 입력");
    expect(await heading("문서 1")).toBeInTheDocument();

    await act(() => router.navigate("/form?documentId=1#lines"));
    expect(router.state.location.hash).toBe("#lines");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("새로고침하거나 탭을 닫을 때도 넣던 값이 있을 때만 묻게 한다", async () => {
    const { ui, note, answer } = await open();
    expect(asksOnUnload()).toBe(false);
    await ui.type(note, "값");
    expect(asksOnUnload()).toBe(true);
    await follow("목록으로");
    await answer("저장하지 않고 나가기");
    await heading("목록 화면");
    expect(asksOnUnload()).toBe(false);
  });

  it("로그아웃도 넣던 값이 있으면 먼저 묻고, 나가면 한 번만 로그아웃한다", async () => {
    const { ui, note, answer } = await open();
    const logOut = async () => {
      await ui.click(screen.getByRole("button", { name: "내 계정 김창고" }));
      await ui.click(await screen.findByRole("menuitem", { name: "로그아웃" }));
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    };
    await ui.type(note, "값");
    await logOut();
    await answer("계속 입력");
    expect(logouts).toBe(0);
    expect(note).toHaveValue("값");

    await logOut();
    await answer("저장하지 않고 나가기");
    expect(await heading("로그인 화면")).toBeInTheDocument();
    expect(logouts).toBe(1);
  });
});
