import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김메뉴",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
let me: Record<string, unknown> = ME;
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () =>
    HttpResponse.json({ status: 200, code: "OK", message: "", data: me }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  localStorage.clear();
  vi.unstubAllGlobals();
});
afterAll(() => server.close());

function open(path = "/") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function menu() {
  return screen.findByRole("navigation", { name: "주 메뉴" });
}

/** 서버에서 읽을 것이 없는 목록 화면들. 메뉴만 본다. */
const emptyPage = () =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { items: [], page: 1, size: 50, totalCount: 0 },
  });
const emptyLists = () =>
  server.use(
    ...[
      "inventory/stock",
      "equipment",
      "product",
      "product/category",
      "project/trade-document",
      "cost/change",
    ].map((path) => http.get(`*/api/v1/${path}`, emptyPage)),
  );

const head = (nav: HTMLElement, name: string) => within(nav).getByRole("button", { name });
const isOpen = (nav: HTMLElement, name: string) =>
  head(nav, name).getAttribute("aria-expanded") === "true";
/** "메뉴"에 보이는 그룹 머리와 링크를 순서대로. 그룹 머리는 [ ]로 감싼다. */
const menuLines = (nav: HTMLElement) =>
  [...within(nav).getByRole("list", { name: "메뉴" }).querySelectorAll("a, button")].map((e) =>
    e.tagName === "BUTTON" ? `[${e.textContent}]` : e.textContent,
  );
const currents = (nav: HTMLElement) =>
  [...nav.querySelectorAll('[aria-current="page"]')].map((e) => e.textContent);

function linkNames(list: HTMLElement) {
  return within(list)
    .getAllByRole("link")
    .map((a) => a.textContent);
}

describe("왼쪽 메뉴", () => {
  it("권한이 없으면 모두 볼 수 있는 화면만 있고, 바로가기와 빈 그룹(관리·설정)은 없다", async () => {
    open();
    const nav = await menu();
    expect(linkNames(nav)[0]).toBe("내 요청");
    expect(within(nav).queryByRole("list", { name: "바로가기" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "모든 처리…" })).not.toBeInTheDocument();
    await userEvent.click(head(nav, "기준 정보"));
    expect(menuLines(nav)).toEqual([
      "홈",
      "[프로젝트]",
      "프로젝트",
      "거래 문서",
      "배정 현황",
      "납품 현황",
      "[재고]",
      "재고",
      "장비",
      "보증",
      "대차",
      "처리 이력",
      "재고 실사",
      "[기준 정보]",
      "제품",
      "구성 묶음",
      "거래처",
      "창고·위치",
    ]);
  });

  it.each([
    ["CLOSING", "관리", ["월 마감"]],
    ["STOCK_ADJUST", "관리", ["월 마감"]],
    ["AUDIT_VIEW", "관리", ["정합성 점검", "변경 이력"]],
    ["COST_VIEW", "관리", ["월 마감", "금액 변경 이력"]],
    [
      "COST_VIEW",
      "재고",
      ["재고", "장비", "보증", "대차", "처리 이력", "재고 실사", "재고 평가액"],
    ],
    ["STOCK_ADJUST", "설정", ["처음 시작"]],
    ["USER_MANAGE", "설정", ["사용자", "역할"]],
    ["MASTER_MANAGE", "설정", ["통화"]],
    ["MASTER_MANAGE", "기준 정보", ["제품", "품목군", "구성 묶음", "거래처", "창고·위치"]],
  ])("%s가 있으면 %s 그룹에 %j", async (permission, group, names) => {
    me = withPermissions(permission);
    open();
    const nav = await menu();
    if (!isOpen(nav, group)) await userEvent.click(head(nav, group));
    expect(linkNames(within(nav).getByRole("list", { name: group }))).toEqual(names);
  });

  it("권한으로 바로가기 기본값이 정해진다", async () => {
    me = withPermissions("STOCK_OPERATE", "DOCUMENT_MANAGE");
    open();
    const nav = await menu();
    expect(linkNames(within(nav).getByRole("list", { name: "바로가기" }))).toEqual([
      "거래 문서 만들기",
      "입고",
      "검수 판정",
      "출고",
    ]);
    // 승인·확인은 바로가기가 아니라 그 위에 늘 있다.
    expect(linkNames(nav)[0]).toBe("내 요청");
  });

  it("변경 이력은 볼 수 있는 탭으로 가고, 탭이 하나뿐이면 그 화면의 제목으로 보인다", async () => {
    emptyLists();
    me = withPermissions("COST_VIEW");
    const ui = userEvent.setup();
    const router = open();
    const nav = await menu();
    await ui.click(head(nav, "관리"));
    await ui.click(within(nav).getByRole("link", { name: "금액 변경 이력" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/cost-changes"));
    await waitFor(() => expect(currents(nav)).toEqual(["금액 변경 이력"]));
    // 볼 수 있는 탭이 하나뿐이라 탭 줄은 없다.
    expect(
      await screen.findByRole("heading", { level: 1, name: "금액 변경 이력" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    cleanup();

    me = withPermissions("COST_VIEW", "AUDIT_VIEW");
    open();
    const nav2 = await menu();
    await ui.click(head(nav2, "관리"));
    expect(within(nav2).getByRole("link", { name: "변경 이력" })).toHaveAttribute(
      "href",
      "/admin/changes",
    );
  });

  it("바로가기를 편집하면 이 사용자 몫으로 브라우저에 저장된다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    await ui.click(within(nav).getByRole("button", { name: "바로가기 편집" }));
    const dialog = await screen.findByRole("dialog", { name: "바로가기 편집" });
    await ui.click(within(dialog).getByRole("checkbox", { name: "검수 판정" }));
    await ui.click(within(dialog).getByRole("checkbox", { name: "위치 옮기기" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const expected = ["입고", "출고", "위치 옮기기"];
    expect(linkNames(within(nav).getByRole("list", { name: "바로가기" }))).toEqual(expected);
    expect(JSON.parse(localStorage.getItem(`menu.shortcuts.${ME.id}`)!)).toEqual([
      "receipt",
      "issue",
      "transfer",
    ]);

    // 다시 열어도 그대로다.
    cleanup();
    open();
    expect(linkNames(within(await menu()).getByRole("list", { name: "바로가기" }))).toEqual(
      expected,
    );
  });

  it("예전에 저장한 없어진 바로가기는 건너뛰고, 다시 저장하면 빠진다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const key = `menu.shortcuts.${ME.id}`;
    localStorage.setItem(key, JSON.stringify(["gone", "issue", 3]));
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    expect(linkNames(within(nav).getByRole("list", { name: "바로가기" }))).toEqual(["출고"]);

    await ui.click(within(nav).getByRole("button", { name: "바로가기 편집" }));
    const dialog = await screen.findByRole("dialog", { name: "바로가기 편집" });
    expect(within(dialog).getAllByRole("checkbox", { checked: true })).toHaveLength(1);
    await ui.click(within(dialog).getByRole("checkbox", { name: "입고" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(["issue", "receipt"]);
  });

  it("바로가기 체크를 바꾼 뒤에는 바깥을 누르거나 Esc를 눌러도 닫히지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    const openDialog = async () => {
      await ui.click(within(nav).getByRole("button", { name: "바로가기 편집" }));
      return screen.findByRole("dialog", { name: "바로가기 편집" });
    };
    // 바꾼 것이 없으면 Esc로 닫힌다.
    await openDialog();
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const dialog = await openDialog();
    await ui.click(within(dialog).getByRole("checkbox", { name: "검수 판정" }));
    await ui.keyboard("{Escape}");
    await ui.click(document.querySelector(".MuiDialog-container")!);
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole("dialog", { name: "바로가기 편집" })).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: "검수 판정" })).not.toBeChecked();
  });

  it("APPROVE면 승인·확인 옆 건수를 처리할 요청으로 읽고, 없으면 숫자를 그리지 않는다", async () => {
    me = withPermissions("APPROVE");
    let pending = 3;
    let count = 0;
    server.use(
      http.get("*/api/v1/admin/review", ({ request }) => {
        const url = new URL(request.url);
        count += 1;
        expect(url.searchParams.getAll("status")).toEqual(["PENDING"]);
        return HttpResponse.json({
          status: 200,
          code: "OK",
          message: "",
          data: { items: [], page: 1, size: 1, totalCount: pending },
        });
      }),
    );
    open();
    const nav = await menu();
    const link = await within(nav).findByRole("link", {
      name: "승인·확인 대기함, 처리할 요청 3건",
    });
    expect(link).toHaveTextContent("3");

    pending = 0;
    cleanup();
    open();
    await waitFor(() => expect(count).toBeGreaterThan(1));
    expect(
      await within(await menu()).findByRole("link", { name: "승인·확인 대기함" }),
    ).toHaveTextContent(/^승인·확인 대기함$/);
  });

  it("APPROVE가 없으면 건수는 내가 낸 요청 중 기다리는 것으로 읽는다", async () => {
    server.use(
      http.get("*/api/v1/admin/review", () =>
        HttpResponse.json({
          status: 200,
          code: "OK",
          message: "",
          data: { items: [], page: 1, size: 5, totalCount: 2 },
        }),
      ),
    );
    open();
    const nav = await menu();
    const link = await within(nav).findByRole("link", { name: "내 요청, 대기 2건" });
    expect(link).toHaveTextContent("2");
  });

  it("본문으로 건너뛰기는 초점만 본문으로 옮기고 주소는 그대로 둔다", async () => {
    const ui = userEvent.setup();
    const router = open();
    await menu();
    await ui.click(screen.getByRole("link", { name: "본문으로 건너뛰기" }));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(window.location.hash).toBe("");
    expect(router.state.location.hash).toBe("");
  });

  it("그룹을 접고 편 것을 사용자마다 기억하고, 접은 그룹의 링크는 화면에 없다", async () => {
    const ui = userEvent.setup();
    open();
    const nav = await menu();
    expect(["프로젝트", "재고", "기준 정보"].map((g) => isOpen(nav, g))).toEqual([
      true,
      true,
      false,
    ]);
    expect(within(nav).queryByRole("link", { name: "제품" })).not.toBeInTheDocument();
    await ui.click(head(nav, "재고"));
    await ui.click(head(nav, "기준 정보"));
    expect(isOpen(nav, "재고")).toBe(false);
    await waitFor(() =>
      expect(within(nav).queryByRole("link", { name: "장비" })).not.toBeInTheDocument(),
    );
    expect(within(nav).getByRole("link", { name: "제품" })).toBeInTheDocument();

    cleanup();
    open();
    const again = await menu();
    expect(["프로젝트", "재고", "기준 정보"].map((g) => isOpen(again, g))).toEqual([
      true,
      false,
      true,
    ]);
    expect(within(again).queryByRole("link", { name: "장비" })).not.toBeInTheDocument();

    // 다른 사람이 로그인하면 기본값이다.
    cleanup();
    me = { ...ME, id: "0195f0b2-0000-7000-8000-000000000002" };
    open();
    const other = await menu();
    expect(["프로젝트", "재고", "기준 정보"].map((g) => isOpen(other, g))).toEqual([
      true,
      true,
      false,
    ]);
  });

  it.each(["{", "null", "[]", '{"open":null}', '{"open":{"stock":"x"}}'])(
    "저장한 그룹 상태를 읽지 못하면(%s) 기본값을 쓴다",
    async (raw) => {
      localStorage.setItem(`menu.groups.${ME.id}`, raw);
      open();
      const nav = await menu();
      expect(["프로젝트", "재고", "기준 정보"].map((g) => isOpen(nav, g))).toEqual([
        true,
        true,
        false,
      ]);
    },
  );

  it("접은 그룹의 화면으로 옮기면 저절로 펼치고, 다시 접으면 그룹 머리를 강조한다", async () => {
    emptyLists();
    const ui = userEvent.setup();
    const router = open();
    const nav = await menu();
    await ui.click(head(nav, "재고"));
    await waitFor(() =>
      expect(within(nav).queryByRole("link", { name: "장비" })).not.toBeInTheDocument(),
    );

    await act(() => router.navigate("/equipment"));
    expect(isOpen(nav, "재고")).toBe(true);
    expect(currents(nav)).toEqual(["장비"]);
    expect(head(nav, "재고")).not.toHaveAttribute("aria-current");

    // 같은 화면에서는 접은 대로 있다.
    await ui.click(head(nav, "재고"));
    await waitFor(() => expect(currents(nav)).toEqual([]));
    expect(head(nav, "재고")).toHaveAttribute("aria-current", "true");
    await act(() => router.navigate("/equipment?serialNo=1"));
    expect(isOpen(nav, "재고")).toBe(false);

    // 메뉴를 다시 그려도(좁은 화면에서 닫았다 열기, 새로 고침) 이 화면에서 접은 것은 그대로다.
    cleanup();
    open("/equipment");
    const again = await menu();
    expect(isOpen(again, "재고")).toBe(false);
    cleanup();
    open("/stock");
    const moved = await menu();
    expect(isOpen(moved, "재고")).toBe(true);
    expect(currents(moved)).toEqual(["재고"]);
  });

  it("처음부터 접혀 있는 그룹의 화면을 주소로 열어도 그 줄이 보인다", async () => {
    emptyLists();
    open("/products");
    const nav = await menu();
    expect(isOpen(nav, "기준 정보")).toBe(true);
    expect(currents(nav)).toEqual(["제품"]);
  });

  it.each([
    ["/", "홈"],
    ["/stock", "재고"],
    // 바로가기에 있는 화면은 바로가기를, 없으면 그 주소가 든 목록을 강조한다.
    ["/stock/receipt", "입고"],
    ["/stock/unplanned-receipt", "입고"],
    ["/equipment", "장비"],
  ])("%s에서는 %s 한 줄만 강조한다", async (path, label) => {
    emptyLists();
    me = withPermissions("STOCK_OPERATE");
    open(path);
    const nav = await menu();
    expect(currents(nav)).toEqual([label]);
  });

  it.each([
    // 바로가기 "고객 반품"만 켠 사람이 탭으로 교체해 주기·공급사 반품에 가도 그 바로가기를 강조한다.
    [["return"], "/stock/exchange", "고객 반품"],
    [["return"], "/stock/supplier-return", "고객 반품"],
    // 그 화면의 바로가기도 켜 두었으면 그쪽이 이긴다.
    [["return", "exchange"], "/stock/exchange", "교체해 주기"],
    [["exchange", "supplierReturn"], "/stock/customer-return", "교체해 주기"],
    // 셋 다 꺼 두었으면 그 주소가 든 목록.
    [["issue"], "/stock/exchange", "재고"],
  ])("바로가기 %j를 켜고 %s에 가면 %s를 강조한다", async (keys, path, label) => {
    emptyLists();
    me = withPermissions("STOCK_OPERATE");
    localStorage.setItem(`menu.shortcuts.${ME.id}`, JSON.stringify(keys));
    open(path);
    const nav = await menu();
    expect(currents(nav)).toEqual([label]);
  });

  it("모든 처리는 할 수 있는 일을 묶어 보이고, 고르면 닫고 그 화면으로 간다", async () => {
    emptyLists();
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    const router = open();
    const nav = await menu();
    await ui.click(within(nav).getByRole("button", { name: "모든 처리…" }));
    const dialog = await screen.findByRole("dialog", { name: "모든 처리" });
    expect(
      within(dialog)
        .getAllByRole("list")
        .map((list) => [list.getAttribute("aria-labelledby"), linkNames(list)])
        .map(([id, names]) => [document.getElementById(id as string)?.textContent, names]),
    ).toEqual([
      ["문서", ["대차 만들기"]],
      ["들어오고 나가기", ["입고", "검수 판정", "출고"]],
      ["창고 안", ["배정하기", "위치 옮기기"]],
      ["반품·교체·수리·폐기", ["고객 반품", "교체해 주기", "공급사 반품", "수리", "폐기 요청"]],
    ]);

    // 보기만 하는 대화상자라 Esc로 닫히고, 키보드로 고를 수 있다.
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const button = within(nav).getByRole("button", { name: "모든 처리…" });
    expect(button).toHaveFocus();
    await ui.keyboard("{Enter}");
    await screen.findByRole("dialog", { name: "모든 처리" });
    await ui.tab();
    expect(screen.getByRole("link", { name: "대차 만들기" })).toHaveFocus();
    await ui.tab();
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/receipt"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("DOCUMENT_MANAGE만 있으면 모든 처리에 거래 문서 만들기만 있다", async () => {
    me = withPermissions("DOCUMENT_MANAGE");
    open();
    const nav = await menu();
    await userEvent.click(within(nav).getByRole("button", { name: "모든 처리…" }));
    expect(linkNames(await screen.findByRole("dialog", { name: "모든 처리" }))).toEqual([
      "거래 문서 만들기",
    ]);
  });

  it("좁은 화면에서는 모든 처리에서 골라도 메뉴 서랍이 닫힌다", async () => {
    emptyLists();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    const router = open();
    await ui.click(await screen.findByRole("button", { name: "메뉴 열기" }));
    await ui.click(await screen.findByRole("button", { name: "모든 처리…" }));
    const dialog = await screen.findByRole("dialog", { name: "모든 처리" });
    await ui.click(within(dialog).getByRole("link", { name: "입고" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/receipt"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "메뉴 열기" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByRole("button", { name: "모든 처리…" })).not.toBeInTheDocument();

    // 열린 메뉴 위에 그대로 보이는 ☰를 다시 누르면 닫힌다.
    await ui.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await screen.findByRole("button", { name: "모든 처리…" });
    fireEvent.click(screen.getByRole("button", { name: "메뉴 닫기", hidden: true }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "모든 처리…" })).not.toBeInTheDocument(),
    );
  });
});
