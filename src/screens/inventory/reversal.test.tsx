import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { daysBefore, today } from "../common/work";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "park",
  name: "박창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const NEW_TX = "0195f0b2-0000-7000-8000-0000000000ab";
const LATER = "0195f0b2-0000-7000-8000-0000000000ac";
const PAIR = "0195f0b2-0000-7000-8000-0000000000p1";
const LOC = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "선반",
};

const line = (n: number, delta: number, extra: object = {}) => ({
  id: `0195f0b2-0000-7000-8000-0000000001a${n}`,
  lineNo: n,
  itemCodeSnapshot: "01230850",
  productNameSnapshot: "UPS 3kVA",
  location: LOC,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantityDelta: delta,
  ...extra,
});

/** 옮기기 2건(짝 둘) + 받은 케이블 한 줄. */
const TRANSFER = {
  id: TX,
  transactionNo: "ST-20261201-000001",
  transactionType: "TRANSFER",
  businessDate: today(),
  status: "POSTED",
  createdBy: { id: ME.id, name: "박창고" },
  createdAt: "2026-12-01T01:00:00Z",
  reversedBy: [] as { transactionId: string; lineNo: number }[],
  lines: [line(1, -1, { pairId: PAIR }), line(2, 1, { pairId: PAIR }), line(3, -2), line(4, 2)],
};

const SUPPLIER = { id: "0195f0b2-0000-7000-8000-0000000000d3", partnerName: "버티브" };
/** 발주 없이 입고한 케이블 4개. */
const UNPLANNED = {
  ...TRANSFER,
  transactionType: "UNPLANNED_RECEIPT",
  counterpartyPartner: SUPPLIER,
  lines: [line(1, 4, { stockCondition: "INSPECTION" })],
};
const PROJECT_ID = "0195f0b2-0000-7000-8000-0000000000d1";
const CUSTOMER_RETURN = {
  ...UNPLANNED,
  transactionType: "CUSTOMER_RETURN",
  counterpartyPartner: { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "고객사" },
  source: { type: "PROJECT", id: PROJECT_ID },
  reason: "고장",
  lines: [line(1, 2, { stockCondition: "INSPECTION" })],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data }, { status });

let me: Record<string, unknown> = ME;
let detail: Record<string, unknown> = TRANSFER;
let posts: { body: unknown; key: string | null }[] = [];
let respond: () => Response | Promise<Response> = () => ok({ ...TRANSFER, id: NEW_TX }, 201);

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) =>
    ok(
      params.id === NEW_TX
        ? {
            ...TRANSFER,
            id: NEW_TX,
            transactionNo: "ST-20261201-000009",
            transactionType: "REVERSAL",
            relatedTransactionId: TX,
            reason: "잘못 옮김",
          }
        : detail,
    ),
  ),
  http.post("*/api/v1/inventory/stock-transaction/:id/reversal", async ({ request }) => {
    posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
    return respond();
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  detail = TRANSFER;
  posts = [];
  respond = () => ok({ ...TRANSFER, id: NEW_TX }, 201);
});
afterAll(() => server.close());

function open(path = `/stock/transactions/${TX}`) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function openDialog(ui: ReturnType<typeof userEvent.setup>) {
  await ui.click(await screen.findByRole("button", { name: "처리 취소" }));
  return screen.findByRole("dialog", { name: "처리 취소" });
}

describe("S-49 처리 취소", () => {
  it("STOCK_OPERATE가 없으면 취소 버튼이 없다", async () => {
    open();
    expect(
      await screen.findByRole("heading", { name: "위치 옮기기 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument();
  });

  it("초기 재고는 STOCK_ADJUST도 있어야 버튼이 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = { ...TRANSFER, transactionType: "OPENING" };
    open();
    expect(
      await screen.findByRole("heading", { name: "초기 재고 ST-20261201-000001" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument();
  });

  it("대차 처리는 대차 문서로 이어지고, 대차에 연결한 초기 재고는 정정 없이 취소만 한다", async () => {
    me = withPermissions("STOCK_OPERATE", "STOCK_ADJUST");
    const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
    detail = {
      ...TRANSFER,
      transactionType: "OPENING",
      source: { type: "LOAN_DOCUMENT", id: LOAN },
    };
    open();
    expect(await screen.findByRole("link", { name: "대차 문서 보기" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}`,
    );
    expect(screen.getByRole("button", { name: "처리 취소" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "정정" })).not.toBeInTheDocument();
  });

  it("취소 처리와 모두 취소된 처리에는 버튼이 없고, 취소된 줄은 취소한 처리로 이어진다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = {
      ...TRANSFER,
      reversedBy: [1, 2, 3, 4].map((lineNo) => ({ transactionId: NEW_TX, lineNo })),
    };
    open();
    const link = await screen.findByRole("link", { name: "1번 줄을 취소한 처리" });
    expect(link).toHaveAttribute("href", `/stock/transactions/${NEW_TX}`);
    expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument();
  });

  it("짝 줄은 함께 빠지고, 고른 줄과 사유를 보낸 뒤 새 취소 처리로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    const router = open();
    const dialog = await openDialog(ui);
    const lines = within(dialog).getByRole("group", { name: "취소할 줄" });

    // 사유 없이 보내면 막는다.
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(within(dialog).getByText("취소 사유를 넣어 주세요")).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByLabelText(/취소 사유/)).toHaveFocus());

    // 1번(짝)을 빼면 2번도 빠진다. 3·4번만 남는다.
    await ui.click(within(lines).getByRole("checkbox", { name: /^1번 줄/ }));
    expect(within(lines).getByRole("checkbox", { name: /^2번 줄/ })).not.toBeChecked();
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    expect(posts[0]!.body).toEqual({
      reason: "잘못 옮김",
      lineIds: [TRANSFER.lines[2]!.id, TRANSFER.lines[3]!.id],
    });
    expect(posts[0]!.key).toBeTruthy();
    expect(await screen.findByText("잘못 옮김", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "취소한 원래 처리 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
  });

  it("취소할 줄만 바꿔도 Esc로 닫지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    // 고친 것이 없으면 Esc로 닫힌다.
    await openDialog(ui);
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const dialog = await openDialog(ui);
    const lines = within(dialog).getByRole("group", { name: "취소할 줄" });
    await ui.click(within(lines).getByRole("checkbox", { name: /^3번 줄/ }));
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "처리 취소" })).toBeInTheDocument();
    expect(within(lines).getByRole("checkbox", { name: /^3번 줄/ })).not.toBeChecked();
  });

  /** 대화상자를 연 채 다른 사람이 3번 줄을 취소했고, 창으로 돌아와 처리를 다시 받아 온다. */
  async function otherReversesLine3(lines: HTMLElement) {
    detail = { ...TRANSFER, reversedBy: [{ transactionId: NEW_TX, lineNo: 3 }] };
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() =>
      expect(within(lines).queryByRole("checkbox", { name: /^3번 줄/ })).not.toBeInTheDocument(),
    );
    focusManager.setFocused(undefined);
  }

  it("연 채 다시 읽어 와 줄이 빠져도 뺀 줄이 있으면 Esc로 닫지 않고, 남은 고른 줄만 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    const lines = within(dialog).getByRole("group", { name: "취소할 줄" });
    await ui.click(within(lines).getByRole("checkbox", { name: /^4번 줄/ }));
    await otherReversesLine3(lines);

    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "처리 취소" })).toBeInTheDocument();
    expect(within(lines).getByRole("checkbox", { name: /^4번 줄/ })).not.toBeChecked();

    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({
      reason: "잘못 옮김",
      lineIds: [TRANSFER.lines[0]!.id, TRANSFER.lines[1]!.id],
    });
  });

  it("연 채 다시 읽어 와 줄이 빠져도 고친 것이 없으면 Esc로 닫힌다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await otherReversesLine3(within(dialog).getByRole("group", { name: "취소할 줄" }));
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("남은 줄을 다 고르면 lineIds를 비워 보내고, 출고는 줄을 고르지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = { ...TRANSFER, transactionType: "ISSUE" };
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    expect(within(dialog).queryByRole("group", { name: "취소할 줄" })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/출고는 묶음 전체만 취소합니다/)).toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "고객 주문 취소");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ reason: "고객 주문 취소", lineIds: [] });
  });

  it("7일보다 지난 처리는 RECORD_CORRECT가 없으면 보낼 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = { ...TRANSFER, businessDate: daysBefore(today(), 10) };
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    expect(within(dialog).getByText(/기록 정정 권한이 있어야/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "처리 취소" })).toBeDisabled();
  });

  it("연 사이 확정되지 않은 처리가 됐으면 취소할 것이 없다고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    respond = () => fail(400, "REVERSAL_NOT_ALLOWED", { details: { reason: "NOT_POSTED" } });
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText(/확정되지 않은 처리라/)).toBeInTheDocument();
  });

  it("뒤 처리가 있으면 그 처리로 가는 링크를 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    respond = () =>
      fail(400, "REVERSAL_NOT_ALLOWED", {
        details: {
          reason: "LATER_TRANSACTIONS",
          transactions: [
            { id: LATER, transactionNo: "ST-20261202-000003", transactionType: "TRANSFER" },
          ],
        },
      });
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText(/뒤 처리부터 취소해 주세요/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "ST-20261202-000003" })).toHaveAttribute(
      "href",
      `/stock/transactions/${LATER}`,
    );
  });

  it("대차 품목을 이미 정산했으면 취소할 수 없다고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    respond = () => fail(400, "REVERSAL_NOT_ALLOWED", { details: { reason: "LOAN_SETTLED" } });
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 받음");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(
      await within(dialog).findByText(/대차 품목을 이미 정산해 취소할 수 없습니다/),
    ).toBeInTheDocument();
  });

  /** 서버는 모두 취소했지만 응답을 잃는다. */
  function loseReply() {
    respond = () => {
      detail = {
        ...TRANSFER,
        reversedBy: [1, 2, 3, 4].map((lineNo) => ({ transactionId: NEW_TX, lineNo })),
      };
      return HttpResponse.error();
    };
  }

  it("응답을 못 받고 대화상자를 닫으면 처리를 다시 읽어 취소된 것이 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    loseReply();
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(4);
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument(),
    );
  });

  it("보내는 중에는 닫을 수 없고, 서버가 막으면 연 동안이 아니라 닫을 때 처리를 다시 읽는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    respond = async () => {
      await held;
      detail = { ...TRANSFER, reversedBy: [{ transactionId: NEW_TX, lineNo: 3 }] };
      return fail(400, "REVERSAL_NOT_ALLOWED", { details: { reason: "ALREADY_REVERSED" } });
    };
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    const close = within(dialog).getByRole("button", { name: "닫기" });
    expect(close).toBeDisabled();
    reply();
    expect(await within(dialog).findByText(/다시 열어 확인해 주세요/)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(4);
    await ui.click(close);
    expect(await screen.findByRole("link", { name: "3번 줄을 취소한 처리" })).toBeInTheDocument();
  });

  it("연 채 다시 읽어 와 남은 줄이 없으면 고르라고 하지 않고 이미 취소됐다고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    loseReply();
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await within(dialog).findByText("이미 모두 취소된 처리입니다")).toBeInTheDocument();
    focusManager.setFocused(undefined);
    expect(within(dialog).queryByText(/처리됐는지 알 수 없습니다/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText("취소할 줄을 골라 주세요")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "처리 취소" })).toBeDisabled();
  });

  it("일부만 취소하고 응답을 잃은 뒤 그 줄이 빠지면, 남은 줄을 골라 이어서 취소하지 못한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    respond = () => {
      detail = {
        ...TRANSFER,
        reversedBy: [1, 2].map((lineNo) => ({ transactionId: NEW_TX, lineNo })),
      };
      return HttpResponse.error();
    };
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.click(within(dialog).getByRole("checkbox", { name: /^3번 줄/ }));
    await ui.click(within(dialog).getByRole("checkbox", { name: /^4번 줄/ }));
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    const confirm = within(dialog).getByRole("button", { name: "처리 취소" });
    await ui.click(confirm);
    await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
    expect(confirm).toBeEnabled();

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await within(dialog).findByText(/이미 취소된 줄이 있습니다/)).toBeInTheDocument();
    focusManager.setFocused(undefined);
    await ui.click(within(dialog).getByRole("checkbox", { name: /^3번 줄/ }));
    expect(confirm).toBeDisabled();

    // 닫고 다시 열면 남은 줄만 취소할 수 있다.
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const again = await openDialog(ui);
    expect(within(again).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(again).getByRole("button", { name: "처리 취소" })).toBeEnabled();
    expect(posts).toHaveLength(1);
  });

  it("재고 부족은 공통 문구로 알리고, 다시 보낼 때는 새 키를 쓴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    respond = () => fail(400, "STOCK_INSUFFICIENT");
    const ui = userEvent.setup();
    open();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 옮김");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText("재고가 부족합니다")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.key).not.toBe(posts[0]!.key);
  });
});

describe("S-49 반품 처리", () => {
  it("발주 없이 입고한 처리에서 공급사 반품으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = UNPLANNED;
    open();
    expect(await screen.findByRole("link", { name: "공급사 반품" })).toHaveAttribute(
      "href",
      `/stock/supplier-return?unplanned=${TX}`,
    );
    // 금액 보기 권한이 없으면 단가로 가는 버튼이 없다.
    expect(screen.queryByRole("link", { name: "단가" })).not.toBeInTheDocument();
  });

  it("CO4 발주 없이 입고한 처리에서 그 입고 줄의 단가로 간다", async () => {
    me = withPermissions("COST_VIEW");
    detail = UNPLANNED;
    open();
    expect(await screen.findByRole("link", { name: "단가" })).toHaveAttribute(
      "href",
      `/stock/valuation/unplanned-receipt-costs?transactionId=${TX}`,
    );
  });

  it("고객 반품은 묶음 전체만 취소하고 프로젝트로 이어진다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = CUSTOMER_RETURN;
    open();
    const ui = userEvent.setup();
    expect(await screen.findByRole("link", { name: "프로젝트 보기" })).toHaveAttribute(
      "href",
      `/projects/${PROJECT_ID}`,
    );
    const dialog = await openDialog(ui);
    expect(within(dialog).getByText(/고객 반품은 묶음 전체만 취소합니다/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("group", { name: "취소할 줄" })).not.toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 받음");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ reason: "잘못 받음", lineIds: [] });
  });

  it("반품을 받은 출고 취소는 반품을 먼저 취소하라고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = { ...CUSTOMER_RETURN, transactionType: "ISSUE", source: undefined };
    respond = () => fail(400, "REVERSAL_NOT_ALLOWED", { details: { reason: "RETURNED" } });
    open();
    const ui = userEvent.setup();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 냄");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(
      await within(dialog).findByText(/그 반품 처리를 먼저 취소해 주세요/),
    ).toBeInTheDocument();
  });

  it("공급사에 반품한 입고 취소는 공급사 반품을 먼저 취소하라고 알린다", async () => {
    me = withPermissions("STOCK_OPERATE");
    detail = UNPLANNED;
    respond = () => fail(400, "REVERSAL_NOT_ALLOWED", { details: { reason: "SUPPLIER_RETURNED" } });
    open();
    const ui = userEvent.setup();
    const dialog = await openDialog(ui);
    await ui.type(within(dialog).getByLabelText(/취소 사유/), "잘못 받음");
    await ui.click(within(dialog).getByRole("button", { name: "처리 취소" }));
    expect(await within(dialog).findByText(/공급사 반품을 먼저 취소해 주세요/)).toBeInTheDocument();
  });
});
