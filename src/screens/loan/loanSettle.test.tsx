import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import {
  APPROVERS,
  approverHandler,
  layoutHandlers,
  periodClosingHandler,
} from "../../test-handlers";

const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const TX = "0195f0b2-0000-7000-8000-0000000000b1";
const S1 = "0195f0b2-0000-7000-8000-0000000000b5";
const S2 = "0195f0b2-0000-7000-8000-0000000000b6";
const DOC = "0195f0b2-0000-7000-8000-0000000000a5";
const TL1 = "0195f0b2-0000-7000-8000-0000000000a6";
const E1 = "0195f0b2-0000-7000-8000-00000000e001";
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };
/** 동급 모델 후보: 시리얼 관리 제품. */
const UPS2 = {
  id: "0195f0b2-0000-7000-8000-0000000000f3",
  itemCode: "0789",
  productName: "UPS 신형",
  serialManaged: true,
  isActive: true,
};
const A01 = {
  id: "0195f0b2-0000-7000-8000-000000000101",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { warehouseName: "본사 창고" },
};
const SITE = {
  id: "0195f0b2-0000-7000-8000-000000000102",
  locationCode: "S-01",
  locationName: "고객사 현장",
  locationType: "CUSTOMER_SITE",
  partner: { partnerName: "고객사" },
};
const RENT = {
  id: "0195f0b2-0000-7000-8000-000000000103",
  locationCode: "R-01",
  locationName: "버티브 대여처",
  locationType: "LOAN_OUT",
  partner: PARTNER,
};

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const OPERATOR = { ...ME, permissions: ["STOCK_OPERATE"] };

function line(id: string, lineNo: number, product: object, extra: Record<string, unknown> = {}) {
  return {
    id,
    lineNo,
    product,
    quantity: 3,
    movedQuantity: 2,
    settledQuantity: 0,
    remainingQuantity: 3,
    ...extra,
  };
}

function loan(extra: Record<string, unknown> = {}) {
  return {
    id: LOAN,
    loanNo: "LN-20261210-000001",
    direction: "IN",
    partner: PARTNER,
    settlementMethod: "RETURN_ORIGINAL",
    status: "OPEN",
    preCutover: false,
    lines: [line(L1, 1, UPS), line(L2, 2, PDU, { movedQuantity: 1, settledQuantity: 1 })],
    changes: [],
    settlements: [],
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    version: 1,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let current: Record<string, unknown> = loan();
let serial = false;
let urls: URL[] = [];
let sent: { path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product", () => page([UPS2])),
  http.get("*/api/v1/loan/:id", () => ok(current)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: serial && params.id === UPS.id }),
  ),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const types = url.searchParams.getAll("locationType");
    return page([A01, SITE, RENT].filter((l) => types.includes(l.locationType)));
  }),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ id: E1, serialNo: "SN-1", ownerType: "OWN" }]);
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ id: DOC, documentNo: "PO-0001", documentDate: "2026-12-09" }]);
  }),
  http.get("*/api/v1/project/trade-document/:id", () =>
    ok({
      id: DOC,
      documentNo: "PO-0001",
      documentDate: "2026-12-09",
      status: "CONFIRMED",
      partner: PARTNER,
      lines: [
        { id: TL1, lineNo: 1, product: UPS, quantity: 5, remainingQuantity: 5 },
        {
          id: "0195f0b2-0000-7000-8000-0000000000a7",
          lineNo: 2,
          product: PDU,
          quantity: 1,
          remainingQuantity: 1,
        },
      ],
    }),
  ),
  http.get("*/api/v1/inventory/stock-transaction", ({ request }) => {
    urls.push(new URL(request.url));
    return page([]);
  }),
);

function capture(path: string) {
  server.use(
    http.post(path, async ({ request }) => {
      const body = (await request.json()) as { reviewerId?: string };
      sent.push({
        path: new URL(request.url).pathname,
        body,
        key: request.headers.get("Idempotency-Key"),
      });
      return ok(
        body.reviewerId
          ? { settlementIds: [S1], reviewRequestId: S2 }
          : { settlementIds: [S1], transaction: { id: TX } },
        201,
      );
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  current = loan();
  serial = false;
  urls = [];
  sent = [];
});
afterAll(() => server.close());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

type UI = ReturnType<typeof userEvent.setup>;

async function pick(ui: UI, box: HTMLElement, label: string, option: RegExp) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

const SETTLEMENTS = [
  {
    id: S1,
    lineNo: 1,
    product: UPS,
    quantity: 2,
    method: "CONVERT",
    status: "POSTED",
    settledDate: "2026-12-10",
    tradeDocument: { id: DOC, documentNo: "PO-0001", tradeType: "PURCHASE" },
    createdAt: "2026-12-10T01:00:00Z",
    createdBy: { name: "김담당" },
  },
  {
    id: S2,
    lineNo: 2,
    product: PDU,
    quantity: 1,
    method: "CONVERT",
    status: "POSTED",
    settledDate: "2026-12-09",
    transaction: { id: TX, transactionNo: "TX-0009" },
    tradeDocument: { id: DOC, documentNo: "PO-0001", tradeType: "PURCHASE" },
    createdAt: "2026-12-09T01:00:00Z",
  },
];

describe("S-72 대차 문서 상세의 정산", () => {
  it("권한이 없어도 정산 기록과 처리 이력 길을 보지만 정산·정산 취소는 없다", async () => {
    current = loan({ settlementMethod: "CONVERT", settlements: SETTLEMENTS });
    open(`/stock/loans/${LOAN}`);
    const table = await screen.findByRole("table", { name: "정산 기록" });
    expect(within(table).getByRole("link", { name: "TX-0009" })).toHaveAttribute(
      "href",
      `/stock/transactions/${TX}`,
    );
    expect(within(table).getByText("재고 없음")).toBeVisible();
    expect(screen.getByRole("link", { name: "이 대차의 처리 이력 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions?sourceId=${LOAN}`,
    );
    expect(screen.queryByRole("link", { name: /정산$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /정산 취소/ })).not.toBeInTheDocument();
  });

  it("STOCK_OPERATE는 정산을 열고, 재고 없이 한 정산만 사유를 넣어 취소한다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT", settlements: SETTLEMENTS });
    capture("*/api/v1/loan/:id/settlements/:settlementId/cancel");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    expect(
      await screen.findByRole("link", { name: "차입 LN-20261210-000001 정산" }),
    ).toHaveAttribute("href", `/stock/loans/${LOAN}/settle`);
    // 재고가 움직인 정산(TX-0009)은 처리 이력에서 취소한다.
    expect(screen.queryByRole("button", { name: /2번 품목 .* 정산 취소/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "1번 품목 2026-12-10 정산 취소" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/PO-0001의 처리 수량도 줄어듭니다/)).toBeVisible();
    await ui.type(within(dialog).getByLabelText(/사유/), "잘못 전환");
    await ui.click(within(dialog).getByRole("button", { name: "정산 취소" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: `/api/v1/loan/${LOAN}/settlements/${S1}/cancel`,
      body: { reason: "잘못 전환" },
    });
    expect(sent[0]?.key).toBeTruthy();
  });

  it("정산 취소의 응답을 못 받으면 처리 이력이 아닌 대차 상세에서 확인하게 하고, 닫을 때 정산 기록을 다시 읽는다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT", settlements: SETTLEMENTS });
    server.use(
      http.post("*/api/v1/loan/:id/settlements/:settlementId/cancel", () => {
        current = { ...current, settlements: SETTLEMENTS.filter((s) => s.id !== S1) };
        return HttpResponse.error();
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    const button = { name: "1번 품목 2026-12-10 정산 취소" };
    await ui.click(await screen.findByRole("button", button));
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText(/사유/), "잘못 전환");
    await ui.click(within(dialog).getByRole("button", { name: "정산 취소" }));
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 대차 상세에서 반영됐는지/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "대차 상세 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}`,
    );
    expect(within(dialog).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("button", button)).not.toBeInTheDocument());
  });

  it("동급 모델 정산은 승인 대기·반려로 보이고 승인하면 처리된다고 알린다", async () => {
    current = loan({
      settlementMethod: "IN_KIND",
      settlements: [
        {
          id: S1,
          lineNo: 1,
          product: UPS2,
          quantity: 1,
          method: "IN_KIND",
          status: "PENDING_APPROVAL",
          settledDate: "2026-12-10",
          createdAt: "2026-12-10T01:00:00Z",
        },
        {
          id: S2,
          lineNo: 1,
          product: UPS2,
          quantity: 1,
          method: "IN_KIND",
          status: "REJECTED",
          cancelReason: "모델 다름",
          settledDate: "2026-12-09",
          createdAt: "2026-12-09T01:00:00Z",
        },
      ],
    });
    open(`/stock/loans/${LOAN}`);
    const table = await screen.findByRole("table", { name: "정산 기록" });
    expect(within(table).getAllByText(/0789 UPS 신형 \(동급 모델\)/)).toHaveLength(2);
    expect(within(table).getByText("승인하면 처리")).toBeVisible();
    expect(within(table).getByText("승인 대기")).toBeVisible();
    expect(within(table).getByText(/모델 다름/)).toBeVisible();
    expect(within(table).queryByText("재고 없음")).not.toBeInTheDocument();
    // 품목 표의 정산 칸에 승인 대기 수량을 함께 보인다(반려는 세지 않는다).
    const lines = screen.getByRole("table", { name: "품목" });
    expect(within(lines).getByText(/0 · 승인 대기 1/)).toBeVisible();
  });

  it("정산할 수량이 없으면 정산 버튼이 없고 화면도 막는다", async () => {
    me = OPERATOR;
    current = loan({ lines: [line(L1, 1, UPS, { movedQuantity: 1, settledQuantity: 1 })] });
    const router = open(`/stock/loans/${LOAN}`);
    await screen.findByRole("table", { name: "품목" });
    expect(screen.queryByRole("link", { name: /정산$/ })).not.toBeInTheDocument();
    await router.navigate(`/stock/loans/${LOAN}/settle`);
    expect(await screen.findByText("받은 것 중 정산하지 않은 수량이 없습니다.")).toBeVisible();
  });
});

describe("S-72-settle 대차 정산", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open(`/stock/loans/${LOAN}/settle`);
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("원물 반환 차입은 고객사 현장에서 정상 재고로 돌려주고 대차 상세로 간다", async () => {
    me = OPERATOR;
    capture("*/api/v1/loan/:id/settle");
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    // 2번 품목은 받은 만큼 정산했다.
    expect(within(form).queryByRole("group", { name: "2번 품목" })).not.toBeInTheDocument();
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await pick(ui, ups, "나가는 위치", /S-01/);
    expect(within(ups).queryByRole("combobox", { name: "상태" })).not.toBeInTheDocument();
    await ui.type(within(ups).getByLabelText("정산 수량"), "3");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(await within(ups).findByText("정산할 수 있는 수량(2)보다 많습니다")).toBeVisible();
    expect(sent).toHaveLength(0);

    await ui.clear(within(ups).getByLabelText("정산 수량"));
    await ui.type(within(ups).getByLabelText("정산 수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
    expect(
      await screen.findByText("차입 LN-20261210-000001 정산 처리를 마쳤습니다"),
    ).toBeInTheDocument();
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.body).toMatchObject({
      lines: [
        { loanLineId: L1, quantity: 2, fromLocationId: SITE.id, stockCondition: "AVAILABLE" },
      ],
    });
    expect((sent[0]?.body as { tradeDocumentId?: string }).tradeDocumentId).toBeUndefined();
  });

  it("정산의 응답을 못 받으면 재고가 움직이는 정산은 처리 이력에서 확인하게 한다", async () => {
    me = OPERATOR;
    server.use(http.post("*/api/v1/loan/:id/settle", () => HttpResponse.error()));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await pick(ui, ups, "나가는 위치", /S-01/);
    await ui.type(within(ups).getByLabelText("정산 수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(
      await within(form).findByRole("link", { name: "처리 이력 새 탭으로 열기" }),
    ).toBeInTheDocument();
    expect(within(form).queryByRole("link", { name: /대차 상세/ })).not.toBeInTheDocument();
  });

  it("재고 없이 수량만 바꾸는 전환은 응답을 못 받으면 대차 상세에서 확인하게 한다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT" });
    server.use(http.post("*/api/v1/loan/:id/settle", () => HttpResponse.error()));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("정산 수량"), "2");
    await pick(ui, form, "발주서", /PO-0001/);
    expect(await within(ups).findByDisplayValue("1번 · 잔량 5")).toBeVisible();
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(
      await within(form).findByText(/처리됐는지 알 수 없습니다\. 대차 상세에서 반영됐는지/),
    ).toBeInTheDocument();
    expect(within(form).getByRole("link", { name: "대차 상세 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}`,
    );
    expect(within(form).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
  });

  it("승인을 기다리는 동급 모델 정산도 응답을 못 받으면 대차 상세에서 확인하게 한다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "IN_KIND" });
    server.use(http.post("*/api/v1/loan/:id/settle", () => HttpResponse.error()));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await pick(ui, ups, "동급 모델 (보내는 제품)", /0789/);
    await pick(ui, ups, "나가는 위치", /A-01/);
    await pick(ui, ups, "장비", /SN-1/);
    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "승인 요청" }));
    expect(
      await within(form).findByRole("link", { name: "대차 상세 새 탭으로 열기" }),
    ).toBeInTheDocument();
    expect(within(form).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
  });

  it("넣던 수량이 있으면 떠나기 전에 묻고, 지우면 묻지 않는다", async () => {
    me = OPERATOR;
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    await ui.type(within(form).getByLabelText("정산 수량"), "1");
    await ui.click(within(form).getByRole("link", { name: "취소" }));
    await ui.click(await screen.findByRole("button", { name: "계속 입력" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await ui.clear(within(form).getByLabelText("정산 수량"));
    await ui.click(within(form).getByRole("link", { name: "취소" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
  });

  it("매입 전환은 그 업체의 확정 발주서를 고르고, 재고에 없으면 수량만 전환한다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT" });
    capture("*/api/v1/loan/:id/settle");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    // 거래 문서 만들기는 DOCUMENT_MANAGE의 일이라 링크 대신 누구에게 부탁할지 적는다(U4-13).
    expect(within(form).queryByRole("link", { name: "거래 문서를 먼저 만듭니다" })).toBeNull();
    expect(
      within(form).getByText("거래 문서 관리 권한자에게 거래 문서를 먼저 만들어 달라고 요청합니다"),
    ).toBeVisible();
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("정산 수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(await within(form).findByText("발주서를 골라 주세요")).toBeVisible();

    await pick(ui, form, "발주서", /PO-0001/);
    // 고른 문서의 이름으로 다시 검색하지 않는다(다시 열면 다른 문서도 보인다). 검색은 입력이 0.3초 멈춘 뒤에 나간다.
    await new Promise((r) => setTimeout(r, 400));
    expect(urls.filter((u) => u.searchParams.has("documentNo"))).toHaveLength(0);
    const query = urls.find((u) => u.pathname.endsWith("/project/trade-document"));
    expect(query?.searchParams.getAll("tradeType")).toEqual(["PURCHASE"]);
    expect(query?.searchParams.get("partnerId")).toBe(PARTNER.id);
    expect(query?.searchParams.getAll("status")).toEqual(["CONFIRMED"]);
    // 같은 제품 품목이 하나뿐이면 그 품목으로 정한다.
    expect(await within(ups).findByDisplayValue("1번 · 잔량 5")).toBeVisible();
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({
      tradeDocumentId: DOC,
      lines: [{ loanLineId: L1, quantity: 2, tradeLineId: TL1 }],
    });
    expect((sent[0]?.body as { lines: object[] }).lines[0]).not.toHaveProperty("fromLocationId");
  });

  it("DOCUMENT_MANAGE가 있으면 거래 문서 만들기로 가는 링크를 둔다", async () => {
    me = { ...ME, permissions: ["STOCK_OPERATE", "DOCUMENT_MANAGE"] };
    current = loan({ settlementMethod: "CONVERT" });
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    expect(
      within(form).getByRole("link", { name: "이 대차의 품목으로 거래 문서를 만듭니다" }),
    ).toHaveAttribute("href", `/trade-documents/new?loanId=${LOAN}`);
    expect(within(form).queryByText(/거래 문서 관리 권한자에게/)).toBeNull();
  });

  it("입고·납품한 문서는 고르기에서 빼고, 만들고 돌아온 확정 문서는 골라 둔다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT" });
    open(`/stock/loans/${LOAN}/settle?tradeDocumentId=${DOC}`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: "발주서" })).toHaveValue(
        "PO-0001 · 2026-12-09",
      ),
    );
    const list = urls.filter((u) => u.pathname.endsWith("/project/trade-document"));
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((u) => u.searchParams.get("fulfilled") === "false")).toBe(true);
  });

  it("이미 전환한 문서가 있으면 그 문서로만 전환한다", async () => {
    me = OPERATOR;
    current = loan({
      settlementMethod: "CONVERT",
      convertedTradeDocument: { id: DOC, documentNo: "PO-0001", tradeType: "PURCHASE" },
    });
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    expect(within(form).getByRole("link", { name: "PO-0001" })).toBeVisible();
    expect(within(form).queryByRole("combobox", { name: "발주서" })).not.toBeInTheDocument();
  });

  it("차입 상환은 동급 모델을 고르면 승인자를 골라 승인 요청한다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "IN_KIND" });
    capture("*/api/v1/loan/:id/settle");
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await pick(ui, ups, "동급 모델 (보내는 제품)", /0789/);
    await pick(ui, ups, "나가는 위치", /A-01/);
    // 보내는 제품이 시리얼 제품이라 그 제품의 장비를 고른다.
    await pick(ui, ups, "장비", /SN-1/);
    const equipment = urls.findLast((u) => u.pathname.endsWith("/equipment"));
    expect(equipment?.searchParams.get("productId")).toBe(UPS2.id);
    expect(within(form).getByText(/이 정산 전체를 승인 요청합니다/)).toBeVisible();
    await ui.click(within(form).getByRole("button", { name: "승인 요청" }));
    expect(await within(form).findByText("승인자를 골라 주세요")).toBeVisible();
    expect(sent).toHaveLength(0);

    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "승인 요청" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
    expect(
      await screen.findByText("차입 LN-20261210-000001 정산 승인을 요청했습니다"),
    ).toBeInTheDocument();
    expect(sent[0]?.body).toMatchObject({
      reviewerId: APPROVERS[1]!.id,
      lines: [
        {
          loanLineId: L1,
          quantity: 1,
          fromLocationId: A01.id,
          equipmentIds: [E1],
          settledProductId: UPS2.id,
        },
      ],
    });
  });

  it("대여 현물 회수는 받는 동급 모델이 시리얼 제품이면 받은 시리얼을 넣는다", async () => {
    me = OPERATOR;
    current = loan({ direction: "OUT", settlementMethod: "IN_KIND" });
    open(`/stock/loans/${LOAN}/settle`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    expect(within(ups).queryByLabelText(/받은 시리얼/)).not.toBeInTheDocument();
    await pick(ui, ups, "동급 모델 (받는 제품)", /0789/);
    expect(within(ups).getByLabelText(/받은 시리얼/)).toBeVisible();
    // 내보낸 것은 대차 품목의 제품(시리얼 아님)이라 수량으로 넣는다.
    const quantity = within(ups).getByLabelText("정산 수량");
    expect(quantity).toBeVisible();
    // 시리얼만 넣은 품목을 말없이 빼지 않는다.
    await ui.type(within(ups).getByLabelText(/받은 시리얼/), "NEW-1");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(quantity).toBeInvalid();
    expect(quantity).toHaveAccessibleDescription(
      "시리얼만 넣었습니다. 수량을 넣거나 시리얼을 지워 주세요",
    );
  });

  it("승인 대기 중인 동급 모델 정산이 있으면 그 수량을 빼고 같은 모델만 정산한다", async () => {
    me = OPERATOR;
    current = loan({
      settlementMethod: "IN_KIND",
      settlements: [
        {
          id: S1,
          lineNo: 1,
          product: UPS2,
          quantity: 1,
          method: "IN_KIND",
          status: "PENDING_APPROVAL",
          settledDate: "2026-12-10",
          createdAt: "2026-12-10T01:00:00Z",
        },
      ],
    });
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    expect(within(ups).getByText(/승인 대기 1/)).toBeVisible();
    expect(within(form).getByText(/승인 대기 중인 동급 모델 정산이 있어/)).toBeVisible();
    expect(within(ups).queryByRole("combobox", { name: /동급 모델/ })).not.toBeInTheDocument();
  });

  it("동급 모델을 고른 뒤 다른 정산이 승인 대기가 되면 비울 수 있고, 현물이 아니게 바뀌면 동급 모델로 보내지 않는다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "IN_KIND" });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    await pick(ui, ups, "동급 모델 (보내는 제품)", /0789/);
    const reread = (extra: Record<string, unknown>) => {
      current = loan(extra);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    };

    reread({
      settlementMethod: "IN_KIND",
      settlements: [{ id: S1, lineNo: 1, quantity: 1, status: "PENDING_APPROVAL" }],
    });
    expect(await within(form).findByText(/승인 대기 중인 동급 모델 정산이 있어/)).toBeVisible();
    const box = within(ups).getByRole("combobox", { name: "동급 모델 (보내는 제품)" });
    expect(box).toHaveValue("0789 UPS 신형");

    reread({ settlementMethod: "RETURN_ORIGINAL" });
    expect(await within(form).findByText(/그 업체에 돌려줍니다/)).toBeVisible();
    await ui.type(within(ups).getByLabelText("정산 수량"), "1");
    expect(within(form).getByRole("button", { name: "정산" })).toBeVisible();
    focusManager.setFocused(undefined);
  });

  it("대여 현물 회수는 대여 중인 장비를 고르고 받은 시리얼을 받을 위치로 넣는다", async () => {
    me = OPERATOR;
    serial = true;
    current = loan({ direction: "OUT", settlementMethod: "IN_KIND" });
    capture("*/api/v1/loan/:id/settle");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settle`);
    const form = await screen.findByRole("form", { name: "대차 정산" });
    await pick(ui, form, "받을 위치", /A-01/);
    const ups = within(form).getByRole("group", { name: "1번 품목" });
    const serials = within(ups).getByLabelText(/받은 시리얼/);
    await ui.type(serials, "NEW-1");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    // 위치를 골라야 장비 칸이 열리므로 위치 칸으로 간다.
    expect(within(ups).getByText(/대여처 위치와 장비를 고르거나/)).toBeInTheDocument();
    await waitFor(() =>
      expect(within(ups).getByRole("combobox", { name: /대여처 위치/ })).toHaveFocus(),
    );
    await pick(ui, ups, "대여처 위치", /R-01/);
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(
      within(ups).getByText("시리얼만 넣었습니다. 장비를 고르거나 시리얼을 지워 주세요"),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await ui.clear(serials);
    expect(
      urls.some(
        (u) =>
          u.searchParams.get("partnerId") === PARTNER.id &&
          u.searchParams.getAll("locationType").join() === "LOAN_OUT",
      ),
    ).toBe(true);
    await pick(ui, ups, "장비", /SN-1/);
    const equipment = urls.find((u) => u.pathname.endsWith("/equipment"));
    expect(equipment?.searchParams.getAll("status")).toEqual(["LOANED_OUT"]);
    expect(equipment?.searchParams.getAll("loanLineId")).toEqual([L1, L2]);
    await ui.type(serials, "NEW-1{Enter}NEW-2");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    expect(within(ups).getByText(/시리얼이 수량보다 많습니다/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await ui.clear(serials);
    await ui.type(serials, "NEW-1");
    await ui.click(within(form).getByRole("button", { name: "정산" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({
      lines: [
        {
          loanLineId: L1,
          quantity: 1,
          fromLocationId: RENT.id,
          toLocationId: A01.id,
          equipmentIds: [E1],
          serialNos: ["NEW-1"],
        },
      ],
    });
  });
});
