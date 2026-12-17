import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createQueryClient } from "./queryClient";
import { routes } from "./router";

// 상세 화면의 수정 폼: 저장하면 저장한 내용으로 채우고, 그 뒤에 다시 읽어 온 것이 새로 넣던 값을 지우지 않는다.
// 화면 문구는 여기 두지 않고 사례로 받는다.

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

/** 고치는 대상. 저장하면 서버처럼 앞뒤 공백을 떼고, 바뀐 것이 있을 때만 version을 올린다. */
let api: string;
let stored: Record<string, unknown>;
let sent: Record<string, unknown>[];
let reads: number;
/** 대상 조회가 이것을 기다린 뒤 답한다. */
let hold: Promise<void> | undefined;
/** 저장이 이것을 기다린 뒤 답한다. */
let holdSave: Promise<void> | undefined;
/** 저장이 실패한다. */
let failSave: boolean;
/** 삭제가 보낸 version. */
let removed: unknown[];

interface Case {
  name: string;
  path: string;
  /** 고치는 대상의 API 주소. */
  api: string;
  value: Record<string, unknown>;
  /** 값을 넣어 볼 칸과 그 칸의 API 필드. */
  field: RegExp;
  key: string;
  /** 다른 사람이 고친 값. */
  other: Record<string, unknown>;
  /** 저장 버튼과 저장한 뒤의 안내. */
  save: string;
  saved: string;
  /** 삭제 버튼과 확인 대화상자의 삭제 버튼. */
  remove: RegExp;
  confirmRemove: string;
}

async function open(c: Case) {
  api = c.api;
  stored = { ...c.value, [c.key]: "처음", version: 1 };
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [c.path] })} />
    </QueryClientProvider>,
  );
  // 파일의 첫 화면은 그리는 데 오래 걸릴 수 있다.
  await screen.findByRole("main", {}, { timeout: 5000 });
  const field = await screen.findByLabelText<HTMLInputElement>(c.field);
  expect(field).toHaveValue("처음");
  return { ui: userEvent.setup(), field, save: screen.getByRole("button", { name: c.save }) };
}

/** 다른 창에 다녀온다. 이 화면을 다시 읽는다. */
async function comeBack() {
  const before = reads;
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await waitFor(() => expect(reads).toBe(before + 1));
  // 읽은 것이 화면에 반영될 때까지 기다린다.
  await new Promise((resolve) => setTimeout(resolve, 50));
}

/** answers는 대상 말고 이 화면들이 부르는 조회의 응답(주소 → data). 여기 없는 조회는 빈 목록이다. */
export function editFormScreens(cases: Case[], answers: Record<string, unknown> = {}) {
  const server = setupServer(
    http.get("*/api/v1/user/me", () =>
      ok({
        id: "user-1",
        loginId: "kim",
        name: "김관리",
        role: { id: "role-1", code: "ADMIN", name: "관리" },
        permissions: [
          "PRODUCT_MANAGE",
          "MASTER_MANAGE",
          "PARTNER_MANAGE",
          "DOCUMENT_MANAGE",
          "USER_MANAGE",
        ],
        mustChangePassword: false,
      }),
    ),
    http.get("*/api/v1/*", async ({ request }) => {
      const path = new URL(request.url).pathname.replace("/api/v1", "");
      if (path !== api) {
        return ok(answers[path] ?? { items: [], page: 1, size: 50, totalCount: 0 });
      }
      reads++;
      await hold;
      return ok(stored);
    }),
    http.patch("*/api/v1/*", async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sent.push(body);
      await holdSave;
      if (failSave)
        return HttpResponse.json({ status: 500, code: "INTERNAL_ERROR" }, { status: 500 });
      const next = { ...stored };
      for (const [key, value] of Object.entries(body)) {
        if (key in stored) next[key] = typeof value === "string" ? value.trim() : value;
      }
      const changed = JSON.stringify(next) !== JSON.stringify({ ...stored, version: body.version });
      stored = { ...next, version: Number(stored.version) + (changed ? 1 : 0) };
      return ok(stored);
    }),
    http.delete("*/api/v1/*", async ({ request }) => {
      removed.push(((await request.json()) as Record<string, unknown>).version);
      return ok(null);
    }),
  );

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    sent = [];
    reads = 0;
    hold = undefined;
    holdSave = undefined;
    failSave = false;
    removed = [];
  });
  afterEach(() => focusManager.setFocused(undefined));
  afterAll(() => server.close());

  describe("상세 화면의 수정 폼", () => {
    it.each(cases)(
      "$name: 저장한 내용으로 채우고, 같거나 새로운 version을 다시 읽어 와도 새로 넣던 값을 지우지 않는다",
      async (c) => {
        const { ui, field, save } = await open(c);
        let release = () => {};
        hold = new Promise<void>((resolve) => (release = resolve));
        await ui.type(field, " 하나 ");
        await ui.click(save);
        // 저장 뒤 다시 읽기가 끝나기 전에 이어서 넣는다.
        await waitFor(() => expect(field).toHaveValue("처음 하나"));
        await ui.type(field, " 둘");
        release();
        hold = undefined;
        await waitFor(() => expect(save).toBeEnabled());
        expect(field).toHaveValue("처음 하나 둘");
        await comeBack();
        expect(field).toHaveValue("처음 하나 둘");

        // 다른 사람이 고친 것을 다시 읽어 와도 넣던 값과 폼을 채운 때의 version은 그대로다.
        stored = { ...stored, ...c.other, version: 3 };
        await comeBack();
        expect(field).toHaveValue("처음 하나 둘");
        await ui.click(save);
        await waitFor(() => expect(sent).toHaveLength(2));
        expect(sent.map((body) => body.version)).toEqual([1, 2]);
        expect(sent[1]![c.key]).toBe("처음 하나 둘");
      },
    );

    it.each(cases)(
      "$name: 저장을 보내는 동안에는 폼을 막고, 답이 오면 다시 읽기를 기다리지 않고 푼다",
      async (c) => {
        const { ui, field, save } = await open(c);
        const form = field.closest("form")!;
        let answer = () => {};
        let release = () => {};
        holdSave = new Promise<void>((resolve) => (answer = resolve));
        hold = new Promise<void>((resolve) => (release = resolve));
        await ui.type(field, " 하나");
        expect(form).not.toHaveAttribute("inert");
        await ui.click(save);
        await waitFor(() => expect(sent).toHaveLength(1));
        expect(form).toHaveAttribute("inert");

        answer();
        await waitFor(() => expect(form).not.toHaveAttribute("inert"));
        expect(screen.getByText(c.saved)).toBeInTheDocument();
        release();
      },
    );

    it.each(cases)(
      "$name: 칸에서 Enter로 저장하면 실패해도 성공해도 포커스를 그 칸에 돌려놓는다",
      async (c) => {
        const { ui, field } = await open(c);
        const form = field.closest("form")!;
        await ui.type(field, " 하나");
        for (const fail of [true, false]) {
          failSave = fail;
          let answer = () => {};
          holdSave = new Promise<void>((resolve) => (answer = resolve));
          expect(field).toHaveFocus();
          fireEvent.submit(form);
          await waitFor(() => expect(form).toHaveAttribute("inert"));
          // 브라우저는 막힌 칸의 포커스를 뺀다. jsdom은 하지 않아 직접 뺀다.
          act(() => field.blur());
          answer();
          await waitFor(() => expect(form).not.toHaveAttribute("inert"));
          expect(field).toHaveFocus();
        }
        expect(screen.getByText(c.saved)).toBeInTheDocument();
      },
    );

    it.each(cases)(
      "$name: 저장을 보내는 동안 다른 곳으로 옮긴 포커스는 가져오지 않는다",
      async (c) => {
        const { ui, field } = await open(c);
        const form = field.closest("form")!;
        let answer = () => {};
        holdSave = new Promise<void>((resolve) => (answer = resolve));
        await ui.type(field, " 하나");
        fireEvent.submit(form);
        await waitFor(() => expect(form).toHaveAttribute("inert"));
        const other = screen.getByRole("button", { name: c.remove });
        act(() => other.focus());
        answer();
        await waitFor(() => expect(form).not.toHaveAttribute("inert"));
        expect(other).toHaveFocus();
      },
    );

    it.each(cases)(
      "$name: 저장한 뒤 다시 읽기가 끝나기 전에 지워도 저장한 version을 보낸다",
      async (c) => {
        const { ui, field, save } = await open(c);
        let release = () => {};
        hold = new Promise<void>((resolve) => (release = resolve));
        await ui.type(field, " 하나");
        await ui.click(save);
        await screen.findByText(c.saved);
        await ui.click(screen.getByRole("button", { name: c.remove }));
        await ui.click(
          within(await screen.findByRole("dialog")).getByRole("button", { name: c.confirmRemove }),
        );
        await waitFor(() => expect(removed).toEqual([2]));
        release();
      },
    );

    it.each(cases)(
      "$name: 서버가 앞뒤 공백을 떼어 그대로인 값을 저장해도 저장한 내용으로 채운다",
      async (c) => {
        const { ui, field, save } = await open(c);
        await ui.type(field, "  ");
        await ui.click(save);
        expect(await screen.findByText(c.saved)).toBeInTheDocument();
        expect(field).toHaveValue("처음");
        expect(save).toBeDisabled();
      },
    );
  });
}
