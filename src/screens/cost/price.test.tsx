import { onlineManager, QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { periodClosingKeys } from "../../api/invalidation";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler, serverMessage } from "../../test-handlers";
import { formatAmount } from "./prices";

const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const E1 = "0195f0b2-0000-7000-8000-0000000000b1";
const E2 = "0195f0b2-0000-7000-8000-0000000000b2";
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김단가",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};

function document(extra: Record<string, unknown> = {}) {
  const line = (id: string, lineNo: number, product: object, quantity: number) => ({
    id,
    lineNo,
    product,
    quantity,
    openingFulfilledQuantity: 0,
    fulfilledQuantity: 0,
    closedQuantity: 0,
    remainingQuantity: quantity,
    route: "WAREHOUSE",
    version: 0,
  });
  return {
    id: DOC,
    project: {
      id: "0195f0b2-0000-7000-8000-0000000000a1",
      projectCode: "P-1",
      projectName: "센터",
    },
    tradeType: "PURCHASE",
    partner: { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" },
    documentNo: "PO-1",
    documentDate: "2026-12-01",
    status: "CONFIRMED",
    lines: [line(L1, 1, UPS, 3), line(L2, 2, PDU, 1)],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 5,
    ...extra,
  };
}

const PRICED = {
  tradeLineId: L1,
  lineNo: 1,
  unitPrice: "1500000.0000",
  currency: "KRW",
  exchangeRate: "1.000000",
  unitPriceKrw: "1500000.0000",
  amountKrw: "4500000.00",
  taxType: "TAXABLE",
  attributionBasis: "DOCUMENT_DATE",
  attributionPeriod: "2026-12",
  locked: false,
  version: 2,
};

function prices(extra: Record<string, unknown> = {}, line1: Record<string, unknown> = {}) {
  return {
    documentId: DOC,
    totalAmountKrw: "4500000.00",
    missingCount: 1,
    lines: [
      { ...PRICED, ...line1 },
      { tradeLineId: L2, lineNo: 2, locked: false },
    ],
    ...extra,
  };
}

const OPENING = {
  ledgerEntryId: E1,
  transactionId: "0195f0b2-0000-7000-8000-0000000000a7",
  transactionNo: "ST-20261031-000001",
  businessDate: "2026-10-31",
  product: UPS,
  location: { id: "0195f0b2-0000-7000-8000-0000000000a8", locationName: "A-01" },
  stockCondition: "AVAILABLE",
  quantity: 4,
  locked: false,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let currentDocument: Record<string, unknown> = document();
let currentPrices: Record<string, unknown> = prices();
let openings: Record<string, unknown>[] = [];
let priceCalls = 0;
let urls: URL[] = [];
let sent: unknown[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document/:id", () => ok(currentDocument)),
  http.get("*/api/v1/cost/trade-document/:id/line-price", () => {
    priceCalls += 1;
    return ok(currentPrices);
  }),
  http.patch("*/api/v1/cost/trade-document/:id/line-price", async ({ request }) => {
    sent.push(await request.json());
    return ok(currentPrices);
  }),
  http.get("*/api/v1/cost/currency", () =>
    ok([
      { code: "KRW", name: "원화", minorUnit: 0, isActive: true },
      { code: "USD", name: "미국 달러", minorUnit: 2, isActive: true },
    ]),
  ),
  http.get("*/api/v1/cost/opening-cost", ({ request }) => {
    urls.push(new URL(request.url));
    return page(openings);
  }),
  http.patch("*/api/v1/cost/opening-cost", async ({ request }) => {
    sent.push(await request.json());
    return ok(openings);
  }),
  http.get("*/api/v1/cost/unplanned-receipt-cost", ({ request }) => {
    urls.push(new URL(request.url));
    return page(openings);
  }),
  http.patch("*/api/v1/cost/unplanned-receipt-cost", async ({ request }) => {
    sent.push(await request.json());
    return ok(openings);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  onlineManager.setOnline(true);
  me = ME;
  currentDocument = document();
  currentPrices = prices();
  openings = [];
  priceCalls = 0;
  urls = [];
  sent = [];
});
afterAll(() => server.close());

function open(path: string, ...permissions: string[]) {
  openWith(createQueryClient(), path, ...permissions);
}

function openWith(client: QueryClient, path: string, ...permissions: string[]) {
  me = { ...ME, permissions };
  // 단가는 거래 문서 품목 표의 금액 보기에 있다(U5-6). 문서 상세는 금액 보기로 연다.
  if (/^\/trade-documents\/[^/?#]+$/.test(path)) path += "?view=amount";
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

const EDITOR = ["DOCUMENT_MANAGE", "COST_VIEW", "COST_EDIT"];

const failure = (status: number, code: string) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data: null }, { status });

/** 문서를 열고 2번 품목(단가 없음)의 넣기 대화상자를 연다. */
async function openFirstPrice(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
  return within(await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" }));
}

describe("S-34 품목 단가", () => {
  it("COST_VIEW만 있으면 금액·합계·귀속월을 보고 넣거나 고칠 수 없다", async () => {
    open(`/trade-documents/${DOC}`, "COST_VIEW");
    const table = await screen.findByRole("table", { name: "품목 단가" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("1,500,000");
    expect(rows[1]).toHaveTextContent("4,500,000");
    expect(rows[1]).toHaveTextContent("과세");
    expect(rows[1]).toHaveTextContent("2026-12");
    expect(rows[2]).toHaveTextContent("단가 없음");
    expect(screen.getByText("합계 4,500,000원 · 단가 없는 품목 1개")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /단가 (넣기|고치기)/ })).not.toBeInTheDocument();
  });

  // 맨 오른쪽 단가 고치기가 가로로 밀리지 않게, 외화 단가 줄은 조각 사이에서 줄을 바꾸고 제품 칸도 줄을 바꿔 다 보인다.
  it("외화 단가 아래 환율·원화·과세는 조각 사이에서만 줄을 바꾸고, 제품 칸은 줄을 바꿔 다 보인다", async () => {
    currentPrices = prices(
      {},
      {
        unitPrice: "12345.6700",
        currency: "USD",
        exchangeRate: "1450.250000",
        exchangeRateDate: "2026-12-02",
        unitPriceKrw: "17904308.9700",
      },
    );
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const table = await screen.findByRole("table", { name: "품목 단가" });
    const row = within(table).getAllByRole("row")[1]!;
    const detail = within(row).getByText("환율 1,450.25 (2026-12-02)").parentElement!;
    expect(detail).toHaveTextContent("환율 1,450.25 (2026-12-02) · 원화 17,904,308.97 · 과세");
    expect(detail).toHaveStyle({ whiteSpace: "normal", maxWidth: "220px" });
    for (const part of ["환율 1,450.25 (2026-12-02)", "원화 17,904,308.97", "과세"]) {
      expect(within(detail).getByText(part)).toHaveStyle({ whiteSpace: "nowrap" });
    }
    const product = within(row).getAllByRole("cell")[1]!;
    expect(product).toHaveTextContent("0123 UPS");
    expect(product).not.toHaveAttribute("title");
    expect(product).toHaveStyle({ maxWidth: "200px", whiteSpace: "normal" });
    expect(
      within(within(row).getAllByRole("cell").at(-1)!).getByRole("button", {
        name: "발주서 PO-1 1번 단가 고치기",
      }),
    ).toBeInTheDocument();
  });

  it("단가를 못 읽으면 그 칸에서 다시 시도한다", async () => {
    server.use(
      http.get("*/api/v1/cost/trade-document/:id/line-price", () => failure(500, "INTERNAL_ERROR")),
    );
    const client = createQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    openWith(client, `/trade-documents/${DOC}`, "COST_VIEW");
    const section = await screen.findByRole("region", { name: "단가" });
    const alert = await within(section).findByRole("alert");
    server.resetHandlers();
    await userEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await within(section).findByRole("table", { name: "품목 단가" })).toBeInTheDocument();
    expect(within(section).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("외화 단가를 넣으면 환율·기준일·귀속 기준을 보내고 사유는 묻지 않는다", async () => {
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" });
    expect(within(dialog).queryByLabelText(/^사유/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("단가 *"), "120.5");
    await user.click(within(dialog).getByLabelText("통화"));
    await user.click(await screen.findByRole("option", { name: "USD" }));
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText("0보다 큰 환율을 소수 여섯째 자리까지 넣어 주세요"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("환율 기준일을 넣어 주세요")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("환율 (원) *"), "1350.5");
    await user.type(within(dialog).getByLabelText("환율 기준일 *"), "2026-12-02");
    await user.click(within(dialog).getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(within(dialog).getByLabelText("귀속일 *"), "2026-12-15");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      lines: [
        {
          tradeLineId: L2,
          unitPrice: "120.5",
          currency: "USD",
          exchangeRate: "1350.5",
          exchangeRateDate: "2026-12-02",
          attributionBasis: "MANUAL",
          attributionDate: "2026-12-15",
        },
      ],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("CO1 귀속월이 마감된 달이면 처음 넣는 단가도 바로 잠긴다고 알리고 확인해야 저장한다", async () => {
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status: params.period === "2026-12" ? "CLOSED" : "OPEN" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" });
    // 문서 일자(2026-12-01)의 달이 마감됐다.
    expect(
      await within(dialog).findByText(
        /2026-12은\(는\) 마감된 달입니다\. 저장하면 이 단가는 바로 잠겨/,
      ),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("단가 *"), "120");
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();

    // 직접 고른 귀속일이 열린 달이면 경고하지 않는다.
    await user.click(within(dialog).getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(within(dialog).getByLabelText("귀속일 *"), "2027-01-05");
    await waitFor(() =>
      expect(within(dialog).queryByText(/마감된 달입니다/)).not.toBeInTheDocument(),
    );
    await user.click(within(dialog).getByLabelText("귀속 기준"));
    // 고르는 칸에 기준마다 날짜와 마감 여부가 보인다(U4-19).
    await user.click(
      await screen.findByRole("option", { name: "문서 일자 · 2026-12-01 (2026-12 마감)" }),
    );
    await user.click(await within(dialog).findByLabelText("금액을 다시 확인했습니다"));
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it("CO1 확인은 그 달에만 걸린다. 다른 마감 달로 바꾸면 다시 확인한다", async () => {
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status: params.period === "2027-02" ? "OPEN" : "CLOSED" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" });
    await user.type(within(dialog).getByLabelText("단가 *"), "120");
    await user.click(await within(dialog).findByLabelText("금액을 다시 확인했습니다"));
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeEnabled();

    await user.click(within(dialog).getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(within(dialog).getByLabelText("귀속일 *"), "2026-11-10");
    expect(await within(dialog).findByText(/2026-11은\(는\) 마감된 달입니다/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText("금액을 다시 확인했습니다")).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("확인은 그 금액·통화·환율에만 걸린다. 바꾸면 다시 확인한다", async () => {
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status: "CLOSED" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    const ack = () => dialog.getByLabelText("금액을 다시 확인했습니다");
    const save = () => dialog.getByRole("button", { name: "저장" });
    // 빈 금액을 확인해 두어도 금액을 넣으면 풀린다.
    await user.click(await dialog.findByLabelText("금액을 다시 확인했습니다"));
    await user.type(dialog.getByLabelText("단가 *"), "15000");
    expect(ack()).not.toBeChecked();
    await user.click(ack());
    expect(save()).toBeEnabled();

    await user.type(dialog.getByLabelText("단가 *"), "0");
    expect(ack()).not.toBeChecked();
    expect(save()).toBeDisabled();

    await user.click(ack());
    await user.click(dialog.getByLabelText("통화"));
    await user.click(await screen.findByRole("option", { name: "USD" }));
    expect(ack()).not.toBeChecked();

    await user.type(dialog.getByLabelText("환율 (원) *"), "1385");
    await user.click(ack());
    expect(save()).toBeEnabled();
    await user.type(dialog.getByLabelText("환율 (원) *"), "12");
    expect(ack()).not.toBeChecked();
    expect(save()).toBeDisabled();
  });

  it("마감 여부는 대화상자를 열 때마다 새로 읽는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const first = await openFirstPrice(user);
    await waitFor(() => expect(first.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(first.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 화면을 띄워 둔 사이 다른 사람이 마감했다.
    status = "CLOSED";
    const again = await openFirstPrice(user);
    expect(await again.findByText(/2026-12은\(는\) 마감된 달입니다/)).toBeInTheDocument();
    expect(again.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("대화상자를 연 사이 마감됐으면 보내기 직전에 알고 확인을 받는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "120");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());

    status = "CLOSED";
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(await dialog.findByText(/2026-12은\(는\) 마감된 달입니다/)).toBeInTheDocument();
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled());
    expect(sent).toHaveLength(0);
    expect(dialog.getByLabelText("단가 *")).toHaveValue("120");

    await user.click(dialog.getByLabelText("금액을 다시 확인했습니다"));
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it("보내기 직전에 마감 여부를 못 읽으면 보내지 않고 알린다", async () => {
    let broken = false;
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        broken ? failure(500, "INTERNAL_ERROR") : ok({ period: params.period, status: "OPEN" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "120");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());

    broken = true;
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(
      await dialog.findByText(/귀속월\(2026-12\)이 마감됐는지 확인하지 못해/),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(sent).toHaveLength(0);

    broken = false;
    await user.click(dialog.getByRole("button", { name: "다시 확인" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it("보내기 직전 확인을 기다리는 사이 닫으면 보내지 않는다", async () => {
    let reads = 0;
    let answer = () => {};
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", async ({ params }) => {
        reads += 1;
        if (reads > 1) await new Promise<void>((resolve) => (answer = resolve));
        return ok({ period: params.period, status: "OPEN" });
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "120");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(reads).toBe(2));
    await user.click(dialog.getByRole("button", { name: "취소" }));
    answer();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(0);
  });

  it("마감 여부를 읽는 동안 잠깐 뒤에 확인하는 중이라고 알린다", async () => {
    let answer = () => {};
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", async ({ params }) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return ok({ period: params.period, status: "OPEN" });
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(dialog.queryByText(/확인하는 중입니다/)).not.toBeInTheDocument();
    expect(
      await dialog.findByText("귀속월(2026-12)이 마감됐는지 확인하는 중입니다."),
    ).toBeInTheDocument();

    answer();
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    expect(dialog.queryByText(/확인하는 중입니다/)).not.toBeInTheDocument();
  });

  it("네트워크가 끊겨 마감 여부를 못 읽으면 그렇게 알리고 연결되면 다시 읽는다", async () => {
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "120");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));

    onlineManager.setOnline(false);
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-10");
    expect(
      await dialog.findByText(/네트워크가 끊겨 귀속월\(2026-11\)이 마감됐는지/),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();

    onlineManager.setOnline(true);
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    expect(dialog.queryByText(/네트워크가 끊겨/)).not.toBeInTheDocument();
  });

  it("CO1 마지막 처리일 기준이면 그 품목의 마지막 처리일 달이 마감됐는지 본다", async () => {
    currentPrices = {
      ...prices(),
      lines: [
        PRICED,
        { tradeLineId: L2, lineNo: 2, lastFulfilledDate: "2026-11-20", locked: false },
      ],
    };
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status: params.period === "2026-11" ? "CLOSED" : "OPEN" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" });
    await user.type(within(dialog).getByLabelText("단가 *"), "120");
    // 문서 일자(2026-12-01)의 달은 열려 있다.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "저장" })).toBeEnabled());
    expect(within(dialog).queryByText(/마감된 달입니다/)).not.toBeInTheDocument();

    // 마지막 처리일(2026-11-20)의 달은 마감됐다.
    await user.click(within(dialog).getByLabelText("귀속 기준"));
    await user.click(
      await screen.findByRole("option", { name: "마지막 처리일 · 2026-11-20 (2026-11 마감)" }),
    );
    expect(await within(dialog).findByText(/2026-11은\(는\) 마감된 달입니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    await user.click(within(dialog).getByLabelText("금액을 다시 확인했습니다"));
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      lines: [{ tradeLineId: L2, attributionBasis: "FULFILLED_DATE" }],
    });
  });

  it("CO1 귀속월이 마감됐는지 못 읽으면 알리고 다시 확인할 때까지 저장하지 않는다", async () => {
    let broken = true;
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        broken
          ? HttpResponse.json(
              {
                status: 500,
                code: "INTERNAL_ERROR",
                message: "서버 오류가 발생했습니다",
                data: null,
              },
              { status: 500 },
            )
          : ok({ period: params.period, status: "OPEN" }),
      ),
    );
    const client = createQueryClient();
    // 마감 조회를 다시 물을 때 기다리지 않는다.
    client.setQueryDefaults(periodClosingKeys.all, { retryDelay: 0 });
    const user = userEvent.setup();
    openWith(client, `/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "2번 품목 단가 넣기" });
    await user.type(within(dialog).getByLabelText("단가 *"), "120");
    expect(
      await within(dialog).findByText(/귀속월\(2026-12\)이 마감됐는지 확인하지 못해/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    // 안내가 길어도 버튼 글자는 한 줄로 보인다.
    expect(within(dialog).getByRole("button", { name: "다시 확인" })).toHaveStyle({
      whiteSpace: "nowrap",
    });

    broken = false;
    await user.click(within(dialog).getByRole("button", { name: "다시 확인" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "저장" })).toBeEnabled());
    expect(within(dialog).queryByText(/확인하지 못해/)).not.toBeInTheDocument();
  });

  it("확정 문서에서 넣은 단가를 고치거나 비우려면 사유가 필요하고 version을 보낸다", async () => {
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" });
    expect(within(dialog).getByLabelText("단가 *")).toHaveValue("1500000");
    const amount = within(dialog).getByLabelText("단가 *");
    await user.clear(amount);
    await user.type(amount, "1400000");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByText("사유를 넣어 주세요")).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await user.type(within(dialog).getByLabelText("사유 *"), "공급사 정정");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      lines: [
        {
          tradeLineId: L1,
          unitPrice: "1400000",
          currency: "KRW",
          taxType: "TAXABLE",
          attributionBasis: "DOCUMENT_DATE",
          version: 2,
        },
      ],
      reason: "공급사 정정",
    });

    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const again = await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" });
    await user.type(within(again).getByLabelText("사유 *"), "잘못 넣음");
    await user.click(within(again).getByRole("button", { name: "비우기" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ lines: [{ tradeLineId: L1, version: 2 }], reason: "잘못 넣음" });
  });

  it("작성 중 문서는 고칠 때도 사유를 묻지 않는다", async () => {
    currentDocument = document({ status: "DRAFT" });
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" });
    expect(within(dialog).queryByLabelText(/^사유/)).not.toBeInTheDocument();
  });

  it("귀속월이 마감된 단가는 고칠 수 없고 취소된 문서는 보기만 한다", async () => {
    currentPrices = prices({}, { locked: true });
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const table = await screen.findByRole("table", { name: "품목 단가" });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("2026-12 (마감)");
    expect(
      screen.queryByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "발주서 PO-1 2번 단가 넣기" })).toBeInTheDocument();
  });

  it("취소된 문서는 단가를 넣을 수 없다", async () => {
    currentDocument = document({ status: "CANCELLED" });
    open(`/trade-documents/${DOC}`, ...EDITOR);
    expect(await screen.findByRole("table", { name: "품목 단가" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /단가 (넣기|고치기)/ })).not.toBeInTheDocument();
  });

  it("서버가 준 줄 칸 오류를 대화상자 칸에 붙인다", async () => {
    server.use(
      http.patch("*/api/v1/cost/trade-document/:id/line-price", () =>
        HttpResponse.json(
          {
            status: 400,
            code: "VALIDATION_FAILED",
            message: "입력 오류",
            data: {
              errors: [
                { field: "lines[0].unitPrice", code: "INVALID", message: "단가를 확인해 주세요" },
              ],
            },
          },
          { status: 400 },
        ),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 넣기" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("단가 *"), "1");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByText("단가를 확인해 주세요")).toBeInTheDocument();
    // 칸 옆에 보인 오류를 위 안내에서 되풀이하지 않는다.
    expect(within(dialog).getAllByText(/단가를 확인해 주세요/)).toHaveLength(1);
  });

  it("연 사이 문서가 확정돼 서버가 사유를 요구하면 사유 칸을 보여 준다", async () => {
    currentDocument = document({ status: "DRAFT" });
    server.use(
      http.patch("*/api/v1/cost/trade-document/:id/line-price", async ({ request }) => {
        const body = (await request.json()) as { reason?: string };
        sent.push(body);
        if (sent.length > 2) return ok(currentPrices);
        const error = body.reason
          ? { field: "lines[0].unitPrice", code: "INVALID", message: "쓸 수 없는 단가입니다" }
          : { field: "reason", code: "REQUIRED", message: "사유를 넣어 주세요" };
        return HttpResponse.json(
          {
            status: 400,
            code: "VALIDATION_FAILED",
            message: "입력 오류",
            data: { errors: [error] },
          },
          { status: 400 },
        );
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByLabelText(/^사유/)).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "저장" }));
    const reason = await dialog.findByLabelText("사유 *");
    await waitFor(() => expect(reason).toHaveFocus());
    await user.type(reason, "정정");
    await user.click(dialog.getByRole("button", { name: "저장" }));
    // 다음에 다른 칸의 오류가 와도 넣은 사유는 보인다.
    expect(await dialog.findByText("쓸 수 없는 단가입니다")).toBeInTheDocument();
    expect(dialog.getByLabelText("사유 *")).toHaveValue("정정");
    expect(sent[1]).toMatchObject({ reason: "정정" });
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("단가를 저장했습니다")).toBeInTheDocument();
  });

  it("다른 사람이 먼저 넣었으면 최신 내용 다시 보기를 주고, 누르면 표를 다시 읽는다", async () => {
    server.use(
      http.patch("*/api/v1/cost/trade-document/:id/line-price", () => {
        currentPrices = prices({
          lines: [PRICED, { ...PRICED, tradeLineId: L2, lineNo: 2, unitPrice: "777.0000" }],
        });
        return failure(409, "VERSION_CONFLICT");
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "120");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await user.click(await dialog.findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("777")).toBeInTheDocument();
  });

  it("저장 응답을 잃으면 처리됐는지 알 수 없다고 알리고, 닫으면 표를 다시 읽는다", async () => {
    server.use(
      http.patch("*/api/v1/cost/trade-document/:id/line-price", () => {
        currentPrices = prices({
          lines: [PRICED, { ...PRICED, tradeLineId: L2, lineNo: 2, unitPrice: "777.0000" }],
        });
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "777");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(await dialog.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(dialog.getByLabelText("단가 *")).toHaveValue("777");
    await user.click(dialog.getByRole("button", { name: "취소" }));
    expect(
      await screen.findByRole("button", { name: "발주서 PO-1 2번 단가 고치기" }),
    ).toBeInTheDocument();
  });

  it("저장을 보내는 동안에는 닫을 수 없고, 응답을 잃은 것을 알린 뒤 닫으면 표를 한 번 다시 읽는다", async () => {
    let lose: (() => void) | undefined;
    server.use(
      http.patch("*/api/v1/cost/trade-document/:id/line-price", async () => {
        await new Promise<void>((resolve) => (lose = resolve));
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    await user.type(dialog.getByLabelText("단가 *"), "777");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lose).toBeDefined());
    expect(dialog.getByRole("button", { name: "취소" })).toBeDisabled();

    lose!();
    expect(await dialog.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    const before = priceCalls;
    await user.click(dialog.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(priceCalls).toBe(before + 1);
  });

  it.each([
    { name: "처음 넣는 단가", line: "2번 단가 넣기", label: "단가 *", typed: "15000" },
    { name: "고치는 사유", line: "1번 단가 고치기", label: "사유 *", typed: "정정" },
  ])("$name: 넣은 값이 있으면 Esc로 닫지 않는다", async ({ line, label, typed }) => {
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: `발주서 PO-1 ${line}` }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText(label), typed);
    await user.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(dialog.getByLabelText(label)).toHaveValue(typed);
  });
});

describe("S-84-cost 초기 단가", () => {
  it("COST_VIEW가 없으면 화면을 열 수 없다", async () => {
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_EDIT");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("COST_VIEW만 있으면 목록을 보고 단가 없는 줄만 찾지만 넣을 수 없다", async () => {
    openings = [
      {
        ...OPENING,
        unitCost: "650000.0000",
        currency: "KRW",
        unitCostKrw: "650000.0000",
        amountKrw: "2600000.00",
        note: "송장 평균",
        attributionBasis: "CUTOVER_DATE",
        attributionPeriod: "2026-10",
        version: 0,
      },
    ];
    const user = userEvent.setup();
    open("/admin/opening/costs", "COST_VIEW");
    const table = await screen.findByRole("table", { name: "초기 단가" });
    await within(table).findByText("2,600,000");
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("2,600,000");
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("송장 평균");
    expect(
      screen.queryByRole("button", { name: /초기 단가 (넣기|고치기)/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("단가 없는 줄만"));
    await waitFor(() => expect(urls.at(-1)?.searchParams.get("missing")).toBe("true"));
  });

  it("처리 번호가 첫 열, 기준일이 끝 열이고 단가가 없는 줄도 기준일이 보인다", async () => {
    openings = [OPENING];
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    const table = await screen.findByRole("table", { name: "초기 단가" });
    const row = (await within(table).findByRole("link", { name: "ST-20261031-000001" })).closest(
      "tr",
    )!;
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(heads[0]).toBe("처리 번호");
    expect(heads.slice(-2)).toEqual(["기준일", "동작"]);
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("ST-20261031-000001");
    expect(cells.slice(-3).map((cell) => cell.textContent)).toEqual([
      "단가 없음",
      "2026-10-31",
      "넣기",
    ]);
  });

  it("시리얼을 모르는 장비 줄은 시리얼 칸에 미확인으로 보인다", async () => {
    openings = [{ ...OPENING, equipment: { id: E2, serialNo: null } }];
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    const table = await screen.findByRole("table", { name: "초기 단가" });
    expect(await within(table).findByText("미확인")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "0123 미확인 초기 단가 넣기" })).toBeInTheDocument();
  });

  it("넣을 때는 사유 없이, 고칠 때는 사유와 version을 보낸다", async () => {
    openings = [
      OPENING,
      {
        ...OPENING,
        ledgerEntryId: E2,
        product: PDU,
        unitCost: "10.0000",
        currency: "KRW",
        unitCostKrw: "10.0000",
        amountKrw: "40.00",
        attributionBasis: "CUTOVER_DATE",
        attributionPeriod: "2026-10",
        version: 3,
      },
    ];
    const user = userEvent.setup();
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "0123 초기 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "초기 단가 넣기" });
    await user.type(within(dialog).getByLabelText("평가 단가 *"), "650000");
    await user.type(within(dialog).getByLabelText("평가 근거"), "송장 평균");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      lines: [
        {
          ledgerEntryId: E1,
          unitCost: "650000",
          currency: "KRW",
          note: "송장 평균",
          attributionBasis: "CUTOVER_DATE",
        },
      ],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "0456 초기 단가 고치기" }));
    const edit = await screen.findByRole("dialog", { name: "초기 단가 고치기" });
    await user.click(within(edit).getByRole("button", { name: "저장" }));
    expect(await within(edit).findByText("사유를 넣어 주세요")).toBeInTheDocument();
    await user.type(within(edit).getByLabelText("사유 *"), "재평가");
    await user.click(within(edit).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({
      lines: [
        {
          ledgerEntryId: E2,
          unitCost: "10",
          currency: "KRW",
          attributionBasis: "CUTOVER_DATE",
          version: 3,
        },
      ],
      reason: "재평가",
    });
  });

  it("다른 사람이 먼저 넣었으면 최신 내용 다시 보기로 목록을 다시 읽는다", async () => {
    openings = [OPENING];
    server.use(
      http.patch("*/api/v1/cost/opening-cost", () => {
        openings = [{ ...OPENING, unitCost: "777.0000", currency: "KRW", version: 0 }];
        return failure(409, "VERSION_CONFLICT");
      }),
    );
    const user = userEvent.setup();
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "0123 초기 단가 넣기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "초기 단가 넣기" }));
    await user.type(dialog.getByLabelText("평가 단가 *"), "650000");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await user.click(await dialog.findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(
      await screen.findByRole("button", { name: "0123 초기 단가 고치기" }),
    ).toBeInTheDocument();
  });
});

describe("S-86-unplanned 발주 없이 입고 단가", () => {
  const PATH = "/stock/valuation/unplanned-receipt-costs";
  const RECEIPT = { ...OPENING, transactionNo: "ST-20261105-000002", businessDate: "2026-11-05" };

  it("COST_VIEW가 없으면 화면을 열 수 없다", async () => {
    open(PATH, "STOCK_OPERATE", "COST_EDIT");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("한 처리의 줄만 보다가 넓히고, 입고일 열을 보이며 STOCK_OPERATE가 없으면 넣을 수 없다", async () => {
    openings = [RECEIPT];
    const user = userEvent.setup();
    open(`${PATH}?transactionId=t9`, "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    const table = await screen.findByRole("table", { name: "발주 없이 입고 단가" });
    await within(table).findByRole("link", { name: "ST-20261105-000002" });
    expect(urls.at(-1)!.pathname).toContain("/cost/unplanned-receipt-cost");
    expect(urls.at(-1)!.searchParams.get("transactionId")).toBe("t9");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent)
        .at(-1),
    ).toBe("입고일");
    expect(screen.queryByRole("button", { name: /단가 넣기/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "모든 줄 보기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("transactionId")).toBeNull());
  });

  it("넣으면 귀속 기준을 입고일로 보낸다", async () => {
    openings = [RECEIPT];
    const user = userEvent.setup();
    open(PATH, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "0123 발주 없이 입고 단가 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "발주 없이 입고 단가 넣기" });
    await user.type(within(dialog).getByLabelText("평가 단가 *"), "700000");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      lines: [
        {
          ledgerEntryId: E1,
          unitCost: "700000",
          currency: "KRW",
          attributionBasis: "RECEIPT_DATE",
        },
      ],
    });
  });
});

describe("U4 마감된 달의 금액", () => {
  const closedIn = (...periods: string[]) =>
    http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
      ok({
        period: params.period,
        status: periods.includes(params.period as string) ? "CLOSED" : "OPEN",
      }),
    );

  it("U4-19 귀속 기준마다 날짜와 마감 여부를 보이고 칸 아래에 귀속월을 늘 보인다", async () => {
    server.use(closedIn("2026-11"));
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const dialog = await openFirstPrice(user);
    expect(
      await dialog.findByText("귀속월 2026-12. 그 달이 마감되면 바꿀 수 없습니다"),
    ).toBeInTheDocument();
    await user.click(dialog.getByLabelText("귀속 기준"));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["문서 일자 · 2026-12-01", "마지막 처리일 · 아직 없음", "직접 고름"]);
    await user.click(screen.getByRole("option", { name: "마지막 처리일 · 아직 없음" }));
    expect(
      await dialog.findByText("귀속월 아직 없음. 날짜가 정해지면 그 달로 들어갑니다"),
    ).toBeInTheDocument();

    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-15");
    expect(
      await dialog.findByText("귀속월 2026-11 (마감). 그 달이 마감되면 바꿀 수 없습니다"),
    ).toBeInTheDocument();
  });

  it("U4-18 넣은 단가를 마감된 달로 옮기려 하면 칸 아래에 알리고 저장하지 않는다", async () => {
    server.use(closedIn("2026-11"));
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "귀속 정정");
    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-15");
    await waitFor(() =>
      expect(dialog.getByLabelText("귀속일 *")).toHaveAccessibleDescription(
        "2026-11은 마감돼 이 달로 옮길 수 없습니다",
      ),
    );
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();

    // 열린 달로 바꾸면 저장한다.
    await user.clear(dialog.getByLabelText("귀속일 *"));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-12-05");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    expect(dialog.queryByText(/마감돼/)).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      lines: [{ tradeLineId: L1, attributionBasis: "MANUAL", attributionDate: "2026-12-05" }],
    });
  });

  it("U4-18 고치는 사이 그 달이 마감되면 보내기 직전에 알고 보내지 않는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.clear(dialog.getByLabelText("단가 *"));
    await user.type(dialog.getByLabelText("단가 *"), "1400000");
    await user.type(dialog.getByLabelText("사유 *"), "공급사 정정");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());

    // 다른 사람이 2026-12를 마감했다.
    status = "CLOSED";
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it("띄워 둔 사이 원래 귀속월이 마감되면 비우기를 보내기 직전에 알고 보내지 않으며, 닫으면 표를 다시 읽는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "잘못 넣음");
    await waitFor(() => expect(dialog.getByRole("button", { name: "비우기" })).toBeEnabled());

    status = "CLOSED";
    await user.click(dialog.getByRole("button", { name: "비우기" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "비우기" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(sent).toHaveLength(0);

    const before = priceCalls;
    await user.click(dialog.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(priceCalls).toBeGreaterThan(before));
  });

  it("원래 귀속월이 마감된 단가는 열린 달로 옮길 수도 비울 수도 없다", async () => {
    server.use(closedIn("2026-12"));
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "귀속 정정");
    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-15");
    // 옮길 달(2026-11)은 열려 있어 칸 아래에는 까닭이 없고, 원래 달의 마감은 따로 알린다.
    expect(
      await dialog.findByText("귀속월 2026-11. 그 달이 마감되면 바꿀 수 없습니다"),
    ).toBeInTheDocument();
    expect(
      within(dialog.getByRole("alert")).getByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "비우기" })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it("다른 달로 옮기는 사이 원래 귀속월이 마감되면 보내기 직전에 알고 보내지 않는다", async () => {
    let closed: string[] = [];
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({
          period: params.period,
          status: closed.includes(params.period as string) ? "CLOSED" : "OPEN",
        }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "귀속 정정");
    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-15");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());

    closed = ["2026-12"];
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it("원래 귀속월이 마감됐는지 못 읽으면 비우기를 보내지 않고 알린다", async () => {
    let fail = false;
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        fail
          ? HttpResponse.json({ status: 500, code: "INTERNAL_ERROR" }, { status: 500 })
          : ok({ period: params.period, status: "OPEN" }),
      ),
    );
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "발주서 PO-1 1번 단가 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "1번 품목 단가 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "잘못 넣음");
    await waitFor(() => expect(dialog.getByRole("button", { name: "비우기" })).toBeEnabled());

    fail = true;
    await user.click(dialog.getByRole("button", { name: "비우기" }));
    expect(await dialog.findByText(/마감됐는지 확인하지 못해 저장할 수 없습니다/)).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  it("U4-20 귀속월이 마감된 단가는 버튼 자리에 잠김과 까닭을 보인다", async () => {
    currentPrices = prices({}, { locked: true });
    const user = userEvent.setup();
    open(`/trade-documents/${DOC}`, ...EDITOR);
    const table = await screen.findByRole("table", { name: "품목 단가" });
    const row = within(table).getAllByRole("row")[1]!;
    await user.hover(within(row).getByText("잠김"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
    );
    expect(within(row).queryByRole("button", { name: /고치기/ })).toBeNull();
    // 단가가 없는 줄은 그대로 넣는다.
    expect(screen.getByRole("button", { name: "발주서 PO-1 2번 단가 넣기" })).toBeInTheDocument();
  });

  it("U4-20 COST_VIEW만 있으면 잠김을 보이지 않는다", async () => {
    currentPrices = prices({}, { locked: true });
    open(`/trade-documents/${DOC}`, "COST_VIEW");
    const table = await screen.findByRole("table", { name: "품목 단가" });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("2026-12 (마감)");
    expect(within(table).queryByText("잠김")).toBeNull();
  });

  it("U4-20 귀속월이 마감된 초기 단가는 버튼 자리에 잠김을 보인다", async () => {
    openings = [
      {
        ...OPENING,
        unitCost: "650000.0000",
        currency: "KRW",
        unitCostKrw: "650000.0000",
        amountKrw: "2600000.00",
        attributionBasis: "CUTOVER_DATE",
        attributionPeriod: "2026-10",
        locked: true,
        version: 0,
      },
    ];
    open("/admin/opening/costs", "STOCK_ADJUST", "COST_VIEW", "COST_EDIT");
    const table = await screen.findByRole("table", { name: "초기 단가" });
    expect(await within(table).findByText("잠김")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /초기 단가 고치기/ })).toBeNull();
  });
});

describe("formatAmount", () => {
  it("천 단위 쉼표를 넣고 소수 끝의 0을 지운다", () => {
    expect(formatAmount("1234567.5000")).toBe("1,234,567.5");
    expect(formatAmount("4500000.00")).toBe("4,500,000");
    expect(formatAmount("12345678901234567.1234")).toBe("12,345,678,901,234,567.1234");
    expect(formatAmount(undefined)).toBe("");
  });
});
