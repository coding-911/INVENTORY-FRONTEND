import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const ADMIN_ROLE = { id: "0195f0b2-0000-7000-8000-0000000000a1", code: "ADMIN", name: "관리자" };
const OPERATOR_ROLE = {
  id: "0195f0b2-0000-7000-8000-0000000000a2",
  code: "OPERATOR_BASIC",
  name: "입력자",
};
const ME_ID = "0195f0b2-0000-7000-8000-000000000001";
const LEE_ID = "0195f0b2-0000-7000-8000-000000000002";

const ADMIN_ME = {
  id: ME_ID,
  loginId: "admin",
  name: "관리자",
  role: ADMIN_ROLE,
  permissions: ["USER_MANAGE"],
  mustChangePassword: false,
};

function user(id: string, loginId: string, name: string, role = OPERATOR_ROLE) {
  return {
    id,
    loginId,
    name,
    email: `${loginId}@example.com`,
    isActive: true,
    role,
    mustChangePassword: false,
    lastLoginAt: "2026-12-01T01:00:00Z",
    createdAt: "2026-11-30T01:00:00Z",
    updatedAt: "2026-11-30T01:00:00Z",
    version: 3,
  };
}

const LOST = "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요";

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, errors?: unknown[]) =>
  HttpResponse.json(
    { status, code, message: serverMessage(code), data: errors ? { errors } : null },
    { status },
  );

let me: Record<string, unknown> = ADMIN_ME;
let users = [user(ME_ID, "admin", "관리자", ADMIN_ROLE), user(LEE_ID, "lee", "이입력")];
let listUrls: URL[] = [];
let lastBody: unknown;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/user/role", () => ok([ADMIN_ROLE, OPERATOR_ROLE])),
  http.get("*/api/v1/user", ({ request }) => {
    listUrls.push(new URL(request.url));
    return ok({ items: users, page: 1, size: 50, totalCount: users.length });
  }),
  http.get("*/api/v1/user/:id", ({ params }) => {
    const found = users.find((u) => u.id === params.id);
    return found ? ok(found) : fail(404, "NOT_FOUND");
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
  server.resetHandlers();
  me = ADMIN_ME;
  users = [user(ME_ID, "admin", "관리자", ADMIN_ROLE), user(LEE_ID, "lee", "이입력")];
  listUrls = [];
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

const lastListUrl = () => listUrls[listUrls.length - 1]!;

describe("S-91 사용자 관리 목록", () => {
  it("USER_MANAGE가 없으면 화면과 상단 메뉴를 보여 주지 않는다", async () => {
    me = { ...ADMIN_ME, permissions: ["STOCK_OPERATE"] };
    open("/admin/users");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "사용자 관리" })).not.toBeInTheDocument();
    expect(listUrls).toHaveLength(0);
  });

  it("계정 목록을 보여 주고, 검색어·정렬을 주소와 요청에 담는다", async () => {
    const router = open("/admin/users");
    const table = await screen.findByRole("table", { name: "사용자 목록" });
    expect(await within(table).findByRole("link", { name: "lee" })).toBeInTheDocument();
    expect(within(table).getByText("이입력")).toBeInTheDocument();
    expect(lastListUrl().searchParams.get("page")).toBe("1");
    expect(lastListUrl().searchParams.get("size")).toBe("50");

    const ui = userEvent.setup();
    await ui.type(screen.getByLabelText("로그인 ID·이름"), "lee");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("keyword")).toBe("lee"));
    expect(router.state.location.search).toContain("keyword=lee");

    await ui.click(screen.getByRole("button", { name: "이름" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("name,asc"));
    await ui.click(screen.getByRole("button", { name: "이름" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("name,desc"));
    await ui.click(screen.getByRole("button", { name: "마지막 로그인" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("lastLoginAt,desc"));
  });

  it("역할 필터는 여러 개를 함께 고른다", async () => {
    const router = open("/admin/users");
    await screen.findByRole("table", { name: "사용자 목록" });
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("combobox", { name: "역할" }));
    await ui.click(await screen.findByRole("option", { name: "관리자" }));
    await ui.click(screen.getByRole("option", { name: "입력자" }));
    await waitFor(() =>
      expect(lastListUrl().searchParams.getAll("role")).toEqual(["ADMIN", "OPERATOR_BASIC"]),
    );
    expect(new URLSearchParams(router.state.location.search).getAll("role")).toEqual([
      "ADMIN",
      "OPERATOR_BASIC",
    ]);

    await ui.click(screen.getByRole("option", { name: "관리자" }));
    await waitFor(() =>
      expect(lastListUrl().searchParams.getAll("role")).toEqual(["OPERATOR_BASIC"]),
    );
  });

  it("주소의 조건으로 목록을 연다 (새로고침·링크)", async () => {
    open("/admin/users?role=ADMIN&role=OPERATOR_BASIC&isActive=false&page=2");
    await screen.findByRole("table", { name: "사용자 목록" });
    await waitFor(() => expect(listUrls.length).toBeGreaterThan(0));
    const params = lastListUrl().searchParams;
    expect(params.getAll("role")).toEqual(["ADMIN", "OPERATOR_BASIC"]);
    expect(params.get("isActive")).toBe("false");
    expect(params.get("page")).toBe("2");
  });
});

describe("S-91 계정 등록", () => {
  async function fillCreate(confirm = "first-pw", email = "") {
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "계정 등록" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 등록" });
    await ui.type(within(dialog).getByLabelText("로그인 ID *"), "park");
    await ui.type(within(dialog).getByLabelText("이름 *"), "박신규");
    if (email) await ui.type(within(dialog).getByLabelText("이메일"), email);
    await ui.type(within(dialog).getByLabelText("처음 비밀번호 *"), "first-pw");
    await ui.type(within(dialog).getByLabelText("처음 비밀번호 확인 *"), confirm);
    await ui.click(within(dialog).getByRole("combobox", { name: "역할" }));
    await ui.click(await screen.findByRole("option", { name: "입력자" }));
    await ui.click(within(dialog).getByRole("button", { name: "등록" }));
    return dialog;
  }

  it("등록하고 그 계정 상세로 간다. 확인 칸은 보내지 않고 빈 이메일은 빼고 보낸다", async () => {
    const PARK_ID = "0195f0b2-0000-7000-8000-000000000003";
    server.use(
      http.post("*/api/v1/user", async ({ request }) => {
        lastBody = await request.json();
        users = [...users, { ...user(PARK_ID, "park", "박신규"), mustChangePassword: true }];
        return ok(users[users.length - 1], 201);
      }),
    );
    const router = open("/admin/users");
    await fillCreate();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/users/${PARK_ID}`));
    expect(lastBody).toEqual({
      loginId: "park",
      name: "박신규",
      password: "first-pw",
      roleId: OPERATOR_ROLE.id,
    });
    expect(await screen.findByRole("heading", { name: "park" })).toBeInTheDocument();
    expect(screen.getByText("park 계정을 등록했습니다")).toBeInTheDocument();
  });

  it("비밀번호 확인이 다르면 보내지 않는다", async () => {
    open("/admin/users");
    const dialog = await fillCreate("other");
    expect(await within(dialog).findByText("비밀번호가 서로 다릅니다")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
  });

  it("이메일 형식이 아니면 보내지 않는다", async () => {
    open("/admin/users");
    const dialog = await fillCreate("first-pw", "park@vertiv");
    expect(
      await within(dialog).findByText("이메일 형식(아이디@도메인.끝)이 아닙니다"),
    ).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
  });

  it("로그인 ID가 겹치면 서버 오류 문구를 보여 준다", async () => {
    server.use(http.post("*/api/v1/user", () => fail(400, "USER_LOGIN_ID_DUPLICATE")));
    open("/admin/users");
    const dialog = await fillCreate();
    expect(await within(dialog).findByText("이미 있는 로그인 ID입니다")).toBeInTheDocument();
  });

  it("응답을 못 받으면 먼저 확인하게 하고, 닫으면 만들어진 계정이 목록에 보인다", async () => {
    server.use(
      http.post("*/api/v1/user", () => {
        users = [...users, user("0195f0b2-0000-7000-8000-000000000003", "park", "박신규")];
        return HttpResponse.error();
      }),
    );
    open("/admin/users");
    const dialog = await fillCreate();
    expect(await within(dialog).findByText(LOST)).toBeInTheDocument();
    expect(screen.queryByText("park")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await screen.findByText("park")).toBeInTheDocument();
  });
});

describe("S-91 계정 상세", () => {
  it("남의 계정: 폼 전체와 받은 version을 보내 저장한다", async () => {
    server.use(
      http.patch("*/api/v1/user/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...users[1], name: "이수정", version: 4 });
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    const ui = userEvent.setup();
    const name = within(form).getByLabelText("이름 *");
    await ui.clear(name);
    await ui.type(name, "이수정");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({
        name: "이수정",
        email: "lee@example.com",
        roleId: OPERATOR_ROLE.id,
        version: 3,
      }),
    );
  });

  it("사용 중지는 화면 머리에서 한 번 더 묻고 사용 여부와 version만 보낸다(MS8)", async () => {
    let lastBody: unknown;
    server.use(
      http.patch("*/api/v1/user/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...users[1], isActive: false, version: 4 });
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const ui = userEvent.setup();
    expect(
      within(await screen.findByRole("form", { name: "계정 수정" })).queryByRole("switch"),
    ).toBeNull();
    await ui.click(screen.getByRole("button", { name: "사용 중지" }));
    const dialog = screen.getByRole("dialog", { name: "계정 사용 중지" });
    expect(dialog).toHaveTextContent("바로 로그아웃");
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(lastBody).toEqual({ isActive: false, version: 3 }));
  });

  it("역할 목록을 읽기 전에도 지금 역할을 보이고 select 경고를 내지 않는다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get("*/api/v1/user/role", async () => {
        await held;
        return ok([ADMIN_ROLE, OPERATOR_ROLE]);
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    expect(within(form).getByRole("combobox", { name: /역할/ })).toHaveTextContent("입력자");
    const outOfRange = [...warn.mock.calls, ...error.mock.calls].filter((call) =>
      String(call[0]).includes("out-of-range"),
    );
    expect(outOfRange).toEqual([]);
    release();
    warn.mockRestore();
    error.mockRestore();
  });

  it("자기 계정: 역할·사용 여부를 바꿀 수 없고 삭제가 없다", async () => {
    open(`/admin/users/${ME_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    expect(within(form).getByRole("combobox", { name: "역할" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.queryByRole("button", { name: "사용 중지" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "계정 삭제" })).not.toBeInTheDocument();
  });

  it("다른 사람이 먼저 고쳤으면 최신 내용을 다시 불러온다", async () => {
    server.use(http.patch("*/api/v1/user/:id", () => fail(409, "VERSION_CONFLICT")));
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("이름 *"), "2");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText("다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요"),
    ).toBeInTheDocument();

    users = [users[0]!, { ...users[1]!, name: "이최신", version: 5 }];
    await ui.click(screen.getByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(within(form).getByLabelText("이름 *")).toHaveValue("이최신"));
  });

  it("넣던 값이 있으면 다시 읽어 와도 그대로 두고, 폼을 채운 때의 version으로 저장해 충돌로 안다", async () => {
    server.use(
      http.patch("*/api/v1/user/:id", async ({ request }) => {
        lastBody = await request.json();
        return fail(409, "VERSION_CONFLICT");
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("이름 *"), "2");

    // 다른 사람이 사용을 끄고 역할을 바꿨다.
    users = [users[0]!, { ...users[1]!, role: ADMIN_ROLE, isActive: false, version: 4 }];
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByText("사용 중지")).toBeInTheDocument();
    expect(within(form).getByLabelText("이름 *")).toHaveValue("이입력2");

    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await ui.click(await within(form).findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(lastBody).toMatchObject({ name: "이입력2", version: 3 });
    await waitFor(() => expect(within(form).getByLabelText("이름 *")).toHaveValue("이입력"));
    expect(screen.getByRole("button", { name: "다시 사용" })).toBeInTheDocument();
  });

  it("넣던 이름이 있는 채 비밀번호를 초기화해도 이름을 새 version으로 저장한다", async () => {
    server.use(
      http.post("*/api/v1/user/:id/password-reset", () => {
        users = [users[0]!, { ...users[1]!, mustChangePassword: true, version: 4 }];
        return ok(null);
      }),
      http.patch("*/api/v1/user/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...users[1], name: "이입력2", version: 5 });
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    const reset = screen.getByRole("form", { name: "비밀번호 초기화" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("이름 *"), "2");
    await ui.type(within(reset).getByLabelText("새 비밀번호 *"), "reset-pw");
    await ui.type(within(reset).getByLabelText("새 비밀번호 확인 *"), "reset-pw");
    await ui.click(within(reset).getByRole("button", { name: "비밀번호 초기화" }));
    await screen.findByText("비밀번호 변경 필요");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toMatchObject({ name: "이입력2", version: 4 }));
  });

  it("수정·비밀번호 초기화·삭제의 응답을 못 받으면 먼저 확인하게 한다", async () => {
    server.use(
      http.patch("*/api/v1/user/:id", () => HttpResponse.error()),
      http.post("*/api/v1/user/:id/password-reset", () => HttpResponse.error()),
      http.delete("*/api/v1/user/:id", () => {
        users = [users[0]!];
        return HttpResponse.error();
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "계정 수정" });
    const reset = screen.getByRole("form", { name: "비밀번호 초기화" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("이름 *"), "2");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(form).findByText(LOST)).toBeInTheDocument();

    await ui.type(within(reset).getByLabelText("새 비밀번호 *"), "reset-pw");
    await ui.type(within(reset).getByLabelText("새 비밀번호 확인 *"), "reset-pw");
    await ui.click(within(reset).getByRole("button", { name: "비밀번호 초기화" }));
    expect(await within(reset).findByText(LOST)).toBeInTheDocument();

    await ui.click(screen.getByRole("button", { name: "계정 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByText(LOST)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("없거나 삭제된 계정입니다.")).toBeInTheDocument();
  });

  it("비밀번호를 초기화한다", async () => {
    server.use(
      http.post("*/api/v1/user/:id/password-reset", async ({ request }) => {
        lastBody = await request.json();
        return ok(null);
      }),
    );
    open(`/admin/users/${LEE_ID}`);
    const form = await screen.findByRole("form", { name: "비밀번호 초기화" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("새 비밀번호 *"), "reset-pw");
    await ui.type(within(form).getByLabelText("새 비밀번호 확인 *"), "reset-pw");
    await ui.click(within(form).getByRole("button", { name: "비밀번호 초기화" }));
    expect(await within(form).findByText(/비밀번호를 초기화했습니다/)).toBeInTheDocument();
    expect(lastBody).toEqual({ newPassword: "reset-pw" });
  });

  it("확인을 받고 지운 뒤 목록으로 돌아간다", async () => {
    server.use(
      http.delete("*/api/v1/user/:id", async ({ request }) => {
        lastBody = await request.json();
        users = users.filter((u) => u.id !== LEE_ID);
        return ok(null);
      }),
    );
    const router = open(`/admin/users/${LEE_ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "계정 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 삭제" });
    expect(lastBody).toBeUndefined();
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/users"));
    expect(lastBody).toEqual({ version: 3 });
    const table = await screen.findByRole("table", { name: "사용자 목록" });
    await waitFor(() => expect(within(table).queryByText("lee")).not.toBeInTheDocument());
  });

  it("고치던 값이나 새 비밀번호가 있으면 떠나기 전에 묻고, 초기화·삭제한 뒤에는 묻지 않는다", async () => {
    let resets = 0;
    server.use(
      http.post("*/api/v1/user/:id/password-reset", () => {
        resets += 1;
        return ok(null);
      }),
      http.delete("*/api/v1/user/:id", () => ok(null)),
    );
    const router = open(`/admin/users/${LEE_ID}`);
    const ui = userEvent.setup();
    const stay = async () => {
      await ui.click(screen.getByRole("link", { name: "← 사용자 목록" }));
      const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
      await ui.click(within(dialog).getByRole("button", { name: "계속 입력" }));
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      expect(router.state.location.pathname).toBe(`/admin/users/${LEE_ID}`);
    };
    const reset = await screen.findByRole("form", { name: "비밀번호 초기화" });
    await ui.type(within(reset).getByLabelText("새 비밀번호 *"), "reset-pw");
    await stay();
    // Enter로는 보내지 않는다.
    await ui.type(within(reset).getByLabelText("새 비밀번호 확인 *"), "reset-pw{Enter}");
    expect(resets).toBe(0);
    await ui.click(within(reset).getByRole("button", { name: "비밀번호 초기화" }));
    await within(reset).findByText(/비밀번호를 초기화했습니다/);
    expect(resets).toBe(1);
    await ui.click(screen.getByRole("link", { name: "← 사용자 목록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/users"));

    await ui.click(await screen.findByRole("link", { name: "lee" }));
    await ui.type(await screen.findByLabelText("이름 *"), "2");
    await stay();
    await ui.click(screen.getByRole("button", { name: "계정 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/users"));
    expect(await screen.findByText("lee 계정을 삭제했습니다")).toBeInTheDocument();
  });

  it("마지막 관리자를 지우려 하면 서버 오류 문구를 보여 준다", async () => {
    users = [...users, user("0195f0b2-0000-7000-8000-000000000009", "boss", "대표", ADMIN_ROLE)];
    server.use(http.delete("*/api/v1/user/:id", () => fail(400, "USER_LAST_ADMIN")));
    open("/admin/users/0195f0b2-0000-7000-8000-000000000009");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "계정 삭제" }));
    await ui.click(
      within(await screen.findByRole("dialog", { name: "계정 삭제" })).getByRole("button", {
        name: "삭제",
      }),
    );
    expect(await screen.findByText("사용 중인 관리자가 한 명은 있어야 합니다")).toBeInTheDocument();
  });

  it("없는 계정이면 안내한다", async () => {
    open("/admin/users/0195f0b2-0000-7000-8000-00000000ffff");
    expect(await screen.findByText("없거나 삭제된 계정입니다.")).toBeInTheDocument();
  });
});
