import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

// S-34 거래 문서 상세의 화면 머리(U5-5), 수량|금액 보기(U5-6), 처리 기록·첨부(U5-7)와 S-33 구분·경로 뜻(U5-8).

const PJ = "0195f0b2-0000-7000-8000-0000000000b1";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const T1 = "0195f0b2-0000-7000-8000-0000000000a1";
const T2 = "0195f0b2-0000-7000-8000-0000000000a2";
const DLV = "0195f0b2-0000-7000-8000-0000000000a3";
const SUPPLIER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000f1",
  itemCode: "0123",
  productName: "UPS",
  unit: "EA",
};
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

function line(id: string, lineNo: number, product: object, extra: Record<string, unknown> = {}) {
  return {
    id,
    lineNo,
    product,
    quantity: 10,
    openingFulfilledQuantity: 0,
    fulfilledQuantity: 0,
    closedQuantity: 0,
    remainingQuantity: 10,
    route: "WAREHOUSE",
    note: "",
    version: 0,
    ...extra,
  };
}

function document(extra: Record<string, unknown> = {}) {
  return {
    id: DOC,
    project: { id: PJ, projectCode: "P-2026-000001", projectName: "서울 데이터센터" },
    tradeType: "PURCHASE",
    partner: SUPPLIER,
    documentNo: "PO-1",
    documentDate: "2026-12-01",
    status: "CONFIRMED",
    note: "",
    lines: [line(L1, 1, UPS), line(L2, 2, PDU)],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 5,
    ...extra,
  };
}

const PRICES = {
  documentId: DOC,
  totalAmountKrw: "1500000.00",
  missingCount: 1,
  lines: [
    {
      tradeLineId: L1,
      lineNo: 1,
      unitPrice: "150000.0000",
      currency: "KRW",
      unitPriceKrw: "150000.0000",
      amountKrw: "1500000.00",
      attributionBasis: "DOCUMENT_DATE",
      attributionPeriod: "2026-12",
      locked: false,
      version: 0,
    },
    { tradeLineId: L2, lineNo: 2 },
  ],
};

function transaction(id: string, no: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    transactionNo: no,
    transactionType: "RECEIPT",
    businessDate: "2026-12-02",
    sourceType: "TRADE_DOCUMENT",
    sourceId: DOC,
    createdBy: { id: ME.id, name: "박창고" },
    createdAt: "2026-12-02T01:00:00Z",
    reversedBy: [],
    ...extra,
  };
}

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 5, totalCount });

let me: Record<string, unknown> = ME;
let current: Record<string, unknown> = document();
let transactions: { items: unknown[]; total?: number } = { items: [] };
let deliveryUrls: URL[] = [];
let deliveries: unknown[] = [];

const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document/:id", () => ok(current)),
  http.get("*/api/v1/cost/trade-document/:id/line-price", () => ok(PRICES)),
  http.get("*/api/v1/inventory/stock-transaction", () =>
    page(transactions.items, transactions.total),
  ),
  http.get("*/api/v1/delivery", ({ request }) => {
    deliveryUrls.push(new URL(request.url));
    return page(deliveries);
  }),
  periodClosingHandler,
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  current = document();
  transactions = { items: [] };
  deliveryUrls = [];
  deliveries = [];
  vi.restoreAllMocks();
});
afterAll(() => server.close());

function open(path = `/trade-documents/${DOC}`) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const ALL = ["DOCUMENT_MANAGE", "STOCK_OPERATE", "AUDIT_VIEW", "COST_VIEW"];
const isContained = (el: HTMLElement) => el.classList.contains("MuiButton-contained");

describe("S-34 화면 머리", () => {
  it("작성 중 문서의 주 동작은 확정 하나이고, 삭제는 더 보기 맨 아래에 있다", async () => {
    me = { ...ME, permissions: ALL };
    current = document({ status: "DRAFT" });
    const ui = userEvent.setup();
    open();
    const confirm = await screen.findByRole("button", { name: "발주서 PO-1 확정" });
    expect(isContained(confirm)).toBe(true);
    expect(isContained(screen.getByRole("link", { name: "발주서 PO-1 수정" }))).toBe(false);
    expect(screen.queryByRole("link", { name: "발주서 PO-1 입고" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["매출서로 복사", "매입·매출 비교", "변경 이력", "삭제"]);
  });

  it("확정한 발주서의 주 동작은 입고, 문서 취소·삭제는 더 보기에 있다", async () => {
    me = { ...ME, permissions: ALL };
    const ui = userEvent.setup();
    open();
    const receipt = await screen.findByRole("link", { name: "발주서 PO-1 입고" });
    expect(isContained(receipt)).toBe(true);
    expect(receipt).toHaveAttribute("href", `/stock/receipt?documentId=${DOC}`);
    expect(screen.queryByRole("button", { name: "발주서 PO-1 확정" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["매출서로 복사", "매입·매출 비교", "변경 이력", "문서 취소", "삭제"]);
  });

  it("직납만 남은 매출서는 현장 직납이 주 동작이다", async () => {
    me = { ...ME, permissions: ALL };
    current = document({
      tradeType: "SALES",
      documentNo: "SO-1",
      lines: [line(L1, 1, UPS, { route: "DIRECT" })],
    });
    open();
    const direct = await screen.findByRole("link", { name: "매출서 SO-1 현장 직납" });
    expect(isContained(direct)).toBe(true);
    expect(screen.queryByRole("link", { name: "매출서 SO-1 출고" })).not.toBeInTheDocument();
  });

  it("거래처와 품목의 제품은 그 상세로 간다", async () => {
    open();
    expect(await screen.findByRole("link", { name: "버티브코리아" })).toHaveAttribute(
      "href",
      `/partners/${SUPPLIER.id}`,
    );
    const lines = screen.getByRole("table", { name: "품목" });
    expect(within(lines).getByRole("link", { name: "0123 UPS" })).toHaveAttribute(
      "href",
      `/products/${UPS.id}`,
    );
  });

  // 노트북 폭(1280)에서 잔량 마감이 가로로 밀리지 않게: 버튼은 잔량 바로 뒤, 긴 제품·마감 사유·메모는 줄인다.
  it("잔량 마감은 잔량 바로 뒤에 있고, 긴 글자 칸은 줄여 마우스로 전체를 보인다", async () => {
    me = { ...ME, permissions: ["CLOSING"] };
    const long = "아주 긴 메모 ".repeat(20).trim();
    current = document({ lines: [line(L1, 1, UPS, { note: long }), line(L2, 2, PDU)] });
    open();
    const lines = await screen.findByRole("table", { name: "품목" });
    expect(
      within(lines)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual([
      "번호",
      "제품",
      "경로",
      "수량",
      "기준일 이전 처리",
      "처리",
      "마감",
      "잔량",
      "동작",
      "마감 사유",
      "메모",
    ]);
    const cells = within(within(lines).getAllByRole("row")[1]!).getAllByRole("cell");
    // 수량 칸은 제품 단위를 붙인다. 단위가 없는 제품은 숫자만.
    expect(cells[3]).toHaveTextContent(/^10 EA$/);
    expect(cells[7]).toHaveTextContent(/^10 EA$/);
    expect(within(within(lines).getAllByRole("row")[2]!).getAllByRole("cell")[3]).toHaveTextContent(
      /^10$/,
    );
    expect(
      within(cells[8]!).getByRole("button", { name: "발주서 PO-1 1번 품목 잔량 마감" }),
    ).toBeInTheDocument();
    // 제품은 줄이지 않고 줄을 바꿔 다 보인다(터치 화면에서는 마우스를 올려 볼 수 없다).
    expect(cells[1]).not.toHaveAttribute("title");
    expect(cells[1]).toHaveStyle({ maxWidth: "180px", whiteSpace: "normal" });
    expect(within(lines).getByRole("columnheader", { name: "기준일 이전 처리" })).toHaveStyle({
      whiteSpace: "normal",
      maxWidth: "80px",
    });
    expect(cells[10]).toHaveAttribute("title", long);
    expect(cells[10]).toHaveStyle({ maxWidth: "200px", textOverflow: "ellipsis" });
  });
});

describe("S-34 수량 | 금액 보기", () => {
  it("COST_VIEW가 없으면 보기 전환이 없고 단가를 부르지 않는다", async () => {
    open(`/trade-documents/${DOC}?view=amount`);
    expect(await screen.findByRole("table", { name: "품목" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "품목 보기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "품목 단가" })).not.toBeInTheDocument();
  });

  it("금액을 고르면 주소에 담고 같은 자리에 품목 단가 표를 보인다", async () => {
    me = { ...ME, permissions: ["COST_VIEW"] };
    const ui = userEvent.setup();
    const router = open();
    await screen.findByRole("table", { name: "품목" });
    await ui.click(screen.getByRole("button", { name: "금액" }));
    expect(router.state.location.search).toBe("?view=amount");
    const prices = await screen.findByRole("table", { name: "품목 단가" });
    expect(within(prices).getAllByRole("row")[1]).toHaveTextContent("150,000 KRW");
    expect(screen.queryByRole("table", { name: "품목" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "수량" }));
    expect(await screen.findByRole("table", { name: "품목" })).toBeInTheDocument();
  });

  it("#price-{품목} 주소로 열면 금액 보기에서 그 줄로 스크롤해 강조한다", async () => {
    me = { ...ME, permissions: ["COST_VIEW"] };
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    open(`/trade-documents/${DOC}#price-${L2}`);
    const prices = await screen.findByRole("table", { name: "품목 단가" });
    const row = within(prices).getAllByRole("row")[2]!;
    expect(row).toHaveAttribute("id", `price-${L2}`);
    expect(row).toHaveClass("Mui-selected");
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect(scroll.mock.contexts[0]).toBe(row);
  });
});

describe("S-34 처리 기록", () => {
  it("이 문서로 한 재고 처리를 최근 5건 보이고, 취소된 처리와 모두 보기로 간다", async () => {
    transactions = {
      items: [
        transaction(T1, "ST-2026-000001", { reversedBy: [{ transactionId: T2, lineNo: 1 }] }),
      ],
      total: 7,
    };
    open();
    const section = await screen.findByRole("region", { name: "처리 기록" });
    const table = await within(section).findByRole("table", { name: "재고 처리" });
    const row = within(table).getAllByRole("row")[1]!;
    expect(row).toHaveTextContent("ST-2026-000001입고2026-12-02박창고취소됨");
    expect(within(row).getByRole("link", { name: "ST-2026-000001" })).toHaveAttribute(
      "href",
      `/stock/transactions/${T1}`,
    );
    expect(within(row).getByRole("link", { name: "취소 처리" })).toHaveAttribute(
      "href",
      `/stock/transactions/${T2}`,
    );
    expect(within(section).getByRole("link", { name: "재고 처리 모두 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions?sourceId=${DOC}`,
    );
    // 매출서가 아니고 직납 품목도 없으면 납품 칸이 없다.
    expect(deliveryUrls).toHaveLength(0);
  });

  it("매출서는 납품 회차를, 직납 품목이 있는 발주서는 직납 회차를 본다", async () => {
    deliveries = [
      {
        id: DLV,
        deliveryNo: "DL-2026-000001",
        deliveryDate: "2026-12-03",
        route: "DIRECT",
        status: "POSTED",
        customer: { id: "0195f0b2-0000-7000-8000-0000000000e1", partnerName: "한빛전자" },
        lines: [{ quantity: 2 }],
      },
    ];
    current = document({ lines: [line(L1, 1, UPS, { route: "DIRECT" })] });
    open();
    const table = await screen.findByRole("table", { name: "현장 직납" });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
      "DL-2026-0000012026-12-03현장 직납한빛전자2",
    );
    expect(deliveryUrls[0]!.searchParams.get("purchaseDocumentId")).toBe(DOC);
    expect(deliveryUrls[0]!.searchParams.get("size")).toBe("5");
  });

  it("매출서는 그 문서의 납품 회차를 부른다", async () => {
    current = document({ tradeType: "SALES", documentNo: "SO-1" });
    open();
    expect(await screen.findByText("납품한 회차가 없습니다.")).toBeInTheDocument();
    expect(deliveryUrls[0]!.searchParams.get("salesDocumentId")).toBe(DOC);
  });

  it("작성 중 문서는 처리 기록이 없다", async () => {
    current = document({ status: "DRAFT" });
    open();
    await screen.findByRole("table", { name: "품목" });
    expect(screen.queryByRole("region", { name: "처리 기록" })).not.toBeInTheDocument();
  });
});

describe("S-33 구분·경로의 뜻", () => {
  it("구분과 경로를 고를 때 뜻을 함께 보이고, 구분은 등록한 뒤 바꿀 수 없다고 적는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    server.use(
      http.get("*/api/v1/partner", () => page([])),
      http.get("*/api/v1/product", () => page([])),
      http.get("*/api/v1/project", () => page([])),
    );
    const ui = userEvent.setup();
    open("/trade-documents/new");
    const type = await screen.findByRole("combobox", { name: "구분" });
    expect(screen.getByText("등록한 뒤에는 바꿀 수 없습니다")).toBeInTheDocument();
    await ui.click(type);
    const preOrder = await screen.findByRole("option", { name: "선발주" });
    expect(preOrder).toHaveAccessibleDescription(/.+/);
    await ui.keyboard("{Escape}");
    await ui.click(screen.getByRole("combobox", { name: "경로" }));
    expect(await screen.findByRole("option", { name: "현장 직납" })).toHaveAccessibleDescription(
      /공급사/,
    );
  });
});
