import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김입력",
  role: { id: "0195f0b2-0000-7000-8000-0000000000aa", code: "OPERATOR_BASIC", name: "입력자" },
  permissions: ["STOCK_OPERATE"],
  mustChangePassword: false,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const fail = (status: number, code: string, errors?: unknown[]) =>
  HttpResponse.json(
    { status, code, message: serverMessage(code), data: errors ? { errors } : null },
    { status },
  );

/** 로그인 상태. null이면 로그인 전. */
let session: typeof ME | null = null;
let lastBody: unknown;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => (session ? ok(session) : fail(401, "UNAUTHENTICATED"))),
  http.post("*/api/v1/user/logout", () => {
    session = null;
    return ok(null);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  session = null;
  lastBody = undefined;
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

async function fillLogin(loginId: string, password: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("아이디"), loginId);
  await user.type(screen.getByLabelText("비밀번호"), password);
  await user.click(screen.getByRole("button", { name: "로그인" }));
}

describe("S-01 로그인", () => {
  it("로그인하지 않았으면 로그인 화면으로 보낸다", async () => {
    const router = open("/");

    expect(await screen.findByRole("heading", { name: "INVENFOLD 로그인" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    // 스스로 초기화하는 길이 없으니 누구에게 부탁할지 알린다(U4-16).
    expect(
      screen.getByText("비밀번호를 잊었으면 관리자에게 초기화를 요청하세요."),
    ).toBeInTheDocument();
  });

  it("로그인하면 첫 화면으로 가고 이름과 메뉴가 보인다", async () => {
    server.use(
      http.post("*/api/v1/user/login", async ({ request }) => {
        lastBody = await request.json();
        session = ME;
        return ok(ME);
      }),
    );
    const router = open("/login");

    await fillLogin("kim", "1234");

    expect(await screen.findByRole("button", { name: "내 계정 김입력" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "주 메뉴" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
    expect(lastBody).toEqual({ loginId: "kim", password: "1234" });
  });

  it("아이디·비밀번호가 틀리면 오류 문구를 보여 준다", async () => {
    server.use(http.post("*/api/v1/user/login", () => fail(401, "LOGIN_FAILED")));
    open("/login");

    await fillLogin("kim", "x");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "아이디 또는 비밀번호가 맞지 않습니다",
    );
  });

  it("사용 중지된 계정이면 그 문구를 보여 준다", async () => {
    server.use(http.post("*/api/v1/user/login", () => fail(403, "ACCOUNT_INACTIVE")));
    open("/login");

    await fillLogin("kim", "1234");

    expect(await screen.findByRole("alert")).toHaveTextContent("사용 중지된 계정입니다");
  });

  it("빈 칸이면 요청하지 않는다", async () => {
    open("/login");

    await userEvent.click(await screen.findByRole("button", { name: "로그인" }));

    expect(await screen.findByText("아이디를 넣어 주세요")).toBeInTheDocument();
    expect(screen.getByText("비밀번호를 넣어 주세요")).toBeInTheDocument();
  });

  it("로그아웃하면 로그인 화면으로 돌아간다", async () => {
    session = ME;
    const router = open("/");

    await userEvent.click(await screen.findByRole("button", { name: "내 계정 김입력" }));
    // 메뉴 머리에 누구로 로그인했는지(이름·로그인 ID) 보인다.
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("김입력")).toBeInTheDocument();
    expect(within(menu).getByText(ME.loginId)).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "로그아웃" }));

    expect(await screen.findByRole("heading", { name: "INVENFOLD 로그인" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("로그아웃하면서 지워진 CSRF 쿠키를 새로 받아 첫 로그인부터 된다", async () => {
    const expired = "; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    let token: string | null = null;
    server.use(
      http.get("*/api/v1/user/me", () => {
        document.cookie = "XSRF-TOKEN=new-token";
        return session ? ok(session) : fail(401, "UNAUTHENTICATED");
      }),
      http.post("*/api/v1/user/logout", () => {
        session = null;
        document.cookie = `XSRF-TOKEN=${expired}`;
        return ok(null);
      }),
      http.post("*/api/v1/user/login", ({ request }) => {
        token = request.headers.get("X-XSRF-TOKEN");
        if (!token) return fail(403, "FORBIDDEN");
        session = ME;
        return ok(ME);
      }),
    );
    try {
      session = ME;
      open("/");
      await userEvent.click(await screen.findByRole("button", { name: "내 계정 김입력" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "로그아웃" }));
      await fillLogin("kim", "1234");
      expect(await screen.findByRole("button", { name: "내 계정 김입력" })).toBeInTheDocument();
      expect(token).toBe("new-token");
    } finally {
      document.cookie = `XSRF-TOKEN=${expired}`;
    }
  });
});

describe("S-02 비밀번호 변경", () => {
  async function fillChange(current: string, next: string, confirm = next) {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/^지금 비밀번호/), current);
    await user.type(screen.getByLabelText(/^새 비밀번호(?! 확인)/), next);
    await user.type(screen.getByLabelText(/^새 비밀번호 확인/), confirm);
    await user.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
  }

  it("비밀번호를 바꿔야 하면 다른 주소로 가도 이 화면으로 보내고 탈퇴는 보이지 않는다", async () => {
    session = { ...ME, mustChangePassword: true };
    const router = open("/");

    expect(await screen.findByText(/새 비밀번호로 바꿔야 다른 화면을/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/me/password");
    expect(screen.queryByRole("button", { name: "탈퇴하기" })).not.toBeInTheDocument();
  });

  it("MS11 비밀번호를 바꿔야 하면 받은 비밀번호를 그대로 넣었을 때 보내지 않고 칸 아래 알린다", async () => {
    session = { ...ME, mustChangePassword: true };
    let sent = false;
    server.use(
      http.post("*/api/v1/user/me/password", () => {
        sent = true;
        return ok(null);
      }),
    );
    open("/me/password");

    await fillChange("받은-비번", "받은-비번");

    expect(
      await screen.findByText("받은 비밀번호와 다른 비밀번호로 바꿔 주세요"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^새 비밀번호(?! 확인)/)).toHaveFocus();
    expect(sent).toBe(false);
  });

  it("로그인 응답이 비밀번호 변경 필요면 이 화면으로 간다", async () => {
    server.use(
      http.post("*/api/v1/user/login", () => {
        session = { ...ME, mustChangePassword: true };
        return ok(session);
      }),
    );
    const router = open("/login");

    await fillLogin("kim", "1234");

    expect(await screen.findByRole("heading", { name: "비밀번호 변경" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/me/password");
  });

  it("바꾸면 세션이 끝나 로그인 화면에서 다시 로그인하라고 안내한다", async () => {
    session = ME;
    server.use(
      http.post("*/api/v1/user/me/password", async ({ request }) => {
        lastBody = await request.json();
        session = null;
        return ok(null);
      }),
    );
    const router = open("/me/password");

    await fillChange("old", "새비번-1");

    expect(await screen.findByText(/새 비밀번호로 다시 로그인해 주세요/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(lastBody).toEqual({ currentPassword: "old", newPassword: "새비번-1" });

    server.use(
      http.post("*/api/v1/user/login", () => {
        session = ME;
        return ok(ME);
      }),
    );
    await fillLogin("kim", "새비번-1");

    expect(await screen.findByRole("button", { name: "내 계정 김입력" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("지금 비밀번호가 틀리면 오류 문구를 보여 주고 화면에 남는다", async () => {
    session = ME;
    server.use(http.post("*/api/v1/user/me/password", () => fail(400, "PASSWORD_MISMATCH")));
    const router = open("/me/password");

    await fillChange("wrong", "new");

    expect(await screen.findByRole("alert")).toHaveTextContent("현재 비밀번호가 맞지 않습니다");
    expect(router.state.location.pathname).toBe("/me/password");
  });

  it("새 비밀번호 확인이 다르거나 72바이트를 넘으면 요청하지 않는다", async () => {
    session = ME;
    open("/me/password");

    await fillChange("old", "가".repeat(25), "다름");

    expect(await screen.findByText(/비밀번호가 너무 깁니다/)).toBeInTheDocument();
    expect(screen.getByText("새 비밀번호가 서로 다릅니다")).toBeInTheDocument();
  });

  it("비밀번호를 넣던 중에 떠나면 먼저 묻는다", async () => {
    session = ME;
    const router = open("/me/password");
    const user = userEvent.setup();
    const current = await screen.findByLabelText(/^지금 비밀번호/);
    await user.type(current, "old");
    await user.click(screen.getByRole("link", { name: "재고" }));
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
    await user.click(within(dialog).getByRole("button", { name: "계속 입력" }));
    expect(router.state.location.pathname).toBe("/me/password");
    expect(current).toHaveValue("old");
  });

  it("바꾸기나 탈퇴가 끝나면 다른 폼에 넣던 값이 있어도 묻지 않고 로그인 화면으로 간다", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/user/me/password", () => {
        session = null;
        return ok(null);
      }),
      http.delete("*/api/v1/user/me", () => {
        session = null;
        return ok(null);
      }),
    );
    const typeBoth = async () => {
      session = ME;
      const router = open("/me/password");
      const withdraw = await screen.findByRole("form", { name: "회원 탈퇴" });
      await user.type(within(withdraw).getByLabelText(/^비밀번호/), "old");
      return router;
    };

    let router = await typeBoth();
    await fillChange("old", "새비번-1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    cleanup();

    router = await typeBoth();
    await user.type(screen.getByLabelText(/^지금 비밀번호/), "old");
    await user.click(screen.getByRole("button", { name: "탈퇴하기" }));
    await user.click(await screen.findByRole("button", { name: "탈퇴" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(
      screen.queryByRole("dialog", { name: "저장하지 않은 내용이 있습니다" }),
    ).not.toBeInTheDocument();
  });

  it("탈퇴는 확인을 거쳐 비밀번호와 함께 보내고 로그인 화면으로 간다", async () => {
    session = ME;
    server.use(
      http.delete("*/api/v1/user/me", async ({ request }) => {
        lastBody = await request.json();
        session = null;
        return ok(null);
      }),
    );
    const user = userEvent.setup();
    const router = open("/me/password");
    const withdraw = await screen.findByRole("form", { name: "회원 탈퇴" });

    await user.type(within(withdraw).getByLabelText(/^비밀번호/), "1234");
    await user.click(screen.getByRole("button", { name: "탈퇴하기" }));
    expect(await screen.findByText(/되돌릴 수 없고/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "탈퇴" }));

    expect(await screen.findByText("회원 탈퇴했습니다.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(lastBody).toEqual({ password: "1234" });
  });

  it("탈퇴를 보내는 동안에는 확인 대화상자를 닫을 수 없다", async () => {
    session = ME;
    let answer = () => {};
    server.use(
      http.delete("*/api/v1/user/me", async () => {
        await new Promise<void>((resolve) => (answer = resolve));
        return fail(400, "PASSWORD_MISMATCH");
      }),
    );
    const user = userEvent.setup();
    open("/me/password");
    const withdraw = await screen.findByRole("form", { name: "회원 탈퇴" });
    await user.type(within(withdraw).getByLabelText(/^비밀번호/), "x");
    await user.click(screen.getByRole("button", { name: "탈퇴하기" }));
    const dialog = await screen.findByRole("dialog", { name: "회원 탈퇴" });
    await user.click(within(dialog).getByRole("button", { name: "탈퇴" }));

    expect(within(dialog).getByRole("button", { name: "닫기" })).toBeDisabled();
    await user.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "회원 탈퇴" })).toBeInTheDocument();
    answer();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("탈퇴 비밀번호가 틀리면 오류 문구를 보여 준다", async () => {
    session = ME;
    server.use(http.delete("*/api/v1/user/me", () => fail(400, "PASSWORD_MISMATCH")));
    const user = userEvent.setup();
    open("/me/password");
    const withdraw = await screen.findByRole("form", { name: "회원 탈퇴" });

    await user.type(within(withdraw).getByLabelText(/^비밀번호/), "x");
    await user.click(screen.getByRole("button", { name: "탈퇴하기" }));
    await user.click(await screen.findByRole("button", { name: "탈퇴" }));

    await waitFor(() =>
      expect(within(withdraw).getByRole("alert")).toHaveTextContent(
        "현재 비밀번호가 맞지 않습니다",
      ),
    );
  });
});

describe("세션이 끊기면", () => {
  it("다른 요청이 401 UNAUTHENTICATED를 받으면 로그인 화면으로 간다", async () => {
    session = ME;
    server.use(http.post("*/api/v1/user/me/password", () => fail(401, "UNAUTHENTICATED")));
    const router = open("/me/password");

    await userEvent.type(await screen.findByLabelText(/^지금 비밀번호/), "a");
    await userEvent.type(screen.getByLabelText(/^새 비밀번호(?! 확인)/), "b");
    await userEvent.type(screen.getByLabelText(/^새 비밀번호 확인/), "b");
    await userEvent.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
});

describe("권한이 바뀌면 (U4-14)", () => {
  /** 비밀번호 바꾸기를 누르면 서버가 권한이 없다(403 FORBIDDEN)고 답한다. 그 사이 권한을 after로 바꿔 둔다. */
  async function forbiddenAfter(after: typeof ME) {
    let meReads = 0;
    session = ME;
    server.use(
      http.get("*/api/v1/user/me", () => {
        meReads += 1;
        return ok(session);
      }),
      http.post("*/api/v1/user/me/password", () => {
        session = after;
        return fail(403, "FORBIDDEN");
      }),
    );
    open("/me/password");
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(/^지금 비밀번호/), "a");
    await ui.type(screen.getByLabelText(/^새 비밀번호(?! 확인)/), "b");
    await ui.type(screen.getByLabelText(/^새 비밀번호 확인/), "b");
    const before = meReads;
    await ui.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
    await waitFor(() => expect(meReads).toBe(before + 1));
  }

  it("서버가 권한이 없다고 하면 내 정보를 다시 읽고, 권한이 바뀌었으면 메뉴를 새로 그렸다고 알린다", async () => {
    await forbiddenAfter({ ...ME, permissions: ["STOCK_OPERATE", "APPROVE"] });
    expect(await screen.findByText("권한이 바뀌어 메뉴를 새로 그렸습니다")).toBeInTheDocument();
  });

  it("다시 읽은 권한이 그대로면 알리지 않는다", async () => {
    await forbiddenAfter({ ...ME, permissions: [...ME.permissions] });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("권한이 바뀌어 메뉴를 새로 그렸습니다")).not.toBeInTheDocument();
  });
});
