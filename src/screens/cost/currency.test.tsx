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

const ADMIN_ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "admin",
  name: "관리자",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a1", code: "ADMIN", name: "관리자" },
  permissions: ["MASTER_MANAGE"],
  mustChangePassword: false,
};

const INITIAL = [
  { code: "KRW", name: "원화", minorUnit: 0, isActive: true },
  { code: "USD", name: "미국 달러", minorUnit: 2, isActive: false },
];

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data: null }, { status });

let me: Record<string, unknown> = ADMIN_ME;
let listCalls = 0;
let lastBody: unknown;
let lastPath: string | undefined;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/cost/currency", () => {
    listCalls += 1;
    return ok(INITIAL);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ADMIN_ME;
  listCalls = 0;
  lastBody = undefined;
  lastPath = undefined;
});
afterAll(() => server.close());

function open() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider
        router={createMemoryRouter(routes, { initialEntries: ["/admin/currencies"] })}
      />
    </QueryClientProvider>,
  );
}

function capturePatch() {
  server.use(
    http.patch("*/api/v1/cost/currency/:code", async ({ request, params }) => {
      lastPath = String(params.code);
      lastBody = await request.json();
      return ok(INITIAL[1]);
    }),
  );
}

describe("S-93 통화 관리", () => {
  it("MASTER_MANAGE가 없으면 화면과 메뉴를 보여 주지 않는다", async () => {
    me = { ...ADMIN_ME, permissions: ["USER_MANAGE"] };
    open();
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "통화" })).not.toBeInTheDocument();
    expect(listCalls).toBe(0);
  });

  it("모든 통화를 보여 주고, 상태는 사용·사용 중지이고, 원화에는 사용 중지가 없다", async () => {
    open();
    const table = await screen.findByRole("table", { name: "통화 목록" });
    expect(await within(table).findByText("미국 달러")).toBeInTheDocument();
    expect(within(table).getByText("원화")).toBeInTheDocument();
    expect(within(within(table).getByText("KRW").closest("tr")!).getByText("사용")).toBeVisible();
    expect(
      within(within(table).getByText("USD").closest("tr")!).getByText("사용 중지"),
    ).toBeVisible();
    expect(within(table).getByText("원화는 사용 중지할 수 없습니다")).toBeInTheDocument();
    expect(within(table).queryByRole("button", { name: "KRW 사용 중지" })).not.toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "USD 다시 사용" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "통화" })).toHaveAttribute("aria-current", "page");
  });

  it("통화를 등록한다. 코드는 대문자로 보내고 목록을 다시 불러온다", async () => {
    server.use(
      http.post("*/api/v1/cost/currency", async ({ request }) => {
        lastBody = await request.json();
        return ok({ code: "EUR", name: "유로", minorUnit: 2, isActive: true }, 201);
      }),
    );
    open();
    await screen.findByText("미국 달러");
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "통화 등록" }));
    const form = screen.getByRole("form", { name: "통화 등록" });
    await ui.type(within(form).getByLabelText("통화 코드 *"), "eur");
    await ui.type(within(form).getByLabelText("이름 *"), "유로");
    await ui.click(within(form).getByLabelText("바로 사용"));
    await ui.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() =>
      expect(lastBody).toEqual({ code: "EUR", name: "유로", minorUnit: 2, isActive: true }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(listCalls).toBe(2);
    expect(screen.getByText("유로 통화를 등록했습니다")).toBeInTheDocument();
  });

  it("코드가 영문 3자가 아니면 보내지 않는다", async () => {
    open();
    await screen.findByText("미국 달러");
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "통화 등록" }));
    const form = screen.getByRole("form", { name: "통화 등록" });
    await ui.type(within(form).getByLabelText("통화 코드 *"), "E1");
    await ui.type(within(form).getByLabelText("이름 *"), "유로");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(await within(form).findByText("영문 3자로 넣어 주세요 (예: EUR)")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
  });

  it("이미 있는 코드면 서버 오류 문구를 보여 준다", async () => {
    server.use(http.post("*/api/v1/cost/currency", () => fail(400, "CURRENCY_CODE_DUPLICATE")));
    open();
    await screen.findByText("미국 달러");
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "통화 등록" }));
    const form = screen.getByRole("form", { name: "통화 등록" });
    await ui.type(within(form).getByLabelText("통화 코드 *"), "USD");
    await ui.type(within(form).getByLabelText("이름 *"), "달러");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(await within(form).findByText("이미 있는 통화입니다")).toBeInTheDocument();
  });

  it("등록·이름 바꾸기·다시 사용의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 목록을 다시 읽는다", async () => {
    server.use(
      http.post("*/api/v1/cost/currency", () => HttpResponse.error()),
      http.patch("*/api/v1/cost/currency/:code", () => HttpResponse.error()),
    );
    open();
    const ui = userEvent.setup();
    await screen.findByText("미국 달러");

    /** 보낸 뒤 안내를 보고 닫으면 그때 목록을 한 번 더 읽는다. */
    async function loseAndClose(send: string, close: string) {
      const before = listCalls;
      const dialog = screen.getByRole("dialog");
      await ui.click(within(dialog).getByRole("button", { name: send }));
      expect(
        await within(dialog).findByText(/처리됐는지 알 수 없습니다. 다시 보내기 전에/),
      ).toBeInTheDocument();
      expect(listCalls).toBe(before);
      await ui.click(within(dialog).getByRole("button", { name: close }));
      await waitFor(() => expect(listCalls).toBe(before + 1));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }

    await ui.click(screen.getByRole("button", { name: "통화 등록" }));
    const add = screen.getByRole("form", { name: "통화 등록" });
    await ui.type(within(add).getByLabelText("통화 코드 *"), "EUR");
    await ui.type(within(add).getByLabelText("이름 *"), "유로");
    await loseAndClose("등록", "취소");

    await ui.click(screen.getByRole("button", { name: "USD 이름 바꾸기" }));
    await ui.type(
      within(screen.getByRole("form", { name: "통화 이름 바꾸기" })).getByLabelText("이름 *"),
      " 2",
    );
    await loseAndClose("저장", "취소");

    await ui.click(screen.getByRole("button", { name: "USD 다시 사용" }));
    await loseAndClose("다시 사용", "닫기");
  });

  it("외화를 다시 사용할 때 한 번 더 묻고, 사용 여부만 보낸다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "USD 다시 사용" }));
    const dialog = screen.getByRole("dialog", { name: "USD(미국 달러) 다시 사용" });
    expect(within(dialog).getByText(/통화·환율 칸이 보입니다/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "다시 사용" }));

    await waitFor(() => expect(lastBody).toEqual({ isActive: true }));
    expect(lastPath).toBe("USD");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(listCalls).toBe(2);
  });

  it("이름을 바꾼다. 이름만 보낸다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "USD 이름 바꾸기" }));
    const form = screen.getByRole("form", { name: "통화 이름 바꾸기" });
    const name = within(form).getByLabelText("이름 *");
    expect(name).toHaveValue("미국 달러");
    await ui.clear(name);
    await ui.type(name, "US 달러");
    await ui.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(lastBody).toEqual({ name: "US 달러" }));
    expect(lastPath).toBe("USD");
  });
});
