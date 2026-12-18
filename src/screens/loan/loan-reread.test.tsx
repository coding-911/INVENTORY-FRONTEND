import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { expect, it } from "vitest";
import { ME_KEY } from "../../auth/me";
import {
  A01,
  CABLE,
  LOAN_IN,
  LOAN_OUT,
  loanLine,
  loanWith,
  ok,
  OTHER,
  UPS,
} from "../../test-fixtures";
import {
  api,
  comeBack,
  conflictReloadFails,
  leftGrows,
  offlineBack,
  open,
  opensFresh,
  projectReadLate,
  rereadFails,
  rereadKeeps,
  rereadShows,
  RETRY,
  sendsPart,
  server,
  shown,
  STALE,
  startServer,
  typeIn,
} from "../../test-reread";

// 대차 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const LOAN = "/stock/loans/loan-1";
const OUT = { "/loan/loan-1": LOAN_OUT };

/** 대차 이동 줄 입력 표의 케이블 줄. 제품·수량·남은 칸이 이어 보인다. */
const row = (quantity: number, left: number) => new RegExp(`0999 케이블${quantity}${left}(?!\\d)`);

startServer();

rereadFails([
  { name: "S-72 차입 받기", path: `${LOAN}/receive`, field: "메모" },
  { name: "S-72 대여 출고", path: `${LOAN}/issue`, answers: OUT, field: "메모" },
  { name: "S-72 임시 설치", path: `${LOAN}/temp-install`, field: "메모" },
  { name: "S-72 정산", path: `${LOAN}/settle`, field: "메모" },
  { name: "S-72 정산 방식", path: `${LOAN}/settlement-method`, field: /^사유/ },
  { name: "S-71 대차 수정", path: `${LOAN}/edit`, field: "메모" },
]);

rereadKeeps([
  {
    name: "S-72 차입 받기: 문서가 닫혔다",
    path: `${LOAN}/receive`,
    field: "메모",
    later: { "/loan/loan-1": { ...LOAN_IN, status: "SETTLED", version: 2 } },
    notice: /진행 중인 문서만 처리할 수 있습니다/,
  },
  {
    name: "S-71 대차 수정: 다른 사람이 지웠다",
    path: `${LOAN}/edit`,
    field: "메모",
    later: { "/loan/loan-1": { ...LOAN_IN, deletedAt: "2026-12-02T00:00:00Z", version: 2 } },
    notice: /삭제된 문서는 고칠 수 없습니다/,
  },
]);

projectReadLate([
  { name: "S-71 대차 만들기", path: "/stock/loans/new?projectId=project-1", field: "메모" },
]);

conflictReloadFails([
  {
    name: "S-71 대차 수정",
    path: `${LOAN}/edit`,
    api: "/loan/loan-1",
    value: LOAN_IN,
    field: "메모",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);

it("내 정보를 다시 읽다 실패해도 화면을 내리지 않고 한 줄로 알린다", async () => {
  const { queryClient, ui, expectKept } = await typeIn({ path: `${LOAN}/edit`, field: "메모" });
  api.meDown = true;
  void queryClient.invalidateQueries({ queryKey: ME_KEY });
  await screen.findByText(STALE);
  await expectKept();
  expect(screen.getAllByText(STALE)).toHaveLength(1);

  api.meDown = false;
  await ui.click(screen.getByRole("button", { name: RETRY }));
  await waitFor(() => expect(screen.queryByText(STALE)).not.toBeInTheDocument());
  await expectKept();
});

it("대상이 없어졌으면(404) 넣던 폼 대신 없다고 알린다", async () => {
  const { field } = await typeIn({ path: `${LOAN}/edit`, field: "메모" });
  api.answers["/loan/loan-1"] = undefined;
  comeBack();
  expect(await screen.findByText("없는 대차 문서입니다.")).toBeInTheDocument();
  expect(field).not.toBeInTheDocument();
});

opensFresh([
  {
    name: "S-72 차입 받기",
    path: `${LOAN}/receive`,
    old: loanWith(LOAN_IN, { movedQuantity: 4 }),
    before: row(5, 1),
    later: loanWith(LOAN_IN, { movedQuantity: 0 }),
    after: row(5, 5),
  },
  {
    name: "S-72 정산 방식",
    path: `${LOAN}/settlement-method`,
    old: { "/loan/loan-1": LOAN_IN },
    before: /지금 정산 방식: 원물 반환/,
    later: { "/loan/loan-1": { ...LOAN_IN, settlementMethod: "IN_KIND", version: 2 } },
    after: /지금 정산 방식: 현물/,
  },
  {
    name: "S-71 대차 수정",
    path: `${LOAN}/edit`,
    old: { "/loan/loan-1": { ...LOAN_IN, note: "옛 메모" } },
    before: /옛 메모/,
    later: { "/loan/loan-1": { ...LOAN_IN, note: "새 메모", version: 2 } },
    after: /새 메모/,
  },
]);

// 공용 backAndForth는 "남은 N" 글을 찾는다. 받기는 남은 수가 표의 칸이라 같은 시나리오를 여기서 표 줄로 본다.
it("S-72 차입 받기: 넣다가 떠나면 묻고, 두 문서를 뒤로·앞으로 오가도 새 잔량과 빈 칸으로 연다", async () => {
  const of = (id: number, left: number) => ({
    [`/loan/loan-${id}`]: {
      ...LOAN_IN,
      id: `loan-${id}`,
      lines: [{ ...LOAN_IN.lines[0], movedQuantity: 5 - left }],
    },
  });
  const sees = (left: number) => waitFor(() => expect(shown()).toMatch(row(5, left)));
  Object.assign(api.answers, of(1, 5), of(2, 4));
  const { router } = open(`${LOAN}/receive`);
  const ui = userEvent.setup();
  await sees(5);
  await ui.type(screen.getByLabelText("받은 수량"), "3");
  await act(() => router.navigate("/stock/loans/loan-2/receive"));
  await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
  await sees(4);
  Object.assign(api.answers, of(1, 2));
  await act(() => router.navigate(-1));
  await sees(2);
  expect(screen.getByLabelText("받은 수량")).toHaveValue("");
  Object.assign(api.answers, of(2, 1));
  await act(() => router.navigate(1));
  await sees(1);
});

offlineBack(
  [
    { name: "S-72 차입 받기", action: "receive", field: /^메모/ },
    { name: "S-72 임시 설치", action: "temp-install", field: /^메모/ },
    { name: "S-72 정산", action: "settle", field: /^메모/ },
    { name: "S-72 정산 방식", action: "settlement-method", field: /^사유/ },
    { name: "S-71 대차 수정", action: "edit", field: /^메모/ },
  ].map(({ name, action, field }) => ({
    name,
    path: `/stock/loans/loan-2/${action}`,
    of: (id: number) => ({ [`/loan/loan-${id}`]: { ...LOAN_IN, id: `loan-${id}` } }),
    field,
  })),
);

rereadShows([
  {
    name: "S-72 차입 받기: 품목의 제품이 바뀌었다",
    path: `${LOAN}/receive`,
    field: /^받은 수량/,
    later: loanWith(LOAN_IN, { product: OTHER }),
    shows: /0777 다른 케이블/,
  },
  {
    name: "S-72 차입 받기: 다른 사람이 다 받았다",
    path: `${LOAN}/receive`,
    field: /^받은 수량/,
    later: loanWith(LOAN_IN, { movedQuantity: 5 }),
    shows: new RegExp(`남은 수량이 있는 품목이 없습니다.*${row(5, 0).source}`),
  },
  {
    name: "S-72 대여 출고: 품목이 빠졌다",
    path: `${LOAN}/issue`,
    answers: OUT,
    field: /^수량/,
    later: { "/loan/loan-1": { ...LOAN_OUT, lines: [loanLine(2, OTHER)] } },
    shows: new RegExp(`${row(0, 0).source}.*0777 다른 케이블`),
  },
  {
    name: "S-72 임시 설치: 품목의 제품이 바뀌었다",
    path: `${LOAN}/temp-install`,
    field: /^수량/,
    later: loanWith(LOAN_IN, { product: OTHER }),
    shows: /0999 케이블.*0777 다른 케이블/,
  },
  {
    name: "S-72 대여 출고: 다른 사람이 다 내보냈다",
    path: `${LOAN}/issue`,
    answers: OUT,
    field: /^수량/,
    later: loanWith(LOAN_OUT, { movedQuantity: 5 }),
    shows: new RegExp(`남은 수량이 있는 품목이 없습니다.*${row(5, 0).source}`),
  },
  {
    name: "S-72 정산: 정산 방식이 바뀌었다",
    path: `${LOAN}/settle`,
    field: /^정산 수량/,
    later: loanWith(LOAN_IN, {}, { settlementMethod: "IN_KIND", version: 2 }),
    shows: /상환 · 자사 창고의 자사 정상 재고로 갚습니다/,
  },
  {
    name: "S-72 정산: 다른 사람이 다 정산했다",
    path: `${LOAN}/settle`,
    field: /^정산 수량/,
    later: loanWith(LOAN_IN, { settledQuantity: 2 }),
    shows: /정산하지 않은 수량이 없습니다.*정산할 수 있음 0/,
  },
]);

it("S-72 차입 받기: 넣던 품목이 문서에서 빠지면 넣던 값을 두고, 비우기 전에는 나머지만 보내지 않는다", async () => {
  const sent: unknown[] = [];
  server.use(
    http.post("*/api/v1/loan/loan-1/receive", async ({ request }) => {
      sent.push(await request.json());
      return ok({ id: "tx-1" });
    }),
  );
  Object.assign(api.answers, {
    "/loan/loan-1": { ...LOAN_IN, lines: [loanLine(1, UPS), loanLine(2, CABLE)] },
    "/warehouse/location": { items: [A01], page: 1, size: 50, totalCount: 1 },
  });
  open(`${LOAN}/receive`);
  const ui = userEvent.setup();
  const firstRow = await screen.findByRole("rowgroup", { name: "1번 품목" });
  const first = within(firstRow);
  const second = within(screen.getByRole("rowgroup", { name: "2번 품목" }));
  await ui.type(second.getByLabelText("받은 수량"), "4");
  await ui.click(screen.getByRole("combobox", { name: /^받는 위치/ }));
  await ui.click(await screen.findByRole("option", { name: /A-01/ }));
  await ui.type(first.getByLabelText("받은 수량"), "3");
  const serials = first.getByLabelText(/^시리얼/);
  await ui.type(serials, "SN-1");

  api.answers["/loan/loan-1"] = { ...LOAN_IN, version: 2, lines: [loanLine(2, CABLE)] };
  comeBack();
  // 빠진 품목은 수량·남은 0으로 남고, 넣던 수량이 넘는 것이 바로 보인다.
  await waitFor(() =>
    expect(
      first
        .getAllByRole("cell")
        .slice(1, 3)
        .map((c) => c.textContent),
    ).toEqual(["0", "0"]),
  );
  expect(first.getByText("3 / 남은 0")).toBeInTheDocument();
  expect(serials).toHaveValue("SN-1");
  expect(serials).toHaveFocus();
  await ui.click(screen.getByRole("button", { name: "받기" }));
  expect(first.getByText("3 / 남은 0")).toBeInTheDocument();
  expect(sent).toHaveLength(0);

  // 수량만 비우고 시리얼이 남아도 그 품목을 말없이 빼지 않는다.
  await ui.clear(first.getByLabelText("받은 수량"));
  await ui.click(screen.getByRole("button", { name: "받기" }));
  expect(first.getByLabelText("받은 수량")).toHaveAccessibleDescription(
    "시리얼만 넣었습니다. 수량을 넣거나 시리얼을 지워 주세요",
  );
  expect(sent).toHaveLength(0);

  await ui.clear(serials);
  await ui.click(screen.getByRole("button", { name: "받기" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ lines: [{ loanLineId: "loan-line-2", quantity: 4 }] });
});

leftGrows([
  {
    name: "S-72 차입 받기",
    path: `${LOAN}/receive`,
    of: (left) => loanWith(LOAN_IN, { movedQuantity: 5 - left }),
    field: "받은 수량",
    submit: "받기",
    over: /^5 \/ 남은 2$/,
    error: / \/ 남은 \d/,
    after: row(5, 5),
  },
]);

sendsPart([
  {
    name: "S-72 차입 받기",
    path: `${LOAN}/receive`,
    api: "/loan/loan-1",
    post: "/loan/loan-1/receive",
    of: (left) => loanWith(LOAN_IN, { movedQuantity: 5 - left }),
    field: "받은 수량",
    location: /^받는 위치/,
    submit: "받기",
    error: / \/ 남은 \d|보다 많습니다|까지/,
    after: row(5, 2),
  },
]);
