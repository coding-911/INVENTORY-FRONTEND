import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "./queryClient";
import { routes } from "./router";

// 기준 정보·장비·프로젝트의 입력 대화상자: 보내는 동안에는 닫을 수 없다(컨벤션 "대화상자 닫기").
// 화면 문구는 여기 두지 않고 사례로 받는다.

const ME = {
  id: "user-1",
  loginId: "kim",
  name: "김관리",
  role: { id: "role-1", code: "ADMIN", name: "관리" },
  permissions: [
    "MASTER_MANAGE",
    "PARTNER_MANAGE",
    "DOCUMENT_MANAGE",
    "USER_MANAGE",
    "STOCK_OPERATE",
    "COST_VIEW",
    "COST_EDIT",
  ],
  mustChangePassword: false,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
export const page = (...items: unknown[]) => ({
  items,
  page: 1,
  size: 50,
  totalCount: items.length,
});

interface Case {
  name: string;
  path: string;
  /** 여는 버튼이 메뉴 안에 있으면 메뉴를 여는 버튼. opener는 그 메뉴 항목이다. */
  menu?: string;
  opener: string;
  /** 넣을 칸과 값. */
  type: Record<string, string>;
  /** 고를 칸과 값. */
  pick?: [string, string];
  submit: string;
  /** 닫는 버튼. */
  cancel: string;
}

/** answers는 이 화면들이 부르는 조회의 응답(주소 → data). 여기 없는 조회는 빈 목록이다. */
export function lostResponseDialogs(cases: Case[], answers: Record<string, unknown> = {}) {
  const all: Record<string, unknown> = { "/user/me": ME, ...answers };
  let answer: (() => void) | undefined;

  const server = setupServer(
    http.get("*/api/v1/*", ({ request }) =>
      ok(all[new URL(request.url).pathname.replace("/api/v1", "")] ?? page()),
    ),
    // 등록·수정은 answer를 부를 때까지 기다리다 응답을 잃는다.
    http.all("*/api/v1/*", async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return HttpResponse.error();
    }),
  );

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterEach(() => (answer = undefined));
  afterAll(() => server.close());

  describe("입력 대화상자 닫기", () => {
    it.each(cases)("$name: 보내는 동안에는 닫을 수 없고, 응답이 오면 닫는다", async (c) => {
      render(
        <QueryClientProvider client={createQueryClient()}>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: [c.path] })} />
        </QueryClientProvider>,
      );
      // 파일의 첫 화면은 그리는 데 오래 걸릴 수 있다.
      await screen.findByRole("main", {}, { timeout: 5000 });
      const ui = userEvent.setup();
      if (c.menu) {
        await ui.click(await screen.findByRole("button", { name: c.menu }));
        await ui.click(await screen.findByRole("menuitem", { name: c.opener }));
      } else {
        await ui.click(await screen.findByRole("button", { name: c.opener }));
      }
      const dialog = await screen.findByRole("dialog");
      for (const [label, text] of Object.entries(c.type)) {
        await ui.type(within(dialog).getByLabelText(new RegExp(`^${label}( \\*)?$`)), text);
      }
      if (c.pick) {
        await ui.click(within(dialog).getByRole("combobox", { name: c.pick[0] }));
        await ui.click(await screen.findByRole("option", { name: c.pick[1] }));
      }
      await ui.click(within(dialog).getByRole("button", { name: c.submit }));
      await waitFor(() => expect(answer).toBeDefined());
      const cancel = within(dialog).getByRole("button", { name: c.cancel });
      expect(cancel).toBeDisabled();

      answer!();
      await waitFor(() => expect(cancel).toBeEnabled());
      await ui.click(cancel);
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
    });
  });
}
