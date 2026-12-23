import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { rowAction } from "../../test-rowActions";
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

const UPS_ID = "0195f0b2-0000-7000-8000-0000000000c1";
const KVM_ID = "0195f0b2-0000-7000-8000-0000000000c2";
const INITIAL = [
  { id: UPS_ID, code: "UPS", name: "UPS", sortOrder: 1, isActive: true },
  { id: KVM_ID, code: "KVM", name: "KVM", sortOrder: 4, isActive: false },
];

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data: null }, { status });

let me: Record<string, unknown> = ADMIN_ME;
let listCalls = 0;
let lastBody: unknown;
let lastId: string | undefined;
let listUrls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", ({ request }) => {
    listCalls += 1;
    listUrls.push(new URL(request.url));
    return ok({ items: INITIAL, page: 1, size: 50, totalCount: INITIAL.length });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ADMIN_ME;
  listCalls = 0;
  listUrls = [];
  lastBody = undefined;
  lastId = undefined;
});
afterAll(() => server.close());

function open() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider
        router={createMemoryRouter(routes, { initialEntries: ["/admin/categories"] })}
      />
    </QueryClientProvider>,
  );
}

function capturePatch() {
  server.use(
    http.patch("*/api/v1/product/category/:id", async ({ request, params }) => {
      lastId = String(params.id);
      lastBody = await request.json();
      return ok(INITIAL[0]);
    }),
  );
}

describe("S-92 품목군 관리", () => {
  it("MASTER_MANAGE가 없으면 화면과 메뉴를 보여 주지 않는다", async () => {
    me = { ...ADMIN_ME, permissions: ["PRODUCT_MANAGE"] };
    open();
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "품목군" })).not.toBeInTheDocument();
    expect(listCalls).toBe(0);
  });

  it("코드·이름 검색과 상태 필터를 주소와 요청에 담고 페이지로 본다", async () => {
    open();
    await screen.findByRole("table", { name: "품목군 목록" });
    expect(listUrls.at(-1)?.searchParams.get("page")).toBe("1");
    const ui = userEvent.setup();
    await ui.type(screen.getByLabelText("코드·이름"), "kv");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(listUrls.at(-1)?.searchParams.get("keyword")).toBe("kv"));
    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "사용 중지" }));
    await waitFor(() => expect(listUrls.at(-1)?.searchParams.get("isActive")).toBe("false"));
    await ui.click(screen.getByRole("button", { name: "이름" }));
    await waitFor(() => expect(listUrls.at(-1)?.searchParams.get("sort")).toBe("name,asc"));
  });

  it("사용 중인 것과 중지된 것을 모두 보여 준다", async () => {
    const ui = userEvent.setup();
    open();
    const table = await screen.findByRole("table", { name: "품목군 목록" });
    expect(await within(table).findByRole("button", { name: "UPS 더 보기" })).toBeInTheDocument();
    expect(within(table).getAllByText("사용 중지").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "품목군" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1, name: "품목군" })).toBeInTheDocument();
    expect(document.title).toBe("품목군 - INVENFOLD");
    // 줄에는 고치기만 두고 사용 중지·삭제는 "더 보기"에 있다(MS8).
    await rowAction(ui, "KVM", "다시 사용");
    expect(screen.getByRole("dialog", { name: "KVM(KVM) 다시 사용" })).toBeInTheDocument();
  });

  it("등록한다. 순서를 비우면 보내지 않는다", async () => {
    server.use(
      http.post("*/api/v1/product/category", async ({ request }) => {
        lastBody = await request.json();
        return ok({ id: "new", code: "PDU", name: "rPDU", sortOrder: 5, isActive: true }, 201);
      }),
    );
    open();
    await screen.findByRole("button", { name: "UPS 고치기" });
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "품목군 등록" }));
    const form = screen.getByRole("form", { name: "품목군 등록" });
    await ui.type(within(form).getByLabelText("코드 *"), " PDU ");
    await ui.type(within(form).getByLabelText("이름 *"), "rPDU");
    await ui.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() => expect(lastBody).toEqual({ code: "PDU", name: "rPDU" }));
    expect(await screen.findByText("PDU 품목군을 등록했습니다")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(listCalls).toBe(2);
  });

  it("고친다. 코드·이름·순서를 보낸다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "UPS 고치기" }));
    const form = screen.getByRole("form", { name: "UPS 고치기" });
    expect(within(form).getByLabelText("표시 순서")).toHaveValue("1");
    await ui.clear(within(form).getByLabelText("이름 *"));
    await ui.type(within(form).getByLabelText("이름 *"), "UPS 장비");
    await ui.clear(within(form).getByLabelText("표시 순서"));
    await ui.type(within(form).getByLabelText("표시 순서"), "3");
    await ui.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(lastBody).toEqual({ code: "UPS", name: "UPS 장비", sortOrder: 3 }));
    expect(lastId).toBe(UPS_ID);
  });

  it("응답을 못 받으면 실패라고 하지 않고, 닫을 때 목록을 다시 읽는다. 연 동안에는 읽지 않는다", async () => {
    server.use(
      http.post("*/api/v1/product/category", () => HttpResponse.error()),
      http.patch("*/api/v1/product/category/:id", () => HttpResponse.error()),
    );
    open();
    const ui = userEvent.setup();
    const lost = /처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요/;

    await screen.findByRole("button", { name: "UPS 더 보기" });
    await ui.click(screen.getByRole("button", { name: "품목군 등록" }));
    const form = screen.getByRole("form", { name: "품목군 등록" });
    await ui.type(within(form).getByLabelText("코드 *"), "BAT");
    await ui.type(within(form).getByLabelText("이름 *"), "배터리");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(await within(form).findByText(lost)).toBeInTheDocument();
    expect(listCalls).toBe(1);
    await ui.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(listCalls).toBe(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await rowAction(ui, "UPS", "사용 중지");
    const dialog = screen.getByRole("dialog", { name: "UPS(UPS) 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    expect(await within(dialog).findByText(lost)).toBeInTheDocument();
    expect(listCalls).toBe(2);
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(listCalls).toBe(3));
  });

  it("순서에 숫자가 아니면 보내지 않는다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "UPS 고치기" }));
    const form = screen.getByRole("form", { name: "UPS 고치기" });
    await ui.clear(within(form).getByLabelText("표시 순서"));
    await ui.type(within(form).getByLabelText("표시 순서"), "-1");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    expect(await within(form).findByText("0 이상의 정수를 넣어 주세요")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
  });

  it("순서가 서버가 받는 수보다 크면 보내지 않고, 그 칸에 까닭을 보이고 초점을 옮긴다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "UPS 고치기" }));
    const order = screen.getByLabelText("표시 순서");
    await ui.clear(order);
    await ui.type(order, "10000");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(order).toHaveFocus());
    expect(order).toHaveAccessibleDescription("9999까지 넣을 수 있습니다");
    expect(lastBody).toBeUndefined();

    await ui.clear(order);
    await ui.type(order, "9999");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toMatchObject({ sortOrder: 9999 }));
  });

  it("사용 중지는 한 번 더 묻고 사용 여부만 보낸다", async () => {
    capturePatch();
    open();
    const ui = userEvent.setup();
    await rowAction(ui, "UPS", "사용 중지");
    const dialog = screen.getByRole("dialog", { name: "UPS(UPS) 사용 중지" });
    expect(
      within(dialog).getByText(/새 제품에는 이 품목군을 고를 수 없습니다/),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));

    await waitFor(() => expect(lastBody).toEqual({ isActive: false }));
    expect(lastId).toBe(UPS_ID);
    expect(listCalls).toBe(2);
  });

  it("제품이 있어 지울 수 없으면 서버 오류 문구를 보여 준다", async () => {
    server.use(http.delete("*/api/v1/product/category/:id", () => fail(400, "CATEGORY_IN_USE")));
    open();
    const ui = userEvent.setup();
    await rowAction(ui, "KVM", "삭제");
    const dialog = screen.getByRole("dialog", { name: "KVM(KVM) 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(
      await within(dialog).findByText("이 품목군의 제품이 있어 삭제할 수 없습니다"),
    ).toBeInTheDocument();
  });

  it("지우고 목록을 다시 불러온다", async () => {
    server.use(
      http.delete("*/api/v1/product/category/:id", ({ params }) => {
        lastId = String(params.id);
        return ok(null);
      }),
    );
    open();
    const ui = userEvent.setup();
    await rowAction(ui, "KVM", "삭제");
    await ui.click(
      within(screen.getByRole("dialog", { name: "KVM(KVM) 삭제" })).getByRole("button", {
        name: "삭제",
      }),
    );
    await waitFor(() => expect(lastId).toBe(KVM_ID));
    await waitFor(() => expect(listCalls).toBe(2));
  });
});
