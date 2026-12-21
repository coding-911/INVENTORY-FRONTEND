import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

// S-48 처리 이력 묶음 보기의 취소 표시와 S-49 처리 상세의 관련 문서 링크 (U5-11).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const FULL = "0195f0b2-0000-7000-8000-0000000000a1";
const PART = "0195f0b2-0000-7000-8000-0000000000a2";
const PLAIN = "0195f0b2-0000-7000-8000-0000000000a3";
const REV1 = "0195f0b2-0000-7000-8000-0000000000r1";
const REV2 = "0195f0b2-0000-7000-8000-0000000000r2";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
// 정정: 원래 처리(FIXED)의 줄을 REV3이 모두 취소하고 REDONE으로 다시 기록했다.
const FIXED = "0195f0b2-0000-7000-8000-0000000000a4";
const REV3 = "0195f0b2-0000-7000-8000-0000000000r3";
const REDONE = "0195f0b2-0000-7000-8000-0000000000a5";
const CORRECTED_BY = { transactionId: REDONE, transactionNo: "ST-9" };

const tx = (id: string, no: string, reversedBy: { transactionId: string; lineNo: number }[]) => ({
  id,
  transactionNo: no,
  transactionType: "ISSUE",
  businessDate: "2026-12-01",
  status: "POSTED",
  source: { type: "TRADE_DOCUMENT", id: DOC },
  createdBy: { id: ME.id, name: "박창고" },
  createdAt: "2026-12-01T01:00:00Z",
  reversedBy,
});
const line = (lineNo: number) => ({
  id: `0195f0b2-0000-7000-8000-00000000010${lineNo}`,
  lineNo,
  itemCodeSnapshot: "01230850",
  productNameSnapshot: "UPS 3kVA",
  location: { id: "0195f0b2-0000-7000-8000-0000000000c1", locationCode: "A-01" },
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantityDelta: -1,
});
const TXS = {
  [FULL]: tx(FULL, "ST-1", [
    { transactionId: REV1, lineNo: 1 },
    { transactionId: REV1, lineNo: 2 },
  ]),
  [PART]: tx(PART, "ST-2", [{ transactionId: REV2, lineNo: 1 }]),
  [PLAIN]: tx(PLAIN, "ST-3", []),
  [FIXED]: {
    ...tx(FIXED, "ST-4", [
      { transactionId: REV3, lineNo: 1 },
      { transactionId: REV3, lineNo: 2 },
    ]),
    correctedBy: CORRECTED_BY,
  },
};
/** 목록에는 없고 상세로만 여는 묶음. */
const DETAIL_ONLY = {
  [REV3]: {
    ...tx(REV3, "ST-8", []),
    transactionType: "REVERSAL",
    relatedTransactionId: FIXED,
    correctedBy: CORRECTED_BY,
  },
  [REDONE]: { ...tx(REDONE, "ST-9", []), relatedTransactionId: FIXED },
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let detailCalls: string[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/inventory/stock-transaction", () =>
    ok({ items: Object.values(TXS), page: 1, size: 50, totalCount: 4 }),
  ),
  http.get("*/api/v1/inventory/stock-transaction/line", () =>
    ok({
      items: [
        {
          transaction: TXS[FIXED],
          line: line(1),
          reversedByTransactionId: REV3,
          correctedByTransactionId: REDONE,
        },
        { transaction: TXS[FULL], line: line(2), reversedByTransactionId: REV1 },
      ],
      page: 1,
      size: 50,
      totalCount: 2,
    }),
  ),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) => {
    const id = params.id as string;
    detailCalls.push(id);
    const found = { ...TXS, ...DETAIL_ONLY }[id as keyof typeof TXS];
    return ok({ ...found, lines: [line(1), line(2)] });
  }),
  http.get("*/api/v1/project/trade-document/:id", () =>
    ok({
      id: DOC,
      documentNo: "SO-20261201-001",
      tradeType: "SALES",
      status: "CONFIRMED",
      lines: [],
    }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  detailCalls = [];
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

describe("S-48 처리 이력 묶음 보기 (U5-11)", () => {
  it("줄 전부를 취소했으면 '취소됨', 일부면 '일부 취소'이고 취소 처리로 간다", async () => {
    open("/stock/transactions");
    const table = await screen.findByRole("table", { name: "처리 묶음 목록" });
    const row = (no: string) =>
      within(table).getByRole("link", { name: no }).closest("tr") as HTMLElement;

    await waitFor(() => expect(within(row("ST-1")).getByText("취소됨")).toBeInTheDocument());
    expect(within(row("ST-1")).getByRole("link", { name: "취소 처리" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REV1}`,
    );
    await waitFor(() => expect(within(row("ST-2")).getByText("일부 취소")).toBeInTheDocument());
    expect(within(row("ST-2")).getByRole("link", { name: "취소 처리" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REV2}`,
    );
    // 취소가 없는 묶음은 상세를 읽지 않는다.
    expect(within(row("ST-3")).queryByText(/취소/)).not.toBeInTheDocument();
    // 정정된 묶음은 "취소됨"이 아니라 "정정됨"이고 정정한 처리로 간다(줄 수를 읽지 않는다).
    expect(within(row("ST-4")).getByText("정정됨")).toBeInTheDocument();
    expect(within(row("ST-4")).queryByText(/취소/)).not.toBeInTheDocument();
    expect(
      within(row("ST-4")).getByRole("link", { name: "정정한 처리 ST-9 보기" }),
    ).toHaveAttribute("href", `/stock/transactions/${REDONE}`);
    expect(detailCalls.sort()).toEqual([FULL, PART].sort());
  });

  it("줄 보기에서 정정으로 취소된 줄은 '정정됨'으로 정정한 처리에, 그냥 취소한 줄은 '취소됨'으로 취소 처리에 간다", async () => {
    open("/stock/transactions?view=line");
    const table = await screen.findByRole("table", { name: "처리 줄 목록" });
    expect(await within(table).findByRole("link", { name: "정정됨" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REDONE}`,
    );
    expect(within(table).getByRole("link", { name: "취소됨" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REV1}`,
    );
  });
});

describe("S-49 처리 상세 (U5-11)", () => {
  it("관련 거래 문서 링크 글자는 문서 번호다", async () => {
    open(`/stock/transactions/${PLAIN}`);
    expect(await screen.findByRole("link", { name: "SO-20261201-001" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(screen.queryByRole("link", { name: "거래 문서 보기" })).not.toBeInTheDocument();
    expect(screen.queryByText("정정됨")).not.toBeInTheDocument();
  });

  it("정정된 처리는 머리에 '정정됨'을 붙이고 정정한 처리로 가는 링크를 둔다", async () => {
    open(`/stock/transactions/${FIXED}`);
    expect(await screen.findByRole("link", { name: "정정한 처리 ST-9 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REDONE}`,
    );
    const head = screen.getByRole("heading", { level: 1 }).parentElement as HTMLElement;
    expect(within(head).getByText("정정됨")).toBeInTheDocument();
  });

  it("정정 때 생긴 취소 처리는 취소한 원래 처리와 정정한 처리 둘 다로 간다", async () => {
    open(`/stock/transactions/${REV3}`);
    expect(await screen.findByRole("link", { name: "취소한 원래 처리 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${FIXED}`,
    );
    expect(screen.getByRole("link", { name: "정정한 처리 ST-9 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${REDONE}`,
    );
    expect(screen.queryByText("정정됨")).not.toBeInTheDocument();
  });

  it("정정으로 다시 기록한 처리는 정정 전 처리로 간다", async () => {
    open(`/stock/transactions/${REDONE}`);
    expect(await screen.findByRole("link", { name: "정정 전 처리 보기" })).toHaveAttribute(
      "href",
      `/stock/transactions/${FIXED}`,
    );
    expect(screen.queryByRole("link", { name: /정정한 처리/ })).not.toBeInTheDocument();
  });
});
