import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DELIVERY, DIRECT, directWith, doc, PURCHASE, returned, SALES } from "../../test-fixtures";
import {
  api,
  comeBack,
  leftGrows,
  offlineBack,
  open,
  opensFresh,
  productSwapped,
  rereadFails,
  rereadShows,
  sendsPart,
  startServer,
  type RowCells,
} from "../../test-reread";

// 납품 화면(직납·반품·교체·구성 묶음)의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const DIRECT_DELIVERY = "/stock/direct-delivery?documentId=document-1";
const RETURN = "/stock/customer-return?delivery=delivery-1";

/** 직납 줄 입력 표의 1번 품목(주문 5)의 잔량 칸. */
const directRow = (left: number, product = "0999 케이블"): RowCells => ({
  row: new RegExp(product),
  cells: { 주문: "5", 잔량: String(left) },
});

/** 반품 받을 품목 표의 케이블 줄(납품 5)의 받을 수 있음 칸. */
const returnRow = (left: number): RowCells => ({
  row: /케이블/,
  cells: { "받을 수 있음": String(left) },
});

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
  expect(within(table).getByText("2 / 받을 수 있음 0")).toBeInTheDocument();
});

opensFresh([
  {
    name: "S-61 현장 직납",
    path: DIRECT_DELIVERY,
    old: directWith({ remainingQuantity: 2 }),
    before: directRow(2),
    later: directWith({}),
    after: directRow(5),
  },
  {
    name: "S-64 고객 반품",
    path: RETURN,
    old: returned(3),
    before: returnRow(2),
    later: returned(0),
    after: returnRow(5),
  },
]);

offlineBack([
  {
    name: "S-64 고객 반품",
    path: "/stock/customer-return?delivery=delivery-2",
    of: (id) => ({ [`/delivery/delivery-${id}`]: { ...DELIVERY, id: `delivery-${id}` } }),
    field: /^메모/,
  },
]);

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
    shows: [returnRow(2), /12 \/ 받을 수 있음 2/],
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
    error: /보다 많습니다| \/ 잔량 \d/,
    after: directRow(5),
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
    after: directRow(5, "0777 다른 케이블"),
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
    error: /보다 많습니다|까지| \/ 받을 수 있음 \d/,
    after: returnRow(2),
  },
]);
