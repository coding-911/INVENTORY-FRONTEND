import { focusManager, onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

// S-44 검수 판정 대화상자. 판정 자체는 receipt.test.tsx에서 본다.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: ["STOCK_OPERATE"],
  mustChangePassword: false,
};
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: true,
  isActive: true,
};
const CABLE = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "09990001",
  productName: "전원 케이블",
  serialManaged: false,
  isActive: true,
};
const WAREHOUSE = { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" };
const E1 = { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-001", status: "INSPECTION" };

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 50, totalCount });
const stock = (product: typeof UPS, stockCondition: string, quantity: number) => ({
  product: { id: product.id, itemCode: product.itemCode, productName: product.productName },
  location: {
    id: "0195f0b2-0000-7000-8000-0000000000c1",
    locationCode: "A-01",
    locationName: "1층 선반",
  },
  warehouse: WAREHOUSE,
  stockCondition,
  ownerType: "OWN",
  quantity,
});

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, CABLE].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/warehouse", () => page([WAREHOUSE])),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const condition = new URL(request.url).searchParams.get("stockCondition")!;
    return page([stock(CABLE, condition, 5), stock(UPS, condition, 1)]);
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) =>
    ok({
      id: params.id,
      transactionNo: "ST-9",
      transactionType: "INSPECTION_RESULT",
      businessDate: "2026-12-01",
      status: "POSTED",
      lines: [],
    }),
  ),
  periodClosingHandler,
  http.post("*/api/v1/inventory/inspection-result", () =>
    ok({ id: "0195f0b2-0000-7000-8000-0000000000aa" }, 201),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});
afterAll(() => server.close());

function open(client = createQueryClient(), path = "/stock/inspection") {
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

async function judge(ui: ReturnType<typeof userEvent.setup>, name: string) {
  await ui.click(await screen.findByRole("button", { name: `${name} 판정` }));
  return screen.findByRole("dialog");
}
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("S-44 검수 판정 목록", () => {
  it("검색을 누르지 않고 보기를 바꿔도 친 검색어를 함께 걸고, 조건을 지우면 보기는 두고 칸을 비운다", async () => {
    const urls: URL[] = [];
    server.use(
      http.get("*/api/v1/inventory/stock", ({ request }) => {
        urls.push(new URL(request.url));
        return page([]);
      }),
    );
    const asked = (name: string) => urls.at(-1)?.searchParams.get(name);
    const ui = open();
    const keyword = await screen.findByLabelText("Item Code·제품명");
    await ui.type(keyword, "UPS");
    await ui.click(screen.getByRole("button", { name: "정상 → 불량" }));
    await waitFor(() => expect(asked("stockCondition")).toBe("AVAILABLE"));
    expect(asked("keyword")).toBe("UPS");
    expect(keyword).toHaveValue("UPS");

    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(keyword).toHaveValue("");
    await waitFor(() => expect(asked("keyword")).toBeNull());
    expect(asked("stockCondition")).toBe("AVAILABLE");
  });

  it("주소의 제품·위치로 그 재고만 보이고, 조건을 지우면 모두 본다", async () => {
    const urls: URL[] = [];
    const location = stock(CABLE, "INSPECTION", 5).location;
    server.use(
      http.get("*/api/v1/inventory/stock", ({ request }) => {
        urls.push(new URL(request.url));
        return page([stock(CABLE, "INSPECTION", 5)]);
      }),
    );
    const ui = open(undefined, `/stock/inspection?productId=${CABLE.id}&locationId=${location.id}`);
    expect(
      await screen.findByText(
        "09990001 전원 케이블 · A-01 1층 선반의 재고만 봅니다. 모두 보려면 조건을 지웁니다.",
      ),
    ).toBeInTheDocument();
    expect(urls[0]!.searchParams.get("productId")).toBe(CABLE.id);
    expect(urls[0]!.searchParams.get("locationId")).toBe(location.id);

    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("productId")).toBeNull());
    expect(urls.at(-1)!.searchParams.get("locationId")).toBeNull();
    expect(screen.queryByText(/재고만 봅니다/)).not.toBeInTheDocument();
  });
});

describe("S-44 고른 줄 판정", () => {
  const A02 = {
    id: "0195f0b2-0000-7000-8000-0000000000c2",
    locationCode: "A-02",
    locationName: "2층 선반",
  };

  it("수량 제품 줄을 여러 개 골라 한 대화상자에서 판정하고 한 번에 보낸다. 시리얼 제품은 고를 수 없다", async () => {
    const posts: unknown[] = [];
    server.use(
      http.get("*/api/v1/inventory/stock", () =>
        page([
          stock(CABLE, "INSPECTION", 5),
          { ...stock(CABLE, "INSPECTION", 3), location: A02 },
          stock(UPS, "INSPECTION", 1),
        ]),
      ),
      http.post("*/api/v1/inventory/inspection-result", async ({ request }) => {
        posts.push(await request.json());
        return ok({ id: "0195f0b2-0000-7000-8000-0000000000aa" }, 201);
      }),
    );
    const ui = open();
    const batch = await screen.findByRole("button", { name: "고른 줄 판정" });
    expect(batch).toBeDisabled();
    await screen.findByRole("checkbox", { name: "09990001 A-01 고르기" });
    expect(
      screen.queryByRole("checkbox", { name: "01230850 A-01 고르기" }),
    ).not.toBeInTheDocument();
    await ui.click(screen.getByRole("checkbox", { name: "수량 제품 줄 모두 고르기" }));
    expect(screen.getByText("2줄 고름")).toBeInTheDocument();
    await ui.click(batch);

    const dialog = await screen.findByRole("dialog", { name: "고른 줄 판정 (2줄)" });
    const first = within(dialog).getByRole("rowgroup", { name: "09990001 A-01" });
    const second = within(dialog).getByRole("rowgroup", { name: "09990001 A-02" });
    // 판정 수량은 줄 수량 전체로 연다.
    expect(within(first).getByRole("textbox", { name: "판정 수량" })).toHaveValue("5");
    const quantity = within(second).getByRole("textbox", { name: "판정 수량" });
    expect(quantity).toHaveValue("3");
    await ui.clear(quantity);
    await ui.type(quantity, "4");
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    expect(await within(second).findByText("재고(3)보다 많습니다")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(within(dialog).getByRole("combobox", { name: "판정" }));
    await ui.click(await screen.findByRole("option", { name: "불량" }));
    await ui.type(within(dialog).getByLabelText("사유 (선택)"), "상자 파손");
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));

    expect(await screen.findByText("2줄 7개를 불량으로 판정했습니다")).toBeInTheDocument();
    const line = { productId: CABLE.id, ownerType: "OWN", fromCondition: "INSPECTION" };
    expect(posts[0]).toMatchObject({
      lines: [
        {
          ...line,
          locationId: "0195f0b2-0000-7000-8000-0000000000c1",
          toCondition: "DEFECTIVE",
          quantity: 5,
          reason: "상자 파손",
        },
        { ...line, locationId: A02.id, toCondition: "DEFECTIVE", quantity: 2, reason: "상자 파손" },
      ],
    });
    await closed();
    // 판정한 뒤에는 고른 줄을 비운다.
    expect(screen.getByRole("button", { name: "고른 줄 판정" })).toBeDisabled();
  });

  it("고른 줄 판정과 한 줄 판정을 어떤 순서로 열어도 저마다 판정하면 닫히고 취소로 닫힌다", async () => {
    const ui = open();
    const batch = await screen.findByRole("button", { name: "고른 줄 판정" });
    const pickAll = await screen.findByRole("checkbox", { name: "수량 제품 줄 모두 고르기" });

    // 고른 줄 판정 → 한 줄 판정
    await ui.click(pickAll);
    await ui.click(batch);
    let dialog = await screen.findByRole("dialog", { name: "고른 줄 판정 (1줄)" });
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    expect(await screen.findByText("1줄 5개를 정상으로 판정했습니다")).toBeInTheDocument();
    await closed();

    dialog = await judge(ui, "09990001 A-01");
    await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    expect(await screen.findByText("09990001 5개를 정상으로 판정했습니다")).toBeInTheDocument();
    await closed();

    dialog = await judge(ui, "09990001 A-01");
    await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();

    // 한 줄 판정 다음의 고른 줄 판정도 취소로 닫힌다.
    await ui.click(pickAll);
    await ui.click(batch);
    dialog = await screen.findByRole("dialog", { name: "고른 줄 판정 (1줄)" });
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();
  });
});

describe("S-44 검수 판정 대화상자", () => {
  it("정상 → 불량은 고장 난 몇 개만 바꾸므로 수량 1로 연다", async () => {
    const ui = open(createQueryClient(), "/stock/inspection?from=AVAILABLE");
    const dialog = await judge(ui, "09990001 A-01");
    expect(await within(dialog).findByRole("textbox", { name: "수량" })).toHaveValue("1");
  });

  it("취소하거나 판정한 뒤 같은 줄을 다시 열면 빈 폼이다", async () => {
    const ui = open();
    async function fill(dialog: HTMLElement) {
      await ui.click(within(dialog).getByRole("combobox", { name: "판정" }));
      await ui.click(await screen.findByRole("option", { name: "불량" }));
      const quantity = within(dialog).getByRole("textbox", { name: "수량" });
      await ui.clear(quantity);
      await ui.type(quantity, "2");
      await ui.type(within(dialog).getByLabelText("사유 (선택)"), "상자 파손");
    }
    async function expectEmpty(dialog: HTMLElement) {
      // 판정 수량은 그 줄 수량 전체(5)로 연다.
      expect(await within(dialog).findByRole("textbox", { name: "수량" })).toHaveValue("5");
      expect(within(dialog).getByRole("combobox", { name: "판정" })).toHaveTextContent("정상");
      expect(within(dialog).getByLabelText("사유 (선택)")).toHaveValue("");
    }

    let dialog = await judge(ui, "09990001 A-01");
    await expectEmpty(dialog);
    await fill(dialog);
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();

    dialog = await judge(ui, "09990001 A-01");
    await expectEmpty(dialog);
    await fill(dialog);
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    expect(await screen.findByText("09990001 2개를 불량으로 판정했습니다")).toBeInTheDocument();
    await closed();

    dialog = await judge(ui, "09990001 A-01");
    await expectEmpty(dialog);
    // 아무것도 넣지 않았으니 Esc로 닫힌다.
    await ui.keyboard("{Escape}");
    await closed();

    // 보기를 바꿔 같은 품목을 열면 그 보기에서 할 수 있는 판정으로 열린다.
    await ui.click(screen.getByRole("button", { name: "정상 → 불량" }));
    dialog = await judge(ui, "09990001 A-01");
    await within(dialog).findByRole("textbox", { name: "수량" });
    expect(within(dialog).getByRole("combobox", { name: "판정" })).toHaveTextContent("불량");
  });

  it("판정하면 아래쪽 알림의 버튼으로 그 처리를 연다", async () => {
    const ui = open();
    const dialog = await judge(ui, "09990001 A-01");
    await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    const notice = (
      await screen.findByText("09990001 5개를 정상으로 판정했습니다")
    ).closest<HTMLElement>('[role="status"]')!;
    await closed();
    await ui.click(within(notice).getByRole("button", { name: "처리 보기" }));
    expect(await screen.findByRole("heading", { name: "검수 판정 ST-9" })).toBeInTheDocument();
  });

  it("제품·위치·소유는 줄을 바꿔 다 보이고, 창고는 위치 칸 아래에 둔다(태블릿 폭에서 소유·수량·판정이 한 화면에 든다)", async () => {
    open();
    const table = await screen.findByRole("table", { name: "판정할 재고" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .slice(1)
        .map((c) => c.textContent),
    ).toEqual(["제품", "위치", "소유", "수량", "동작"]);
    const [product] = await within(table).findAllByRole("cell", { name: "09990001 전원 케이블" });
    expect(product).toHaveStyle({ whiteSpace: "normal" });
    expect(product).not.toHaveAttribute("title");
    const [location] = within(table).getAllByRole("cell", { name: /^A-01 1층 선반/ });
    expect(location).toHaveTextContent("본사 창고");
    expect(location).toHaveStyle({ whiteSpace: "normal" });
    expect(within(table).getAllByRole("cell", { name: "자사" })[0]).toHaveStyle({
      whiteSpace: "normal",
    });
  });

  it("모두 고르기 칸은 체크박스를 빗겨 빈 자리를 눌러도 바뀐다", async () => {
    server.use(
      http.get("*/api/v1/inventory/stock", () =>
        page([
          stock(CABLE, "INSPECTION", 5),
          {
            ...stock(CABLE, "INSPECTION", 3),
            location: {
              ...stock(CABLE, "INSPECTION", 3).location,
              id: "a02",
              locationCode: "A-02",
            },
          },
        ]),
      ),
    );
    const ui = open();
    const all = await screen.findByRole("checkbox", { name: "수량 제품 줄 모두 고르기" });
    await ui.click(all.closest("th")!);
    expect(all).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "09990001 A-02 고르기" })).toBeChecked();
    await ui.click(all.closest("th")!);
    expect(all).not.toBeChecked();
  });

  it("시리얼을 서버에서 찾는 동안은 판정할 수 없다", async () => {
    let answer = () => {};
    const asked = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get("*/api/v1/equipment", async ({ request }) => {
        if (!new URL(request.url).searchParams.has("serialNo")) return page([E1], 300);
        await asked;
        return page([{ ...E1, id: "0195f0b2-0000-7000-8000-00000000e009", serialNo: "SN-900" }]);
      }),
    );
    const ui = open();
    const dialog = await judge(ui, "01230850 A-01");
    const picker = await within(dialog).findByRole("combobox", { name: "판정할 장비" });
    await ui.click(picker);
    expect(await screen.findByRole("option", { name: /SN-001/ })).toBeInTheDocument();
    await ui.type(picker, "SN-900{Enter}");
    const submit = within(dialog).getByRole("button", { name: "판정" });
    await waitFor(() => expect(submit).toHaveAttribute("aria-disabled", "true"));
    answer();
    expect(await within(dialog).findByRole("button", { name: "SN-900" })).toBeInTheDocument();
    await waitFor(() => expect(submit).not.toHaveAttribute("aria-disabled"));
  });
});

describe("S-44 결과를 모르는 판정", () => {
  const JUDGE = { name: "09990001 A-01 판정" };
  /** 응답을 붙잡아 두는 문. */
  function gate() {
    let release = () => {};
    const opened = new Promise<void>((resolve) => (release = resolve));
    return { opened, release };
  }
  /** 서버는 케이블 10개 중 보낸 수량을 판정하고, reply 뒤에 연결이 끊긴다. 재고 조회는 list가 답한다. */
  function loseReply(reply: Promise<void> = Promise.resolve()) {
    const state = {
      quantity: 10,
      sent: [] as { key: string | null; body: unknown }[],
      list: async () => {},
    };
    server.use(
      http.get("*/api/v1/inventory/stock", async () => {
        const { quantity } = state;
        await state.list();
        return page([stock(CABLE, "INSPECTION", quantity)]);
      }),
      http.post("*/api/v1/inventory/inspection-result", async ({ request }) => {
        const body = (await request.json()) as { lines: { quantity: number }[] };
        const key = request.headers.get("Idempotency-Key");
        // 같은 키는 두 번 처리하지 않는다.
        if (!state.sent.some((s) => s.key === key)) state.quantity -= body.lines[0]!.quantity;
        state.sent.push({ key, body });
        await reply;
        return HttpResponse.error();
      }),
    );
    return state;
  }
  async function send(ui: ReturnType<typeof userEvent.setup>, count = "3") {
    const dialog = await judge(ui, "09990001 A-01");
    const quantity = await within(dialog).findByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, count);
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    return dialog;
  }

  it("처리 날짜를 비우면 보내지 않고 그 칸에 알린다", async () => {
    const state = loseReply();
    const ui = open();
    const dialog = await judge(ui, "09990001 A-01");
    const date = await within(dialog).findByLabelText(/^처리 날짜/);
    await ui.clear(date);
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    await waitFor(() => expect(date).toHaveFocus());
    expect(date).toHaveAccessibleDescription("처리 날짜를 넣어 주세요");
    expect(state.sent).toHaveLength(0);
  });

  it("닫으면 재고를 다시 읽고, 다 읽기 전에는 같은 줄을 다시 판정할 수 없다", async () => {
    const state = loseReply();
    const ui = open();
    const dialog = await send(ui);
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    // 연 동안에는 다시 읽지 않는다.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole("cell", { name: "10", hidden: true })).toBeInTheDocument();

    const reading = gate();
    state.list = () => reading.opened;
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();
    expect(screen.getByRole("button", JUDGE)).toBeDisabled();
    reading.release();
    expect(await screen.findByRole("cell", { name: "7" })).toBeInTheDocument();
    expect(screen.getByRole("button", JUDGE)).toBeEnabled();
    expect(within(await judge(ui, "09990001 A-01")).getByText("검수 대기 7개")).toBeInTheDocument();
    expect(state.sent).toHaveLength(1);
  });

  it("보내는 중에는 닫을 수 없고, 결과가 오면 닫을 수 있다", async () => {
    const reply = gate();
    const state = loseReply(reply.opened);
    const ui = open();
    const dialog = await send(ui);
    await waitFor(() => expect(state.sent).toHaveLength(1));
    const cancel = within(dialog).getByRole("button", { name: "취소" });
    expect(cancel).toBeDisabled();
    reply.release();
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(cancel).toBeEnabled();
  });

  it("닫기 전에는 재고를 다시 읽어 와도 같은 버튼이 같은 요청을 같은 키로 다시 보낸다", async () => {
    const state = loseReply();
    const ui = open();
    const dialog = await send(ui, "8");
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByRole("cell", { name: "2", hidden: true })).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "판정" }));
    await waitFor(() => expect(state.sent).toHaveLength(2));
    expect(state.sent[1]).toEqual(state.sent[0]);
    expect(state.quantity).toBe(2);
  });

  it("재고를 다시 읽지 못하면 판정을 막은 채 이유와 다시 시도를 보인다", async () => {
    const state = loseReply();
    const client = createQueryClient();
    client.setDefaultOptions({ ...client.getDefaultOptions(), queries: { retry: false } });
    const ui = open(client);
    const dialog = await send(ui);
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    state.list = () => Promise.reject(new Error("끊김"));
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();
    const blocked = /재고를 다시 읽어야 판정할 수 있습니다/;
    const notice = (await screen.findByText(blocked)).closest<HTMLElement>('[role="alert"]')!;
    expect(screen.getByRole("button", JUDGE)).toBeDisabled();

    state.list = async () => {};
    await ui.click(within(notice).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("cell", { name: "7" })).toBeInTheDocument();
    expect(screen.getByRole("button", JUDGE)).toBeEnabled();
    expect(screen.queryByText(blocked)).not.toBeInTheDocument();
  });

  it.each(["닫고", "닫지 않고"])(
    "대화상자를 %s 화면을 나갔다 와도 재고를 다시 읽기 전에는 판정할 수 없다",
    async (how) => {
      const state = loseReply();
      const client = createQueryClient();
      client.setDefaultOptions({ ...client.getDefaultOptions(), queries: { retry: false } });
      const ui = open(client);
      const dialog = await send(ui);
      await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
      state.list = () => Promise.reject(new Error("끊김"));
      if (how === "닫고") {
        await ui.click(within(dialog).getByRole("button", { name: "취소" }));
        await closed();
      }
      cleanup();

      open(client);
      const notice = await screen.findByText(/재고를 다시 읽어야 판정할 수 있습니다/);
      expect(screen.getByRole("button", JUDGE)).toBeDisabled();
      state.list = async () => {};
      const alert = notice.closest<HTMLElement>('[role="alert"]')!;
      await ui.click(within(alert).getByRole("button", { name: "다시 시도" }));
      expect(await screen.findByRole("cell", { name: "7" })).toBeInTheDocument();
      expect(screen.getByRole("button", JUDGE)).toBeEnabled();
    },
  );

  it("인터넷이 끊겨 재고를 다시 읽지 못해도 막은 이유를 보이고, 다시 연결되면 읽어 푼다", async () => {
    loseReply();
    const ui = open();
    const dialog = await send(ui);
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    onlineManager.setOnline(false);
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await closed();
    const blocked = /재고를 다시 읽어야 판정할 수 있습니다/;
    expect(await screen.findByText(blocked)).toBeInTheDocument();
    expect(screen.getByRole("button", JUDGE)).toBeDisabled();

    onlineManager.setOnline(true);
    expect(await screen.findByRole("cell", { name: "7" })).toBeInTheDocument();
    expect(screen.getByRole("button", JUDGE)).toBeEnabled();
    expect(screen.queryByText(blocked)).not.toBeInTheDocument();
  });
});
