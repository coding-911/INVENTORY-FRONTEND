import { onlineManager } from "@tanstack/react-query";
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
  open,
  opensFresh,
  projectReadLate,
  rereadFails,
  rereadKeeps,
  rereadShows,
  RETRY,
  sendsPart,
  server,
  settle,
  shown,
  STALE,
  startServer,
  typeIn,
} from "../../test-reread";

// 대차 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const LOAN = "/stock/loans/loan-1";
const OUT = { "/loan/loan-1": LOAN_OUT };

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
    before: /남은 1/,
    later: loanWith(LOAN_IN, { movedQuantity: 0 }),
    after: /남은 5/,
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

// test-reread.tsx의 backAndForth·offlineBack과 같은 시나리오다. 넣던 값이 있어 떠날지 묻는 것까지 지난다.
const loanOf = (id: number, left: number) => ({
  [`/loan/loan-${id}`]: {
    ...LOAN_IN,
    id: `loan-${id}`,
    lines: [{ ...LOAN_IN.lines[0], movedQuantity: 5 - left }],
  },
});
const leaveAnyway = async (ui: ReturnType<typeof userEvent.setup>) =>
  ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
const sees = (text: RegExp) => waitFor(() => expect(shown()).toMatch(text));

it("S-72 차입 받기: 두 문서를 뒤로·앞으로 오가도 새 잔량과 빈 칸으로 연다", async () => {
  Object.assign(api.answers, loanOf(1, 5), loanOf(2, 4));
  const { router } = open(`${LOAN}/receive`);
  const ui = userEvent.setup();
  await sees(/남은 5/);
  await ui.type(screen.getByLabelText("받은 수량"), "3");
  await act(() => router.navigate("/stock/loans/loan-2/receive"));
  await leaveAnyway(ui);
  await sees(/남은 4/);
  Object.assign(api.answers, loanOf(1, 2));
  await act(() => router.navigate(-1));
  await sees(/남은 2/);
  expect(screen.getByLabelText("받은 수량")).toHaveValue("");
  Object.assign(api.answers, loanOf(2, 1));
  await act(() => router.navigate(1));
  await sees(/남은 1/);
});

it.each([
  { name: "S-72 차입 받기", action: "receive", field: /^메모/ },
  { name: "S-72 임시 설치", action: "temp-install", field: /^메모/ },
  { name: "S-72 정산", action: "settle", field: /^메모/ },
  { name: "S-72 정산 방식", action: "settlement-method", field: /^사유/ },
  { name: "S-71 대차 수정", action: "edit", field: /^메모/ },
])(
  "$name: 인터넷이 끊긴 채 다른 대상으로 돌아가면 앞 대상의 폼을 이어 쓰지 않는다",
  async ({ action, field }) => {
    Object.assign(api.answers, {
      "/loan/loan-1": LOAN_IN,
      "/loan/loan-2": { ...LOAN_IN, id: "loan-2" },
    });
    const { router } = open(`/stock/loans/loan-2/${action}`);
    const ui = userEvent.setup();
    await screen.findByLabelText(field);
    await act(() => router.navigate(`${LOAN}/${action}`));
    await settle();
    const typed = await screen.findByLabelText(field);
    await ui.type(typed, "첫 대상");
    onlineManager.setOnline(false);
    await act(() => router.navigate(-1));
    await leaveAnyway(ui);
    await settle();
    expect(typed).not.toBeInTheDocument();
    expect(screen.getByLabelText(field)).toHaveValue("");
  },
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
    shows: /남은 수량이 있는 품목이 없습니다.*남은 0/,
  },
  {
    name: "S-72 대여 출고: 품목이 빠졌다",
    path: `${LOAN}/issue`,
    answers: OUT,
    field: /^수량/,
    later: { "/loan/loan-1": { ...LOAN_OUT, lines: [loanLine(2, OTHER)] } },
    shows: /1\. 0999 케이블 · 수량 0 · 남은 0.*2\. 0777 다른 케이블/,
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
    shows: /남은 수량이 있는 품목이 없습니다.*남은 0/,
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
  const first = within(await screen.findByRole("group", { name: "1번 품목" }));
  const second = within(screen.getByRole("group", { name: "2번 품목" }));
  await ui.type(second.getByLabelText("받은 수량"), "4");
  await ui.click(screen.getByRole("combobox", { name: /^받는 위치/ }));
  await ui.click(await screen.findByRole("option", { name: /A-01/ }));
  await ui.type(first.getByLabelText("받은 수량"), "3");
  const serials = first.getByLabelText(/^시리얼/);
  await ui.type(serials, "SN-1");

  api.answers["/loan/loan-1"] = { ...LOAN_IN, version: 2, lines: [loanLine(2, CABLE)] };
  comeBack();
  expect(await first.findByText(/수량 0 · 남은/)).toBeInTheDocument();
  expect(serials).toHaveValue("SN-1");
  expect(serials).toHaveFocus();
  await ui.click(screen.getByRole("button", { name: "받기" }));
  expect(first.getByText("남은 수량(0)보다 많습니다")).toBeInTheDocument();
  expect(sent).toHaveLength(0);

  await ui.clear(first.getByLabelText("받은 수량"));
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
    over: /남은 수량\(2\)보다 많습니다/,
    error: /보다 많습니다/,
    after: /남은 5/,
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
    error: /보다 많습니다|까지/,
    after: /남은 2/,
  },
]);
