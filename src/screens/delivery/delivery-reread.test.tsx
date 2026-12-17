import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DELIVERY, DIRECT, directWith, doc, PURCHASE, returned, SALES } from "../../test-fixtures";
import {
  api,
  comeBack,
  leftGrows,
  open,
  opensFresh,
  productSwapped,
  rereadFails,
  rereadShows,
  sendsPart,
  settle,
  startServer,
} from "../../test-reread";

// 납품 화면(직납·반품·교체·구성 묶음)의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const DIRECT_DELIVERY = "/stock/direct-delivery?documentId=document-1";
const RETURN = "/stock/customer-return?delivery=delivery-1";

startServer();

rereadFails([
  { name: "S-61 현장 직납", path: DIRECT_DELIVERY, answers: doc(DIRECT), field: /^받은 수량/ },
  { name: "S-64 고객 반품(납품)", path: RETURN, field: "메모" },
  {
    name: "S-64 고객 반품(장비)",
    path: "/stock/customer-return?equipment=equipment-1",
    field: "메모",
  },
  { name: "S-67 교체", path: "/stock/exchange?equipment=equipment-1", field: "메모" },
  {
    name: "S-65 공급사 반품",
    path: "/stock/supplier-return?purchase=document-1",
    answers: doc(PURCHASE),
    field: "메모",
  },
  {
    name: "S-63 구성 묶음 납품",
    path: "/stock/bundle-issue?documentId=document-1",
    answers: doc(SALES),
    field: /^세트 수/,
  },
]);

it("S-64 고객 반품: 넣던 품목이 그 사이 다 반품돼도 줄과 값을 두고, 없는 것처럼 넘기지 않는다", async () => {
  open(RETURN);
  const table = await screen.findByRole("table", { name: "반품 받을 품목" });
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  const quantity = within(table).getByLabelText("2번 품목 반품 수량");
  await userEvent.setup().type(quantity, "2");
  api.answers["/delivery/delivery-1"] = {
    ...DELIVERY,
    lines: DELIVERY.lines.map((l, i) => (i ? { ...l, returnedQuantity: 2 } : l)),
  };
  api.reads = [];
  comeBack();
  await waitFor(() => expect(api.reads).toContain("/delivery/delivery-1"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  expect(quantity).toHaveValue("2");
  expect(within(table).getByText("0까지")).toBeInTheDocument();
});

opensFresh([
  {
    name: "S-61 현장 직납",
    path: DIRECT_DELIVERY,
    old: directWith({ remainingQuantity: 2 }),
    before: /잔량 2/,
    later: directWith({}),
    after: /잔량 5/,
  },
  {
    name: "S-64 고객 반품",
    path: RETURN,
    old: returned(3),
    before: /케이블2/,
    later: returned(0),
    after: /케이블5/,
  },
]);

// 떠날지 먼저 묻는 화면이라 공통 시나리오(offlineBack)를 쓰지 않고 묻는 창에 답한다.
it("S-64 고객 반품: 인터넷이 끊긴 채 다른 납품으로 돌아가면 앞 납품의 폼을 이어 쓰지 않는다", async () => {
  for (const id of ["delivery-1", "delivery-2"]) {
    api.answers[`/delivery/${id}`] = { ...DELIVERY, id };
  }
  const { router } = open("/stock/customer-return?delivery=delivery-2");
  await screen.findByLabelText("메모");
  await act(() => router.navigate(RETURN));
  await settle();
  const typed = await screen.findByLabelText("메모");
  const ui = userEvent.setup();
  await ui.type(typed, "첫 대상");
  onlineManager.setOnline(false);
  await act(() => router.navigate(-1));
  await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
  await settle();
  expect(router.state.location.search).toBe("?delivery=delivery-2");
  expect(typed).not.toBeInTheDocument();
  expect(screen.getByLabelText("메모")).toHaveValue("");
});

rereadShows([
  {
    name: "S-61 현장 직납: 잔량이 줄었다",
    path: DIRECT_DELIVERY,
    answers: doc(DIRECT),
    field: /^받은 수량/,
    later: directWith({ remainingQuantity: 1 }),
    shows: /잔량 1/,
  },
  {
    name: "S-64 고객 반품: 다른 사람이 일부를 반품 받았다",
    path: RETURN,
    answers: returned(0),
    field: /반품 수량$/,
    later: returned(3),
    shows: /케이블2.*2까지/,
  },
]);

leftGrows([
  {
    name: "S-61 현장 직납",
    path: DIRECT_DELIVERY,
    of: (left) => directWith({ remainingQuantity: left }),
    field: "받은 수량",
    submit: "직납 기록",
    over: /매출 잔량\(2\)보다 많습니다/,
    error: /보다 많습니다/,
    after: /잔량 5/,
  },
]);

productSwapped([
  {
    name: "S-61 현장 직납",
    path: DIRECT_DELIVERY,
    document: DIRECT,
    extra: { route: "DIRECT" },
    field: "받은 수량",
    submit: "직납 기록",
    notice: /문서 품목의 제품이 바뀌었습니다/,
    after: /1\. 0777 다른 케이블/,
  },
]);

sendsPart([
  {
    name: "S-64 고객 반품",
    path: RETURN,
    api: "/delivery/delivery-1",
    post: "/delivery/customer-return",
    of: (left) => returned(5 - left),
    field: "1번 품목 반품 수량",
    location: /^받을 위치/,
    reason: /^반품 사유/,
    submit: "반품 받기",
    error: /보다 많습니다|까지/,
    after: /케이블2/,
  },
]);
