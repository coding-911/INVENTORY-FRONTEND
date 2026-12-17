import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { expect, it } from "vitest";
import { productKeys } from "../../api/invalidation";
import {
  A01,
  CABLE,
  doc,
  EQUIPMENT,
  LOAN_IN,
  month,
  ok,
  OTHER,
  PURCHASE,
  REPAIR_ANSWERS,
  REPAIR_OUT,
  repairStock,
  SALES,
  tradeLine,
  tradeWith,
  TRANSACTION,
  UPS,
} from "../../test-fixtures";
import {
  api,
  comeBack,
  hold,
  leave,
  leftGrows,
  LOADING,
  open,
  type Opening,
  opensFresh,
  productSwapped,
  rereadFails,
  rereadKeeps,
  rereadShows,
  sendsPart,
  server,
  settle,
  shown,
  startServer,
  typeIn,
  watchForm,
} from "../../test-reread";

// 재고 화면(입고·출고·정정·조정·수리·초기 재고)의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const RECEIPT = "/stock/receipt?documentId=document-1";
const ISSUE = "/stock/issue?documentId=document-1";
const REPAIR_IN = "/stock/repair-in?source=tx-1";
const CORRECTION = "/stock/transactions/tx-1/correction";
const ADJUSTMENT = "/stock/transactions/tx-1/adjustment";

startServer();

rereadFails([
  { name: "S-41 입고", path: RECEIPT, answers: doc(PURCHASE), field: /^받은 수량/ },
  { name: "S-60 출고", path: ISSUE, answers: doc(SALES), field: /^내보낼 수량/ },
  { name: "S-49 정정", path: CORRECTION, field: "메모" },
  { name: "S-83 재고 조정", path: ADJUSTMENT, answers: month("CLOSED"), field: "메모" },
  { name: "S-84 초기 재고", path: "/admin/opening", field: "메모" },
  { name: "S-84 대차 초기 재고", path: "/admin/opening?loanId=loan-1", field: "메모" },
  { name: "S-66 수리 받기", path: REPAIR_IN, answers: REPAIR_ANSWERS, field: "메모" },
]);

rereadKeeps([
  {
    name: "S-41 입고: 새 품목이 늘었다",
    path: RECEIPT,
    answers: doc(PURCHASE),
    field: /^받은 수량/,
    later: doc({ ...PURCHASE, lines: [tradeLine(1, CABLE), tradeLine(2, UPS)] }),
  },
  {
    name: "S-41 입고: 다른 사람이 다 받았다",
    path: RECEIPT,
    answers: doc(PURCHASE),
    field: /^받은 수량/,
    later: tradeWith(PURCHASE, { remainingQuantity: 0 }),
    notice: /입고할 품목이 없습니다/,
  },
  {
    name: "S-60 출고: 문서가 완료됐다",
    path: ISSUE,
    answers: doc(SALES),
    field: /^내보낼 수량/,
    later: doc({ ...SALES, status: "COMPLETED" }),
    notice: /출고할 품목이 없습니다/,
  },
  {
    name: "S-49 정정: 다른 사람이 취소했다",
    path: CORRECTION,
    field: "메모",
    later: { "/inventory/stock-transaction/tx-1": { ...TRANSACTION, status: "REVERSED" } },
    notice: /정정할 수 없는 처리입니다/,
  },
  {
    name: "S-66 수리 받기: 다른 사람이 다 받았다",
    path: REPAIR_IN,
    answers: REPAIR_ANSWERS,
    field: "메모",
    later: { "/inventory/stock": repairStock(0) },
    notice: /수리처에 남은 것이 없습니다/,
  },
  {
    name: "S-66 수리 받기: 다른 사람이 보낸 처리를 취소했다",
    path: REPAIR_IN,
    answers: REPAIR_ANSWERS,
    field: "메모",
    later: { "/inventory/stock-transaction/tx-1": { ...REPAIR_OUT, status: "REVERSED" } },
    notice: /수리처에 남은 것이 없습니다/,
  },
  {
    name: "S-84 초기 재고: 기준일이 앞날로 바뀌었다",
    path: "/admin/opening",
    field: "메모",
    later: { "/inventory/cutover": { cutoverDate: "2999-12-31", locked: false, version: 2 } },
    notice: /이 지나야 초기 재고를 넣을 수 있습니다/,
  },
]);

const RECEIPT_OPENING: Opening = {
  name: "S-41 입고",
  path: RECEIPT,
  old: doc(PURCHASE),
  before: /잔량 5/,
  later: tradeWith(PURCHASE, { remainingQuantity: 2 }),
  after: /잔량 2/,
};
opensFresh([
  RECEIPT_OPENING,
  {
    name: "S-41 입고: 입고를 취소해 잔량이 돌아왔다",
    path: RECEIPT,
    old: tradeWith(PURCHASE, { remainingQuantity: 0 }),
    before: /입고할 품목이 없습니다/,
    later: doc(PURCHASE),
    after: /잔량 5/,
  },
  {
    name: "S-60 출고",
    path: ISSUE,
    old: tradeWith(SALES, { remainingQuantity: 2 }),
    before: /잔량 2/,
    later: doc(SALES),
    after: /잔량 5/,
  },
  {
    name: "S-49 정정",
    path: CORRECTION,
    old: {},
    before: /위치 옮기기 정정/,
    later: { "/inventory/stock-transaction/tx-1": { ...TRANSACTION, status: "REVERSED" } },
    after: /정정할 수 없는 처리입니다/,
  },
  {
    name: "S-83 재고 조정",
    path: ADJUSTMENT,
    old: month("OPEN"),
    before: /마감된 달의 확정된 처리만/,
    later: month("CLOSED"),
    after: /재고 조정 · ST-1/,
  },
  {
    name: "S-66 수리 받기",
    path: REPAIR_IN,
    old: { ...REPAIR_ANSWERS, "/inventory/stock": repairStock(0) },
    before: /수리처에 남은 것이 없습니다/,
    later: REPAIR_ANSWERS,
    after: /수리처에 남은 것을 채웠습니다/,
  },
  {
    name: "S-66 수리 보내기(장비)",
    path: "/stock/repair-out?equipment=equipment-1",
    old: { "/equipment/equipment-1": { ...EQUIPMENT, status: "IN_STOCK", currentLocation: A01 } },
    before: /A-01/,
    later: {
      "/equipment/equipment-1": {
        ...EQUIPMENT,
        status: "IN_STOCK",
        currentLocation: { ...A01, locationCode: "B-01" },
      },
    },
    after: /B-01/,
  },
  {
    name: "S-84 대차 초기 재고",
    path: "/admin/opening?loanId=loan-1",
    old: { "/loan/loan-1": LOAN_IN },
    before: /LN-1/,
    later: { "/loan/loan-1": { ...LOAN_IN, status: "SETTLED" } },
    after: /초기 재고를 연결할 수 없습니다/,
  },
]);

it.each([
  { name: "새로 읽다 실패하면", fail: () => (api.down = true) },
  { name: "인터넷이 끊겨 새로 읽지 못하면", fail: () => onlineManager.setOnline(false) },
])("$name 앞서 읽은 내용으로 연다", async ({ fail }) => {
  const router = await leave(RECEIPT_OPENING);
  fail();
  await act(() => router.navigate(RECEIPT));
  expect(await screen.findByLabelText("받은 수량")).toBeInTheDocument();
  expect(shown()).toMatch(/잔량 5/);
});

it("S-84 초기 재고: 다시 열면 새로 읽는 동안에도 폼이 보인다", async () => {
  const { router } = open("/admin/opening");
  await screen.findByLabelText("메모");
  await act(() => router.navigate("/me/password"));
  await waitFor(() => expect(screen.queryByLabelText("메모")).not.toBeInTheDocument());
  const release = hold();
  await act(() => router.navigate("/admin/opening"));
  expect(await screen.findByLabelText("메모")).toBeInTheDocument();
  release();
});

/** 넣던 값이 있는 화면에서 옮긴다. 먼저 묻는다. */
async function leaveTyped(router: ReturnType<typeof open>["router"], to: string | number) {
  await act(() => (typeof to === "string" ? router.navigate(to) : router.navigate(to)));
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
}

it("S-41 입고: 넣다가 떠나면 묻고, 두 문서를 뒤로·앞으로 오가도 새 잔량과 빈 칸으로 연다", async () => {
  const of = (id: number, remainingQuantity: number) => ({
    [`/project/trade-document/document-${id}`]: {
      ...PURCHASE,
      id: `document-${id}`,
      lines: [tradeLine(1, CABLE, { remainingQuantity })],
    },
  });
  const sees = (left: number) => waitFor(() => expect(shown()).toMatch(new RegExp(`잔량 ${left}`)));
  Object.assign(api.answers, of(1, 5), of(2, 4));
  const { router } = open(RECEIPT);
  await sees(5);
  await userEvent.setup().type(screen.getByLabelText("받은 수량"), "3");
  await leaveTyped(router, "/stock/receipt?documentId=document-2");
  await sees(4);
  Object.assign(api.answers, of(1, 2));
  await act(() => router.navigate(-1));
  await sees(2);
  expect(screen.getByLabelText("받은 수량")).toHaveValue("");
  Object.assign(api.answers, of(2, 1));
  await act(() => router.navigate(1));
  await sees(1);
});

const transaction = (id: number) => ({
  [`/inventory/stock-transaction/tx-${id}`]: { ...TRANSACTION, id: `tx-${id}` },
});
it.each<{
  name: string;
  path: string;
  of: (id: number) => Record<string, unknown>;
  field: RegExp;
}>([
  {
    name: "S-49 정정",
    path: "/stock/transactions/tx-2/correction",
    of: transaction,
    field: /^메모/,
  },
  {
    name: "S-83 재고 조정",
    path: "/stock/transactions/tx-2/adjustment",
    of: (id) => ({ ...transaction(id), ...month("CLOSED") }),
    field: /^메모/,
  },
  {
    name: "S-66 수리 보내기(장비)",
    path: "/stock/repair-out?equipment=equipment-2",
    of: (id) => ({
      [`/equipment/equipment-${id}`]: {
        ...EQUIPMENT,
        id: `equipment-${id}`,
        serialNo: `SN-${id}`,
        status: "IN_STOCK",
        currentLocation: A01,
      },
    }),
    field: /^메모/,
  },
])(
  "$name: 넣다가 떠나면 묻고, 인터넷이 끊긴 채 다른 대상으로 돌아가면 앞 대상의 폼을 이어 쓰지 않는다",
  async ({ path, of, field }) => {
    Object.assign(api.answers, of(1), of(2));
    const { router } = open(path);
    await screen.findByLabelText(field);
    await act(() => router.navigate(path.replace("-2", "-1")));
    await settle();
    const typed = await screen.findByLabelText(field);
    await userEvent.setup().type(typed, "첫 대상");
    onlineManager.setOnline(false);
    await leaveTyped(router, -1);
    await settle();
    expect(typed).not.toBeInTheDocument();
    expect(screen.getByLabelText(field)).toHaveValue("");
  },
);

rereadShows([
  {
    name: "S-41 입고: 잔량이 늘었다",
    path: RECEIPT,
    answers: tradeWith(PURCHASE, { remainingQuantity: 2 }),
    field: /^받은 수량/,
    later: tradeWith(PURCHASE, { quantity: 9, remainingQuantity: 7 }),
    shows: /수량 9 · 잔량 7/,
  },
  {
    name: "S-60 출고: 품목이 빠졌다",
    path: ISSUE,
    answers: doc(SALES),
    field: /^내보낼 수량/,
    later: doc({ ...SALES, lines: [tradeLine(2, CABLE, { remainingQuantity: 4 })] }),
    shows: /1\. 0999 케이블 · 수량 0 · 잔량 0/,
  },
]);

it("S-83 재고 조정: 조정할 수 없다는 안내는 다시 읽는 동안에도 그대로 둔다", async () => {
  open(ADJUSTMENT);
  const link = await screen.findByRole("link", { name: "처리 상세로" });
  const release = hold();
  api.reads = [];
  comeBack();
  await waitFor(() => expect(api.reads).toContain("/inventory/period-closing/2026-12"));
  await settle();
  expect(link).toBeInTheDocument();
  expect(screen.queryByLabelText(LOADING)).not.toBeInTheDocument();
  release();
});

leftGrows([
  {
    name: "S-41 입고",
    path: RECEIPT,
    of: (left) => tradeWith(PURCHASE, { remainingQuantity: left }),
    field: "받은 수량",
    submit: "입고",
    over: /잔량\(2\)보다 많습니다/,
    error: /보다 많습니다/,
    after: /잔량 5/,
  },
  {
    name: "S-60 출고",
    path: ISSUE,
    of: (left) => tradeWith(SALES, { remainingQuantity: left }),
    field: "내보낼 수량",
    submit: "출고",
    over: /잔량\(2\)보다 많습니다/,
    error: /보다 많습니다/,
    after: /잔량 5/,
  },
]);

it.each([
  { product: "처음 보는 제품", read: false },
  { product: "앞서 읽은 제품", read: true },
])(
  "S-41 입고: 같은 품목의 제품이 바뀌면($product) 보내지 못하게 막고, 다시 열면 새 제품으로 넣는다",
  async ({ read }) => {
    const { queryClient, ui, expectKept } = await typeIn({
      path: RECEIPT,
      answers: doc(PURCHASE),
      field: /^받은 수량/,
    });
    if (read) queryClient.setQueryData(productKeys.detail(OTHER.id), OTHER);
    Object.assign(api.answers, doc({ ...PURCHASE, version: 2, lines: [tradeLine(1, OTHER)] }));
    comeBack();
    const again = await screen.findByRole("button", { name: "다시 열기" });
    expect(screen.getByText(/문서 품목의 제품이 바뀌었습니다/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "입고" })).toBeDisabled();
    await expectKept();

    await ui.click(again);
    await waitFor(() => expect(shown()).toMatch(/1\. 0777 다른 케이블/));
    expect(screen.getByLabelText("받은 수량")).toHaveValue("");
    expect(screen.getByRole("button", { name: "입고" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "다시 열기" })).not.toBeInTheDocument();
  },
);

productSwapped([
  {
    name: "S-60 출고",
    path: ISSUE,
    document: SALES,
    field: "내보낼 수량",
    submit: "출고",
    notice: /문서 품목의 제품이 바뀌었습니다/,
    after: /1\. 0777 다른 케이블/,
  },
]);

/** 케이블 3개씩 두 번 옮긴(판정한) 처리. */
const TWICE = {
  ...TRANSACTION,
  lines: [0, 1].flatMap((n) =>
    TRANSACTION.lines.map((l, i) => ({
      ...l,
      id: `${l.id}-${n}`,
      lineNo: n * 2 + i + 1,
      pairId: `pair-${n}`,
    })),
  ),
};
const JUDGED = {
  ...TWICE,
  transactionType: "INSPECTION_RESULT",
  lines: TWICE.lines.map((l, i) => ({
    ...l,
    location: A01,
    stockCondition: i % 2 ? "DEFECTIVE" : "INSPECTION",
  })),
};
it.each([
  { name: "옮기기", transaction: TWICE },
  { name: "검수 판정", transaction: JUDGED },
])("S-49 $name 정정: 그 사이 일부 줄이 취소되면 막고, 다시 열면 남은 줄만 채운다", async (c) => {
  const path = "/inventory/stock-transaction/tx-1";
  api.answers[path] = c.transaction;
  open(CORRECTION);
  const ui = userEvent.setup();
  expect(await screen.findByRole("textbox", { name: "수량" })).toHaveValue("6");
  api.answers[path] = { ...c.transaction, reversedBy: [{ lineNo: 1 }, { lineNo: 2 }] };
  comeBack();
  const again = await screen.findByRole("button", { name: "다시 열기" });
  expect(screen.getByText(/원래 처리의 일부 줄이 취소됐습니다/)).toBeInTheDocument();
  const submit = screen.queryByRole("button", { name: "정정" });
  if (submit) expect(submit).toBeDisabled();

  await ui.click(again);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "수량" })).toHaveValue("3"));
  expect(screen.getByRole("button", { name: "정정" })).toBeEnabled();
});

sendsPart([
  {
    name: "S-41 입고",
    path: RECEIPT,
    api: "/project/trade-document/document-1",
    post: "/delivery/receipt",
    of: (left) => tradeWith(PURCHASE, { remainingQuantity: left }),
    field: "받은 수량",
    location: /^위치/,
    submit: "입고",
    error: /보다 많습니다|까지/,
    after: /잔량 2/,
  },
]);

it("S-49 출고 정정: 보낸 뒤 화면을 옮기는 사이에도 오류가 잠깐 보이지 않는다", async () => {
  Object.assign(api.answers, tradeWith(SALES, { remainingQuantity: 2 }), {
    "/inventory/stock-transaction/tx-1": {
      ...TRANSACTION,
      transactionType: "ISSUE",
      source: { type: "TRADE_DOCUMENT", id: "document-1" },
      lines: [{ ...TRANSACTION.lines[0], pairId: undefined, tradeLineId: "line-1" }],
    },
    ...transaction(2),
  });
  server.use(
    http.post("*/api/v1/delivery/issue/tx-1/correction", () => {
      Object.assign(api.answers, tradeWith(SALES, { remainingQuantity: 0 }));
      return ok({ correction: { id: "tx-2" } });
    }),
  );
  const { router } = open(CORRECTION);
  const ui = userEvent.setup();
  const quantity = await screen.findByLabelText("내보낼 수량");
  expect(quantity).toHaveValue(3);
  await ui.clear(quantity);
  await ui.type(quantity, "5");
  await ui.type(screen.getByLabelText(/^정정 사유/), "잘못 셈");
  const seen = watchForm(/보다 많습니다/);
  await ui.click(screen.getByRole("button", { name: "정정" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/stock/transactions/tx-2"));
  await waitFor(() => expect(document.forms).toHaveLength(0));
  expect(seen()).toBe(false);
});
