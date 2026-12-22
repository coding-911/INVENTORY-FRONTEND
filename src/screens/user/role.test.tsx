import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const ADMIN_ID = "0195f0b2-0000-7000-8000-0000000000a1";
const OPERATOR_ID = "0195f0b2-0000-7000-8000-0000000000a2";
const VIEWER_ID = "0195f0b2-0000-7000-8000-0000000000a3";

const PERMISSIONS = [
  { code: "PRODUCT_MANAGE", name: "제품 관리", description: "제품 등록·수정" },
  { code: "COST_VIEW", name: "금액 보기", description: "단가·금액을 본다" },
  { code: "COST_EDIT", name: "금액 수정", description: "단가·금액을 고친다" },
  { code: "USER_MANAGE", name: "계정·역할 관리", description: "계정과 역할" },
];
const ROLES = [
  {
    id: ADMIN_ID,
    code: "ADMIN",
    name: "관리자",
    permissions: PERMISSIONS.map((p) => p.code),
    version: 0,
  },
  {
    id: OPERATOR_ID,
    code: "OPERATOR_BASIC",
    name: "일반 운영자",
    description: "일상 처리",
    permissions: ["PRODUCT_MANAGE"],
    version: 3,
  },
  { id: VIEWER_ID, code: "USER_BASIC", name: "일반 사용자", permissions: [], version: 0 },
];

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: VIEWER_ID, code: "USER_BASIC", name: "일반 사용자" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const MANAGER = {
  ...ME,
  role: { id: OPERATOR_ID, code: "OPERATOR_BASIC", name: "일반 운영자" },
  permissions: ["USER_MANAGE"],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data: null }, { status });

let me: Record<string, unknown> = MANAGER;
let meCalls = 0;
let roleCalls = 0;
let lastBody: unknown;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => {
    meCalls += 1;
    return ok(me);
  }),
  http.get("*/api/v1/user/role", () => {
    roleCalls += 1;
    return ok(ROLES);
  }),
  http.get("*/api/v1/user/permission", () => ok(PERMISSIONS)),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = MANAGER;
  meCalls = 0;
  roleCalls = 0;
  lastBody = undefined;
});
afterAll(() => server.close());

function open(path: string) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

function capture(method: "post" | "patch" | "delete", path: string, respond: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      lastBody = await request.json();
      return respond();
    }),
  );
}

describe("S-97 역할 관리", () => {
  it("USER_MANAGE가 없으면 메뉴가 없고 주소로 들어와도 막힌다", async () => {
    me = ME;
    open("/admin/roles");

    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "역할" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "설정" })).not.toBeInTheDocument();
  });

  it("권한 이름을 보여 주고, 관리자 역할은 고정이라 버튼이 없다", async () => {
    open("/");
    await userEvent.click(await screen.findByRole("button", { name: "설정" }));
    await userEvent.click(await screen.findByRole("link", { name: "역할" }));

    const table = await screen.findByRole("table", { name: "역할 목록" });
    const operator = (await within(table).findByText("일반 운영자")).closest("tr")!;
    expect(await within(operator).findByText("제품 관리")).toBeInTheDocument();
    const viewer = within(table).getByText("일반 사용자").closest("tr")!;
    expect(within(viewer).getByText("없음 (보기만)")).toBeInTheDocument();
    const admin = within(table).getByText("관리자").closest("tr")!;
    expect(within(admin).getByText("고정")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "관리자 고치기" })).not.toBeInTheDocument();
  });

  it("역할을 등록한다. 금액 수정만 고르면 금액 보기를 함께 고르라고 한다", async () => {
    capture("post", "*/api/v1/user/role", () => ok(ROLES[1], 201));
    open("/admin/roles");

    await userEvent.click(await screen.findByRole("button", { name: "역할 등록" }));
    const form = screen.getByRole("form", { name: "역할 등록" });
    await userEvent.type(within(form).getByLabelText("역할 코드 *"), "TEAM_LEAD");
    await userEvent.type(within(form).getByLabelText("역할 이름 *"), "팀장");
    await userEvent.click(await within(form).findByRole("checkbox", { name: /^금액 수정/ }));
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(
      await within(form).findByText("금액 수정에는 금액 보기가 함께 있어야 합니다"),
    ).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
    const view = within(form).getByRole("checkbox", { name: /^금액 보기/ });
    await waitFor(() => expect(view).toHaveFocus());
    expect(view).toBeInvalid();
    expect(view).toHaveAccessibleDescription("금액 수정에는 금액 보기가 함께 있어야 합니다");

    await userEvent.click(view);
    expect(view).toBeValid();
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(lastBody).toEqual({
        code: "TEAM_LEAD",
        name: "팀장",
        description: "",
        permissions: ["COST_EDIT", "COST_VIEW"],
      }),
    );
    expect(await screen.findByText("팀장 역할을 등록했습니다")).toBeInTheDocument();
  });

  it("고칠 때는 코드를 바꿀 수 없고 바꾼 칸만 보낸다. 내 역할이면 내 권한을 다시 읽는다", async () => {
    capture("patch", "*/api/v1/user/role/:id", () => ok(ROLES[1]));
    open("/admin/roles");

    await userEvent.click(await screen.findByRole("button", { name: "일반 운영자 고치기" }));
    const form = screen.getByRole("form", { name: "일반 운영자 고치기" });
    expect(within(form).getByLabelText("역할 코드")).toBeDisabled();
    await userEvent.click(await within(form).findByRole("checkbox", { name: /^금액 보기/ }));
    const before = meCalls;
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(lastBody).toEqual({ version: 3, permissions: ["PRODUCT_MANAGE", "COST_VIEW"] }),
    );
    await waitFor(() => expect(meCalls).toBeGreaterThan(before));
  });

  it("등록의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 목록을 다시 읽는다", async () => {
    capture("post", "*/api/v1/user/role", () => HttpResponse.error());
    open("/admin/roles");
    const ui = userEvent.setup();
    await screen.findByText("OPERATOR_BASIC");
    await ui.click(screen.getByRole("button", { name: "역할 등록" }));
    const form = screen.getByRole("form", { name: "역할 등록" });
    await ui.type(within(form).getByLabelText("역할 코드 *"), "TEAM_LEAD");
    await ui.type(within(form).getByLabelText("역할 이름 *"), "팀장");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(
      await within(form).findByText(/처리됐는지 알 수 없습니다. 다시 보내기 전에/),
    ).toBeInTheDocument();
    expect(roleCalls).toBe(1);
    await ui.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(roleCalls).toBe(2));
  });

  it("다른 사람이 먼저 고쳤으면 저장·삭제 대신 최신 내용 다시 보기를 두고, 누르면 목록을 다시 읽는다", async () => {
    capture("patch", "*/api/v1/user/role/:id", () => fail(409, "VERSION_CONFLICT"));
    capture("delete", "*/api/v1/user/role/:id", () => fail(409, "VERSION_CONFLICT"));
    open("/admin/roles");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "일반 운영자 고치기" }));
    const form = screen.getByRole("form", { name: "일반 운영자 고치기" });
    await ui.type(within(form).getByLabelText("역할 이름 *"), "2");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await ui.click(await screen.findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(roleCalls).toBe(2);

    await ui.click(screen.getByRole("button", { name: "일반 사용자 삭제" }));
    const dialog = screen.getByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(roleCalls).toBe(3);
  });

  it("그 역할인 계정이 있으면 지우지 못하고 이유를 보여 준다", async () => {
    capture("delete", "*/api/v1/user/role/:id", () => fail(400, "ROLE_IN_USE"));
    open("/admin/roles");

    await userEvent.click(await screen.findByRole("button", { name: "일반 사용자 삭제" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "삭제" }));

    expect(
      await within(dialog).findByText("이 역할을 쓰는 계정이 있어 지울 수 없습니다"),
    ).toBeInTheDocument();
    expect(lastBody).toEqual({ version: 0 });
  });
});
