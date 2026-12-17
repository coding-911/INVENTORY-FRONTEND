import { focusManager, onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { productKeys } from "../../api/invalidation";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { daysBefore, today } from "./work";

// 입력 화면은 열린 뒤 다시 읽기(창으로 돌아올 때, 처리 뒤)가 실패하거나 다른 내용을 가져와도 넣던 값을 지우지 않는다.

const PROJECT = { id: "project-1", projectCode: "P-1", projectName: "서울", status: "ACTIVE" };
const PARTNER = { id: "partner-1", partnerName: "버티브" };
const CABLE = {
  id: "product-1",
  itemCode: "0999",
  productName: "케이블",
  serialManaged: false,
  isActive: true,
};
const OTHER = { ...CABLE, id: "product-3", itemCode: "0777", productName: "다른 케이블" };
const UPS = {
  id: "product-2",
  itemCode: "0123",
  productName: "UPS",
  serialManaged: true,
  isActive: true,
};
const A01 = {
  id: "location-1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "warehouse-1", warehouseName: "본사 창고" },
  isActive: true,
};

const tradeLine = (lineNo: number, product: typeof CABLE, extra: object = {}) => ({
  id: `line-${lineNo}`,
  lineNo,
  product,
  route: "WAREHOUSE",
  quantity: 5,
  fulfilledQuantity: 0,
  remainingQuantity: 5,
  ...extra,
});
const DOCUMENT = {
  id: "document-1",
  documentNo: "D-1",
  documentDate: "2026-12-01",
  status: "CONFIRMED",
  partner: PARTNER,
  project: PROJECT,
  lines: [tradeLine(1, CABLE)],
  version: 1,
};
const PURCHASE = { ...DOCUMENT, tradeType: "PURCHASE" };
const SALES = { ...DOCUMENT, tradeType: "SALES" };
const DIRECT = { ...SALES, lines: [tradeLine(1, CABLE, { route: "DIRECT" })] };

const LOAN_IN = {
  id: "loan-1",
  loanNo: "LN-1",
  direction: "IN",
  partner: PARTNER,
  project: PROJECT,
  settlementMethod: "RETURN_ORIGINAL",
  status: "OPEN",
  preCutover: true,
  approval: { status: "APPROVED" },
  lines: [
    {
      id: "loan-line-1",
      lineNo: 1,
      product: CABLE,
      quantity: 5,
      movedQuantity: 2,
      settledQuantity: 0,
      remainingQuantity: 5,
    },
  ],
  changes: [],
  settlements: [],
  version: 1,
};
const LOAN_OUT = { ...LOAN_IN, direction: "OUT" };

const TRANSACTION = {
  id: "tx-1",
  transactionNo: "ST-1",
  transactionType: "TRANSFER",
  businessDate: "2026-12-01",
  status: "POSTED",
  reversedBy: [],
  lines: [-3, 3].map((quantityDelta, i) => ({
    id: `tx-line-${i}`,
    lineNo: i + 1,
    pairId: "pair-1",
    product: CABLE,
    itemCodeSnapshot: CABLE.itemCode,
    productNameSnapshot: CABLE.productName,
    location: i ? { ...A01, id: "location-2", locationCode: "B-01" } : A01,
    stockCondition: "AVAILABLE",
    ownerType: "OWN",
    quantityDelta,
  })),
};
/** 케이블 3개를 수리처로 보낸 처리와 그 수리처에 남은 재고. */
const REPAIR_OUT = {
  ...TRANSACTION,
  transactionType: "REPAIR_OUT",
  lines: TRANSACTION.lines.map((l, i) =>
    i
      ? {
          ...l,
          location: { ...l.location, locationType: "REPAIR" },
          stockCondition: "IN_REPAIR",
        }
      : l,
  ),
};
const repairStock = (quantity: number) => ({
  items: quantity ? [{ product: CABLE, stockCondition: "IN_REPAIR", quantity }] : [],
  page: 1,
  size: 200,
  totalCount: quantity ? 1 : 0,
});
const REPAIR_ANSWERS = {
  "/inventory/stock-transaction/tx-1": REPAIR_OUT,
  "/inventory/stock": repairStock(3),
};
const DELIVERY = {
  id: "delivery-1",
  deliveryNo: "DL-1",
  route: "WAREHOUSE",
  status: "POSTED",
  project: PROJECT,
  customer: PARTNER,
  deliveryDate: "2026-12-01",
  version: 0,
  returns: [],
  lines: [
    { id: "delivery-line-1", lineNo: 1, product: CABLE, quantity: 5, returnedQuantity: 0 },
    { id: "delivery-line-2", lineNo: 2, product: CABLE, quantity: 2, returnedQuantity: 0 },
  ],
};
const EQUIPMENT = {
  id: "equipment-1",
  product: UPS,
  serialNo: "SN-1",
  status: "DELIVERED",
  ownerType: "OWN",
  deliveredPartner: PARTNER,
  project: PROJECT,
  events: [],
  version: 0,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });
const gone = () =>
  HttpResponse.json(
    { status: 404, code: "NOT_FOUND", message: "대상을 찾을 수 없습니다", data: null },
    { status: 404 },
  );

/** 하나를 읽는 API의 답. 여기 없으면 빈 목록이다. */
let answers: Record<string, unknown>;
/** 내 정보를 뺀 모든 조회가 502를 받는다(서버를 다시 켜는 중). */
let down: boolean;
/** 내 정보 조회만 502를 받는다. */
let meDown: boolean;
/** 인터넷이 끊겨 조회가 서버에 닿지 않는다. */
let offline: boolean;
let reads: string[];
/** 이 조회의 답을 release를 부를 때까지 붙잡는다. */
let held: (path: string) => boolean;
let release: () => void;
let released: Promise<void>;
function hold(match: (path: string) => boolean = () => true) {
  held = match;
  released = new Promise((resolve) => {
    release = () => {
      held = () => false;
      resolve();
    };
  });
}

const server = setupServer(
  http.get("*/api/v1/user/me", () =>
    meDown
      ? new HttpResponse("Bad Gateway", { status: 502 })
      : ok({
          id: "user-1",
          loginId: "kim",
          name: "김창고",
          role: { id: "role-1", code: "ADMIN", name: "관리" },
          permissions: [
            "STOCK_OPERATE",
            "STOCK_ADJUST",
            "DOCUMENT_MANAGE",
            "PARTNER_MANAGE",
            "PRODUCT_MANAGE",
            "MASTER_MANAGE",
            "USER_MANAGE",
            "RECORD_CORRECT",
            "CLOSING",
          ],
          mustChangePassword: false,
        }),
  ),
  http.get("*/api/v1/*", async ({ request }) => {
    const path = new URL(request.url).pathname.replace("/api/v1", "");
    reads.push(path);
    if (held(path)) await released;
    if (offline) return HttpResponse.error();
    if (down) return new HttpResponse("Bad Gateway", { status: 502 });
    if (path in answers) return answers[path] === undefined ? gone() : ok(answers[path]);
    return page([]);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  down = false;
  meDown = false;
  offline = false;
  reads = [];
  held = () => false;
  answers = {
    "/product/product-1": CABLE,
    "/product/product-2": UPS,
    "/product/product-3": OTHER,
    "/project/project-1": { ...PROJECT, documents: [PURCHASE], version: 1 },
    "/loan/loan-1": LOAN_IN,
    "/delivery/delivery-1": DELIVERY,
    "/equipment/equipment-1": EQUIPMENT,
    "/equipment/equipment-1/warranty": { status: "UNKNOWN", changes: [] },
    "/inventory/stock-transaction/tx-1": TRANSACTION,
    "/inventory/cutover": { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 },
    "/inventory/period-closing/2026-12": { period: "2026-12", status: "OPEN", events: [] },
    "/user/approver": [],
  };
});
afterEach(() => {
  server.resetHandlers();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});
afterAll(() => server.close());

function open(path: string) {
  const queryClient = createQueryClient();
  // 실패를 바로 본다(기본은 세 번 더 읽은 뒤다).
  queryClient.setDefaultOptions({ queries: { retry: false } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

/** 다른 창에 다녀온다. 이 화면이 보는 것을 모두 다시 읽는다. */
function comeBack() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}

const STALE = /^최신 내용을 불러오지 못했습니다/;

interface Case {
  name: string;
  path: string;
  /** 조회 답을 바꾼다. */
  answers?: Record<string, unknown>;
  /** 넣을 칸. 기본은 메모. */
  field?: RegExp;
}

const doc = (value: unknown) => ({ "/project/trade-document/document-1": value });

const CASES: Case[] = [
  {
    name: "S-41 입고",
    path: "/stock/receipt?documentId=document-1",
    answers: doc(PURCHASE),
    field: /^받은 수량/,
  },
  {
    name: "S-60 출고",
    path: "/stock/issue?documentId=document-1",
    answers: doc(SALES),
    field: /^내보낼 수량/,
  },
  {
    name: "S-61 현장 직납",
    path: "/stock/direct-delivery?documentId=document-1",
    answers: doc(DIRECT),
    field: /^받은 수량/,
  },
  { name: "S-49 정정", path: "/stock/transactions/tx-1/correction" },
  {
    name: "S-83 재고 조정",
    path: "/stock/transactions/tx-1/adjustment",
    answers: {
      "/inventory/period-closing/2026-12": { period: "2026-12", status: "CLOSED", events: [] },
    },
  },
  { name: "S-84 초기 재고", path: "/admin/opening" },
  { name: "S-84 대차 초기 재고", path: "/admin/opening?loanId=loan-1" },
  { name: "S-85 기준일 전 납품", path: "/admin/pre-cutover-delivery", field: /^시리얼/ },
  { name: "S-64 고객 반품(납품)", path: "/stock/customer-return?delivery=delivery-1" },
  { name: "S-64 고객 반품(장비)", path: "/stock/customer-return?equipment=equipment-1" },
  { name: "S-67 교체", path: "/stock/exchange?equipment=equipment-1" },
  { name: "S-66 수리 받기", path: "/stock/repair-in?source=tx-1", answers: REPAIR_ANSWERS },
  {
    name: "S-65 공급사 반품",
    path: "/stock/supplier-return?purchase=document-1",
    answers: doc(PURCHASE),
  },
  {
    name: "S-63 구성 묶음 납품",
    path: "/stock/bundle-issue?documentId=document-1",
    answers: doc(SALES),
    field: /^세트 수/,
  },
  {
    name: "S-51 배정하기",
    path: "/allocations/new?projectId=project-1&productId=product-1",
    answers: {
      "/allocation/available": {
        product: CABLE,
        availableQuantity: 3,
        owners: [
          { ownerType: "OWN", stockQuantity: 3, allocatedQuantity: 0, availableQuantity: 3 },
        ],
        plannedCandidates: [],
      },
    },
    field: /^비고/,
  },
  { name: "S-72 차입 받기", path: "/stock/loans/loan-1/receive" },
  {
    name: "S-72 대여 출고",
    path: "/stock/loans/loan-1/issue",
    answers: { "/loan/loan-1": LOAN_OUT },
  },
  { name: "S-72 임시 설치", path: "/stock/loans/loan-1/temp-install" },
  { name: "S-72 정산", path: "/stock/loans/loan-1/settle" },
  { name: "S-72 정산 방식", path: "/stock/loans/loan-1/settlement-method", field: /^사유/ },
  { name: "S-71 대차 수정", path: "/stock/loans/loan-1/edit" },
  {
    name: "S-33 거래 문서 수정",
    path: "/trade-documents/document-1/edit",
    answers: doc({ ...PURCHASE, status: "DRAFT" }),
  },
];

async function typeIn(c: Case) {
  Object.assign(answers, c.answers);
  const { queryClient } = open(c.path);
  const ui = userEvent.setup();
  const field = (await screen.findAllByLabelText<HTMLInputElement>(c.field ?? "메모"))[0]!;
  await ui.type(field, "12");
  const typed = field.value;
  expect(typed).toMatch(/12$/);
  const expectKept = async () => {
    // 폼이 새로 만들어졌다면 그려질 때까지 기다린다.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(field).toBeInTheDocument();
    expect(field.value).toBe(typed);
  };
  return { queryClient, ui, field, expectKept };
}

/** 저장이 버전 충돌로 막힌 수정 폼. */
interface Conflict extends Case {
  /** 읽고 고치는 API. */
  api: string;
  value: object;
  /** 다른 사람이 고친 칸. 기본은 메모(note). */
  key?: string;
}

const CONFLICTS: Conflict[] = [
  {
    name: "S-22 제품 상세",
    path: "/products/product-1",
    api: "/product/product-1",
    value: { ...CABLE, unit: "EA", category: { id: "category-1" }, version: 1 },
    field: /^비고/,
  },
  {
    name: "S-24 구성 묶음 상세",
    path: "/bundles/bundle-1",
    api: "/product/bundle/bundle-1",
    value: {
      id: "bundle-1",
      bundleCode: "BD-1",
      bundleName: "세트",
      isActive: true,
      components: [{ product: UPS, quantityPerSet: 1 }],
      version: 1,
    },
    field: /^비고/,
  },
  {
    name: "S-27 거래처 상세",
    path: "/partners/partner-1",
    api: "/partner/partner-1",
    value: { ...PARTNER, isActive: true, roles: [], contacts: [], version: 1 },
    field: /^비고/,
  },
  {
    name: "S-31 프로젝트 상세",
    path: "/projects/project-1",
    api: "/project/project-1",
    value: { ...PROJECT, customer: PARTNER, documents: [], version: 1 },
  },
  {
    name: "S-91 계정 상세",
    path: "/admin/users/user-2",
    api: "/user/user-2",
    value: { id: "user-2", loginId: "lee", name: "이조회", role: { id: "role-2" }, version: 1 },
    answers: { "/user/role": [{ id: "role-2", code: "VIEWER", name: "조회" }] },
    field: /^이름/,
    key: "name",
  },
  {
    name: "S-71 대차 수정",
    path: "/stock/loans/loan-1/edit",
    api: "/loan/loan-1",
    value: LOAN_IN,
  },
  {
    name: "S-33 거래 문서 수정",
    path: "/trade-documents/document-1/edit",
    api: "/project/trade-document/document-1",
    value: { ...PURCHASE, status: "DRAFT" },
  },
];

async function saveIntoConflict(c: Conflict) {
  server.use(
    http.patch(`*/api/v1${c.api}`, () =>
      HttpResponse.json(
        { status: 409, code: "VERSION_CONFLICT", message: "먼저 수정했습니다", data: null },
        { status: 409 },
      ),
    ),
  );
  const typed = await typeIn({ ...c, answers: { ...c.answers, [c.api]: c.value } });
  await typed.ui.click(screen.getByRole("button", { name: "저장" }));
  const again = await screen.findByRole("button", { name: "최신 내용 다시 보기" });
  const theirs = { ...c.value, [c.key ?? "note"]: "다른 사람 메모", version: 2 };
  return { ...typed, again, theirs };
}

describe("입력 화면을 연 뒤 다시 읽기", () => {
  it.each(CASES)(
    "$name: 다시 읽다 실패하면 넣던 값을 두고 한 줄로 알리며, 다시 시도하면 알림이 사라진다",
    async (c) => {
      const { ui, expectKept } = await typeIn(c);
      down = true;
      comeBack();
      await screen.findByText(STALE);
      await expectKept();
      expect(screen.getAllByText(STALE)).toHaveLength(1);

      down = false;
      await ui.click(screen.getByRole("button", { name: "다시 시도" }));
      await waitFor(() => expect(screen.queryByText(STALE)).not.toBeInTheDocument());
      await expectKept();
    },
  );

  it.each<Case & { later: Record<string, unknown>; notice?: RegExp }>([
    {
      name: "S-41 입고: 새 품목이 늘었다",
      path: "/stock/receipt?documentId=document-1",
      answers: doc(PURCHASE),
      field: /^받은 수량/,
      later: doc({ ...PURCHASE, lines: [tradeLine(1, CABLE), tradeLine(2, UPS)] }),
    },
    {
      name: "S-41 입고: 다른 사람이 다 받았다",
      path: "/stock/receipt?documentId=document-1",
      answers: doc(PURCHASE),
      field: /^받은 수량/,
      later: doc({ ...PURCHASE, lines: [tradeLine(1, CABLE, { remainingQuantity: 0 })] }),
      notice: /입고할 품목이 없습니다/,
    },
    {
      name: "S-60 출고: 문서가 완료됐다",
      path: "/stock/issue?documentId=document-1",
      answers: doc(SALES),
      field: /^내보낼 수량/,
      later: doc({ ...SALES, status: "COMPLETED" }),
      notice: /출고할 품목이 없습니다/,
    },
    {
      name: "S-49 정정: 다른 사람이 취소했다",
      path: "/stock/transactions/tx-1/correction",
      later: { "/inventory/stock-transaction/tx-1": { ...TRANSACTION, status: "REVERSED" } },
      notice: /정정할 수 없는 처리입니다/,
    },
    {
      name: "S-66 수리 받기: 다른 사람이 다 받았다",
      path: "/stock/repair-in?source=tx-1",
      answers: REPAIR_ANSWERS,
      later: { "/inventory/stock": repairStock(0) },
      notice: /수리처에 남은 것이 없습니다/,
    },
    {
      name: "S-66 수리 받기: 다른 사람이 보낸 처리를 취소했다",
      path: "/stock/repair-in?source=tx-1",
      answers: REPAIR_ANSWERS,
      later: { "/inventory/stock-transaction/tx-1": { ...REPAIR_OUT, status: "REVERSED" } },
      notice: /수리처에 남은 것이 없습니다/,
    },
    {
      name: "S-72 차입 받기: 문서가 닫혔다",
      path: "/stock/loans/loan-1/receive",
      later: { "/loan/loan-1": { ...LOAN_IN, status: "SETTLED", version: 2 } },
      notice: /진행 중인 문서만 처리할 수 있습니다/,
    },
    {
      name: "S-71 대차 수정: 다른 사람이 지웠다",
      path: "/stock/loans/loan-1/edit",
      later: { "/loan/loan-1": { ...LOAN_IN, deletedAt: "2026-12-02T00:00:00Z", version: 2 } },
      notice: /삭제된 문서는 고칠 수 없습니다/,
    },
    {
      name: "S-33 거래 문서 수정: 다른 사람이 취소했다",
      path: "/trade-documents/document-1/edit",
      answers: doc({ ...PURCHASE, status: "DRAFT" }),
      later: doc({ ...PURCHASE, status: "CANCELLED", version: 2 }),
      notice: /취소된 문서는 고칠 수 없습니다/,
    },
    {
      name: "S-85 기준일 전 납품: 기준일이 바뀌었다",
      path: "/admin/pre-cutover-delivery",
      field: /^시리얼/,
      later: {
        "/inventory/cutover": { cutoverDate: daysBefore(today(), 9), locked: false, version: 2 },
      },
    },
    {
      name: "S-84 초기 재고: 기준일이 앞날로 바뀌었다",
      path: "/admin/opening",
      later: {
        "/inventory/cutover": { cutoverDate: "2999-12-31", locked: false, version: 2 },
      },
      notice: /이 지나야 초기 재고를 넣을 수 있습니다/,
    },
  ])("$name → 넣던 값은 그대로 둔다", async (c) => {
    const { expectKept } = await typeIn(c);
    Object.assign(answers, c.later);
    reads = [];
    comeBack();
    const changed = Object.keys(c.later)[0]!;
    await waitFor(() => expect(reads).toContain(changed));
    if (c.notice) expect(await screen.findByText(c.notice)).toBeInTheDocument();
    await expectKept();
  });

  it("S-64 고객 반품: 넣던 품목이 그 사이 다 반품돼도 줄과 값을 두고, 없는 것처럼 넘기지 않는다", async () => {
    open("/stock/customer-return?delivery=delivery-1");
    const table = await screen.findByRole("table", { name: "반품 받을 품목" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    const quantity = within(table).getByLabelText("2번 품목 반품 수량");
    await userEvent.setup().type(quantity, "2");
    answers["/delivery/delivery-1"] = {
      ...DELIVERY,
      lines: DELIVERY.lines.map((l, i) => (i ? { ...l, returnedQuantity: 2 } : l)),
    };
    reads = [];
    comeBack();
    await waitFor(() => expect(reads).toContain("/delivery/delivery-1"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(quantity).toHaveValue(2);
    expect(within(table).getByText("0까지")).toBeInTheDocument();
  });

  it.each([
    { name: "S-71 대차 만들기", path: "/stock/loans/new?projectId=project-1" },
    { name: "S-33 거래 문서 만들기", path: "/trade-documents/new?projectId=project-1" },
  ])("$name: 채울 프로젝트를 못 읽고 연 폼은 다시 읽는 동안에도 남는다", async (c) => {
    down = true;
    const { expectKept } = await typeIn(c);
    down = false;
    let read = false;
    server.use(
      http.get("*/api/v1/project/project-1", async () => {
        await delay(30);
        read = true;
        return ok(answers["/project/project-1"]);
      }),
    );
    comeBack();
    await waitFor(() => expect(read).toBe(true));
    await expectKept();
  });

  it.each(CONFLICTS)(
    "$name: 충돌 뒤 최신 내용을 못 읽으면 넣던 값과 오류를 두고, 다시 누르면 새 내용으로 채운다",
    async (c) => {
      const { ui, field, expectKept, again, theirs } = await saveIntoConflict(c);
      down = true;
      reads = [];
      await ui.click(again);
      await waitFor(() => expect(reads).toContain(c.api));
      await expectKept();
      expect(again).toBeInTheDocument();

      down = false;
      answers[c.api] = theirs;
      await ui.click(again);
      await waitFor(() => expect(field).toHaveValue("다른 사람 메모"));
      expect(again).not.toBeInTheDocument();
    },
  );

  it.each(CONFLICTS)(
    "$name: 인터넷이 끊겨 최신 내용을 못 읽으면 앞서 읽은 내용으로 채우지 않고 알린다",
    async (c) => {
      const { ui, field, expectKept, again, theirs } = await saveIntoConflict(c);
      offline = true;
      onlineManager.setOnline(false);
      await ui.click(again);
      await expectKept();
      expect(again).toBeInTheDocument();
      expect(await screen.findByText(STALE)).toBeInTheDocument();

      offline = false;
      onlineManager.setOnline(true);
      answers[c.api] = theirs;
      await ui.click(again);
      await waitFor(() => expect(field).toHaveValue("다른 사람 메모"));
      expect(again).not.toBeInTheDocument();
    },
  );

  it("내 정보를 다시 읽다 실패해도 화면을 내리지 않고 한 줄로 알린다", async () => {
    const { queryClient, ui, expectKept } = await typeIn({
      name: "",
      path: "/stock/loans/loan-1/edit",
    });
    meDown = true;
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    await screen.findByText(STALE);
    await expectKept();
    expect(screen.getAllByText(STALE)).toHaveLength(1);

    meDown = false;
    await ui.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(screen.queryByText(STALE)).not.toBeInTheDocument());
    await expectKept();
  });

  it("대상이 없어졌으면(404) 넣던 폼 대신 없다고 알린다", async () => {
    const { field } = await typeIn({ name: "", path: "/stock/loans/loan-1/edit" });
    answers["/loan/loan-1"] = undefined;
    comeBack();
    expect(await screen.findByText("없는 대차 문서입니다.")).toBeInTheDocument();
    expect(field).not.toBeInTheDocument();
  });
});

/** 화면에 보이는 글과 칸의 값. */
const shown = () =>
  [
    document.body.textContent,
    ...[...document.querySelectorAll("input, textarea")].map(
      (el) => (el as HTMLInputElement).value,
    ),
  ].join(" ");
/** 지금부터 폼에 이 글이 잠깐이라도 보였는지 지켜본다. */
function watchForm(text: RegExp) {
  let seen = false;
  const observer = new MutationObserver(() => {
    seen ||= [...document.forms].some((form) => text.test(form.textContent));
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

const tradeWith = (document: object, extra: object) =>
  doc({ ...document, lines: [tradeLine(1, CABLE, extra)] });
const directWith = (extra: object) => tradeWith(DIRECT, { route: "DIRECT", ...extra });
const loanLine = (lineNo: number, product: typeof CABLE) => ({
  ...LOAN_IN.lines[0],
  id: `loan-line-${lineNo}`,
  lineNo,
  product,
  movedQuantity: 0,
});
const loanWith = (loan: typeof LOAN_IN, line: object, extra: object = {}) => ({
  "/loan/loan-1": { ...loan, ...extra, lines: [{ ...loan.lines[0], ...line }] },
});
const returned = (returnedQuantity: number) => ({
  "/delivery/delivery-1": {
    ...DELIVERY,
    lines: [{ ...DELIVERY.lines[0], returnedQuantity }],
  },
});
const month = (status: string) => ({
  "/inventory/period-closing/2026-12": { period: "2026-12", status, events: [] },
});

const RECEIPT = "/stock/receipt?documentId=document-1";
const ISSUE = "/stock/issue?documentId=document-1";
const DIRECT_DELIVERY = "/stock/direct-delivery?documentId=document-1";
const LOAN = "/stock/loans/loan-1";
const RETURN = "/stock/customer-return?delivery=delivery-1";

describe("입력 화면은 새로 읽은 내용으로 연다", () => {
  interface Opening {
    name: string;
    path: string;
    /** 앞서 연 때의 답과 그때 보인 것. */
    old: Record<string, unknown>;
    before: RegExp;
    /** 다시 열 때의 답과 그때 보일 것. */
    later: Record<string, unknown>;
    after: RegExp;
  }
  const OPENINGS: Opening[] = [
    {
      name: "S-41 입고",
      path: RECEIPT,
      old: doc(PURCHASE),
      before: /잔량 5/,
      later: tradeWith(PURCHASE, { remainingQuantity: 2 }),
      after: /잔량 2/,
    },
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
      name: "S-49 정정",
      path: "/stock/transactions/tx-1/correction",
      old: {},
      before: /위치 옮기기 정정/,
      later: { "/inventory/stock-transaction/tx-1": { ...TRANSACTION, status: "REVERSED" } },
      after: /정정할 수 없는 처리입니다/,
    },
    {
      name: "S-83 재고 조정",
      path: "/stock/transactions/tx-1/adjustment",
      old: month("OPEN"),
      before: /마감된 달의 확정된 처리만/,
      later: month("CLOSED"),
      after: /재고 조정 · ST-1/,
    },
    {
      name: "S-66 수리 받기",
      path: "/stock/repair-in?source=tx-1",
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
      name: "S-71 대차 수정",
      path: `${LOAN}/edit`,
      old: { "/loan/loan-1": { ...LOAN_IN, note: "옛 메모" } },
      before: /옛 메모/,
      later: { "/loan/loan-1": { ...LOAN_IN, note: "새 메모", version: 2 } },
      after: /새 메모/,
    },
    {
      name: "S-33 거래 문서 수정",
      path: "/trade-documents/document-1/edit",
      old: doc({ ...PURCHASE, status: "DRAFT", note: "옛 메모" }),
      before: /옛 메모/,
      later: doc({ ...PURCHASE, status: "DRAFT", note: "새 메모", version: 2 }),
      after: /새 메모/,
    },
    {
      name: "S-84 대차 초기 재고",
      path: "/admin/opening?loanId=loan-1",
      old: { "/loan/loan-1": LOAN_IN },
      before: /LN-1/,
      later: { "/loan/loan-1": { ...LOAN_IN, status: "SETTLED" } },
      after: /초기 재고를 연결할 수 없습니다/,
    },
  ];
  const sees = (text: RegExp) => waitFor(() => expect(shown()).toMatch(text));

  /** 화면을 열었다가 다른 화면으로 간다. 읽은 것이 캐시에 남는다. */
  async function leave(c: Pick<Opening, "path" | "old" | "before">) {
    Object.assign(answers, c.old);
    const { router } = open(c.path);
    await sees(c.before);
    await act(() => router.navigate("/products"));
    await waitFor(() => expect(shown()).not.toMatch(c.before));
    return router;
  }

  it.each(OPENINGS)(
    "$name: 다시 열면 새로 읽을 때까지 불러오는 중을 보이고 옛 내용은 보이지 않는다",
    async (c) => {
      const router = await leave(c);
      Object.assign(answers, c.later);
      hold();
      await act(() => router.navigate(c.path));
      expect(await screen.findByLabelText("불러오는 중")).toBeInTheDocument();
      expect(shown()).not.toMatch(c.before);
      release();
      await sees(c.after);
      expect(screen.queryByLabelText("불러오는 중")).not.toBeInTheDocument();
    },
  );

  it.each([
    { name: "새로 읽다 실패하면", fail: () => (down = true) },
    { name: "인터넷이 끊겨 새로 읽지 못하면", fail: () => onlineManager.setOnline(false) },
  ])("$name 앞서 읽은 내용으로 연다", async ({ fail }) => {
    const router = await leave(OPENINGS[0]!);
    fail();
    await act(() => router.navigate(RECEIPT));
    expect(await screen.findByLabelText("받은 수량")).toBeInTheDocument();
    expect(shown()).toMatch(/잔량 5/);
  });

  it.each([
    {
      name: "S-41 입고",
      paths: [RECEIPT, "/stock/receipt?documentId=document-2"],
      of: (id: number, remainingQuantity: number) => ({
        [`/project/trade-document/document-${id}`]: {
          ...PURCHASE,
          id: `document-${id}`,
          lines: [tradeLine(1, CABLE, { remainingQuantity })],
        },
      }),
      left: "잔량",
    },
    {
      name: "S-72 차입 받기",
      paths: [`${LOAN}/receive`, "/stock/loans/loan-2/receive"],
      of: (id: number, left: number) => ({
        [`/loan/loan-${id}`]: {
          ...LOAN_IN,
          id: `loan-${id}`,
          lines: [{ ...LOAN_IN.lines[0], movedQuantity: 5 - left }],
        },
      }),
      left: "남은",
    },
  ])(
    "$name: 두 문서를 뒤로·앞으로 오가도 새 잔량과 빈 칸으로 연다",
    async ({ paths, of, left }) => {
      Object.assign(answers, of(1, 5), of(2, 4));
      const { router } = open(paths[0]!);
      await sees(new RegExp(`${left} 5`));
      await userEvent.setup().type(screen.getByLabelText("받은 수량"), "3");
      await act(() => router.navigate(paths[1]!));
      await sees(new RegExp(`${left} 4`));
      Object.assign(answers, of(1, 2));
      await act(() => router.navigate(-1));
      await sees(new RegExp(`${left} 2`));
      expect(screen.getByLabelText("받은 수량")).toHaveValue(null);
      Object.assign(answers, of(2, 1));
      await act(() => router.navigate(1));
      await sees(new RegExp(`${left} 1`));
    },
  );

  it("S-84 초기 재고: 다시 열면 새로 읽는 동안에도 폼이 보인다", async () => {
    const { router } = open("/admin/opening");
    await screen.findByLabelText("메모");
    await act(() => router.navigate("/products"));
    await waitFor(() => expect(screen.queryByLabelText("메모")).not.toBeInTheDocument());
    hold();
    await act(() => router.navigate("/admin/opening"));
    expect(await screen.findByLabelText("메모")).toBeInTheDocument();
    release();
  });

  const inStock = (id: number) => ({
    ...EQUIPMENT,
    id: `equipment-${id}`,
    serialNo: `SN-${id}`,
    status: "IN_STOCK",
    currentLocation: A01,
  });
  it.each<{ name: string; path: string; of: (id: number) => object; field?: string }>([
    ...[
      { name: "S-72 차입 받기", action: "receive" },
      { name: "S-72 임시 설치", action: "temp-install" },
      { name: "S-72 정산", action: "settle" },
      { name: "S-72 정산 방식", action: "settlement-method", field: "사유" },
    ].map(({ name, action, field }) => ({
      name,
      path: `/stock/loans/loan-2/${action}`,
      of: (id: number) => ({ [`/loan/loan-${id}`]: { ...LOAN_IN, id: `loan-${id}` } }),
      field,
    })),
    {
      name: "S-71 대차 수정",
      path: "/stock/loans/loan-2/edit",
      of: (id: number) => ({ [`/loan/loan-${id}`]: { ...LOAN_IN, id: `loan-${id}` } }),
    },
    {
      name: "S-33 거래 문서 수정",
      path: "/trade-documents/document-2/edit",
      of: (id: number) => ({
        [`/project/trade-document/document-${id}`]: {
          ...PURCHASE,
          id: `document-${id}`,
          status: "DRAFT",
        },
      }),
    },
    {
      name: "S-49 정정",
      path: "/stock/transactions/tx-2/correction",
      of: (id) => ({
        [`/inventory/stock-transaction/tx-${id}`]: { ...TRANSACTION, id: `tx-${id}` },
      }),
    },
    {
      name: "S-83 재고 조정",
      path: "/stock/transactions/tx-2/adjustment",
      of: (id) => ({
        [`/inventory/stock-transaction/tx-${id}`]: { ...TRANSACTION, id: `tx-${id}` },
        ...month("CLOSED"),
      }),
    },
    {
      name: "S-64 고객 반품",
      path: "/stock/customer-return?delivery=delivery-2",
      of: (id) => ({ [`/delivery/delivery-${id}`]: { ...DELIVERY, id: `delivery-${id}` } }),
    },
    {
      name: "S-65 수리 보내기(장비)",
      path: "/stock/repair-out?equipment=equipment-2",
      of: (id) => ({ [`/equipment/equipment-${id}`]: inStock(id) }),
    },
  ])(
    "$name: 인터넷이 끊긴 채 다른 대상으로 돌아가면 앞 대상의 폼을 이어 쓰지 않는다",
    async ({ path, of, field = "메모" }) => {
      Object.assign(answers, of(1), of(2));
      const { router } = open(path);
      const label = new RegExp(`^${field}`);
      await screen.findByLabelText(label);
      await act(() => router.navigate(path.replace("-2", "-1")));
      await settle();
      const typed = await screen.findByLabelText(label);
      await userEvent.setup().type(typed, "첫 대상");
      onlineManager.setOnline(false);
      await act(() => router.navigate(-1));
      await settle();
      expect(typed).not.toBeInTheDocument();
      expect(screen.getByLabelText(label)).toHaveValue("");
    },
  );
});

describe("입력 화면을 연 뒤 바뀐 내용", () => {
  it.each<Case & { later: Record<string, unknown>; shows: RegExp }>([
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
      later: doc({ ...SALES, lines: [{ ...tradeLine(2, CABLE), remainingQuantity: 4 }] }),
      shows: /1\. 0999 케이블 · 수량 0 · 잔량 0/,
    },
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
      answers: { "/loan/loan-1": LOAN_OUT },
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
      answers: { "/loan/loan-1": LOAN_OUT },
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
  ])("$name → 새 내용이 보이고 넣던 값은 그대로 둔다", async (c) => {
    const { expectKept } = await typeIn(c);
    expect(shown()).not.toMatch(c.shows);
    Object.assign(answers, c.later);
    comeBack();
    await waitFor(() => expect(shown()).toMatch(c.shows));
    await expectKept();
    expect(screen.queryByRole("button", { name: "다시 열기" })).not.toBeInTheDocument();
  });

  it("S-72 차입 받기: 넣던 품목이 문서에서 빠지면 넣던 값을 두고, 비우기 전에는 나머지만 보내지 않는다", async () => {
    const sent: unknown[] = [];
    server.use(
      http.post("*/api/v1/loan/loan-1/receive", async ({ request }) => {
        sent.push(await request.json());
        return ok({ id: "tx-1" });
      }),
    );
    Object.assign(answers, {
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

    answers["/loan/loan-1"] = { ...LOAN_IN, version: 2, lines: [loanLine(2, CABLE)] };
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

  it("S-83 재고 조정: 조정할 수 없다는 안내는 다시 읽는 동안에도 그대로 둔다", async () => {
    open("/stock/transactions/tx-1/adjustment");
    const link = await screen.findByRole("link", { name: "처리 상세로" });
    hold();
    reads = [];
    comeBack();
    await waitFor(() => expect(reads).toContain("/inventory/period-closing/2026-12"));
    await settle();
    expect(link).toBeInTheDocument();
    expect(screen.queryByLabelText("불러오는 중")).not.toBeInTheDocument();
    release();
  });

  it.each([
    {
      name: "S-41 입고",
      path: RECEIPT,
      field: "받은 수량",
      submit: "입고",
      of: (left: number) => tradeWith(PURCHASE, { remainingQuantity: left }),
      over: /잔량\(2\)보다 많습니다/,
    },
    {
      name: "S-60 출고",
      path: ISSUE,
      field: "내보낼 수량",
      submit: "출고",
      of: (left: number) => tradeWith(SALES, { remainingQuantity: left }),
      over: /잔량\(2\)보다 많습니다/,
    },
    {
      name: "S-61 현장 직납",
      path: DIRECT_DELIVERY,
      field: "받은 수량",
      submit: "직납 기록",
      of: (left: number) => directWith({ remainingQuantity: left }),
      over: /매출 잔량\(2\)보다 많습니다/,
    },
    {
      name: "S-72 차입 받기",
      path: `${LOAN}/receive`,
      field: "받은 수량",
      submit: "받기",
      of: (left: number) => loanWith(LOAN_IN, { movedQuantity: 5 - left }),
      over: /남은 수량\(2\)보다 많습니다/,
    },
  ])("$name: 잔량이 늘면 넣던 수량이 많다는 오류가 사라진다", async (c) => {
    Object.assign(answers, c.of(2));
    open(c.path);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(c.field), "5");
    await ui.click(screen.getByRole("button", { name: c.submit }));
    expect(await screen.findByText(c.over)).toBeInTheDocument();
    Object.assign(answers, c.of(5));
    comeBack();
    await waitFor(() => expect(shown()).toMatch(/(잔량|남은) 5/));
    await waitFor(() => expect(screen.queryByText(/보다 많습니다/)).not.toBeInTheDocument());
  });

  const SWAPS = [
    {
      name: "S-41 입고",
      path: RECEIPT,
      document: PURCHASE,
      extra: {},
      field: "받은 수량",
      submit: "입고",
    },
    {
      name: "S-60 출고",
      path: ISSUE,
      document: SALES,
      extra: {},
      field: "내보낼 수량",
      submit: "출고",
    },
    {
      name: "S-61 현장 직납",
      path: DIRECT_DELIVERY,
      document: DIRECT,
      extra: { route: "DIRECT" },
      field: "받은 수량",
      submit: "직납 기록",
    },
  ].flatMap((c) => [
    { ...c, read: false, product: "처음 보는 제품" },
    { ...c, read: true, product: "앞서 읽은 제품" },
  ]);
  it.each(SWAPS)(
    "$name: 같은 품목의 제품이 바뀌면($product) 보내지 못하게 막고, 다시 열면 새 제품으로 넣는다",
    async (c) => {
      const { queryClient, ui, expectKept } = await typeIn({
        name: c.name,
        path: c.path,
        answers: doc(c.document),
        field: new RegExp(`^${c.field}`),
      });
      if (c.read) queryClient.setQueryData(productKeys.detail(OTHER.id), OTHER);
      Object.assign(
        answers,
        doc({ ...c.document, version: 2, lines: [tradeLine(1, OTHER, c.extra)] }),
      );
      comeBack();
      const again = await screen.findByRole("button", { name: "다시 열기" });
      expect(screen.getByText(/문서 품목의 제품이 바뀌었습니다/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: c.submit })).toBeDisabled();
      await expectKept();

      await ui.click(again);
      await waitFor(() => expect(shown()).toMatch(/1\. 0777 다른 케이블/));
      expect(screen.getByLabelText(c.field)).toHaveValue(null);
      expect(screen.getByRole("button", { name: c.submit })).toBeEnabled();
      expect(screen.queryByRole("button", { name: "다시 열기" })).not.toBeInTheDocument();
    },
  );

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
    answers[path] = c.transaction;
    open("/stock/transactions/tx-1/correction");
    const ui = userEvent.setup();
    expect(await screen.findByLabelText("수량")).toHaveValue(6);
    answers[path] = { ...c.transaction, reversedBy: [{ lineNo: 1 }, { lineNo: 2 }] };
    comeBack();
    const again = await screen.findByRole("button", { name: "다시 열기" });
    expect(screen.getByText(/원래 처리의 일부 줄이 취소됐습니다/)).toBeInTheDocument();
    const submit = screen.queryByRole("button", { name: "정정" });
    if (submit) expect(submit).toBeDisabled();

    await ui.click(again);
    await waitFor(() => expect(screen.getByLabelText("수량")).toHaveValue(3));
    expect(screen.getByRole("button", { name: "정정" })).toBeEnabled();
  });

  interface Sending {
    name: string;
    path: string;
    api: string;
    post: string;
    of: (left: number) => Record<string, unknown>;
    field: string;
    submit: string;
    left: string;
  }
  const SENDINGS: Sending[] = [
    {
      name: "S-41 입고",
      path: RECEIPT,
      api: "/project/trade-document/document-1",
      post: "/delivery/receipt",
      of: (left) => tradeWith(PURCHASE, { remainingQuantity: left }),
      field: "받은 수량",
      submit: "입고",
      left: "잔량",
    },
    {
      name: "S-72 차입 받기",
      path: `${LOAN}/receive`,
      api: "/loan/loan-1",
      post: "/loan/loan-1/receive",
      of: (left) => loanWith(LOAN_IN, { movedQuantity: 5 - left }),
      field: "받은 수량",
      submit: "받기",
      left: "남은",
    },
    {
      name: "S-64 고객 반품",
      path: RETURN,
      api: "/delivery/delivery-1",
      post: "/delivery/customer-return",
      of: (left) => returned(5 - left),
      field: "1번 품목 반품 수량",
      submit: "반품 받기",
      left: "케이블",
    },
  ];
  /** 5개 중 3개를 넣고 보낸다. 서버가 받으면 2개가 남는다. */
  async function sendThree(c: Sending, onPosted = () => {}) {
    Object.assign(answers, c.of(5), {
      "/warehouse/location": { items: [A01], page: 1, size: 50, totalCount: 1 },
    });
    server.use(
      http.post(`*/api/v1${c.post}`, () => {
        Object.assign(answers, c.of(2));
        onPosted();
        return ok({ id: "tx-1" });
      }),
    );
    const { router } = open(c.path);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(c.field), "3");
    await ui.click(screen.getByRole("combobox", { name: /^(받는 |받을 )?위치/ }));
    await ui.click(await screen.findByRole("option", { name: /A-01/ }));
    const reason = screen.queryByLabelText(/^반품 사유/);
    if (reason) await ui.type(reason, "고장");
    reads = [];
    const seen = watchForm(/보다 많습니다|까지/);
    await ui.click(screen.getByRole("button", { name: c.submit }));
    return { router, seen };
  }
  const moved = (router: ReturnType<typeof open>["router"]) =>
    waitFor(() => {
      expect(router.state.location.pathname).toBe("/stock/transactions/tx-1");
      expect(document.forms).toHaveLength(0);
    });

  it.each(SENDINGS)(
    "$name: 일부만 보내고 돌아오면 남은 수량으로 열고, 보낸 뒤 화면을 옮기기 전에 오류를 보이지 않는다",
    async (c) => {
      const { router } = await sendThree(c, () => hold((path) => path !== c.api));
      await waitFor(() => expect(reads).toContain(c.api));
      await settle();
      expect(shown()).not.toMatch(/보다 많습니다|까지/);
      release();
      await moved(router);

      await act(() => router.navigate(c.path));
      await waitFor(() => expect(shown()).toMatch(new RegExp(`${c.left} ?2`)));
    },
  );

  it.each(SENDINGS)(
    "$name: 보낸 뒤 화면을 옮기는 사이에도 오류가 잠깐 보이지 않는다",
    async (c) => {
      const { router, seen } = await sendThree(c);
      await moved(router);
      expect(seen()).toBe(false);
    },
  );

  it("S-49 출고 정정: 보낸 뒤 화면을 옮기는 사이에도 오류가 잠깐 보이지 않는다", async () => {
    Object.assign(answers, tradeWith(SALES, { remainingQuantity: 2 }), {
      "/inventory/stock-transaction/tx-1": {
        ...TRANSACTION,
        transactionType: "ISSUE",
        source: { type: "TRADE_DOCUMENT", id: "document-1" },
        lines: [{ ...TRANSACTION.lines[0], pairId: undefined, tradeLineId: "line-1" }],
      },
    });
    server.use(
      http.post("*/api/v1/delivery/issue/tx-1/correction", () => {
        Object.assign(answers, tradeWith(SALES, { remainingQuantity: 0 }));
        return ok({ correction: { id: "tx-2" } });
      }),
    );
    answers["/inventory/stock-transaction/tx-2"] = { ...TRANSACTION, id: "tx-2" };
    const { router } = open("/stock/transactions/tx-1/correction");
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
});
