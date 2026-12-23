import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, serverMessage } from "../../test-handlers";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김마감",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const NEW_TX = "0195f0b2-0000-7000-8000-0000000000ab";
const PRODUCT = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const SERIAL_PRODUCT = {
  id: "0195f0b2-0000-7000-8000-0000000000d2",
  itemCode: "02000001",
  productName: "배터리",
};
const LOC = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "선반",
};
const TRADE_LINE = "0195f0b2-0000-7000-8000-0000000000e1";

const line = (n: number, delta: number, extra: object = {}) => ({
  id: `0195f0b2-0000-7000-8000-0000000001a${n}`,
  lineNo: n,
  itemCodeSnapshot: PRODUCT.itemCode,
  productNameSnapshot: PRODUCT.productName,
  product: PRODUCT,
  location: LOC,
  stockCondition: "AVAILABLE",
  ownerType: "OWN",
  quantityDelta: delta,
  ...extra,
});

/** 11월 입고: 발주 품목 3대(시리얼 없음) + 시리얼 제품 2대. */
const RECEIPT = {
  id: TX,
  transactionNo: "ST-20261120-000001",
  transactionType: "RECEIPT",
  businessDate: "2026-11-20",
  status: "POSTED",
  createdBy: { id: ME.id, name: "김마감" },
  createdAt: "2026-11-20T01:00:00Z",
  reversedBy: [],
  lines: [
    line(1, 3, { tradeLineId: TRADE_LINE }),
    line(2, 1, { product: SERIAL_PRODUCT, equipment: { id: "e1", serialNo: "B-1" } }),
    line(3, 1, { product: SERIAL_PRODUCT, equipment: { id: "e2", serialNo: "B-2" } }),
  ],
};

const period = (p: string, status: string, extra: object = {}) => ({
  period: p,
  status,
  snapshotVersion: status === "CLOSED" ? 1 : 0,
  closable: false,
  reopenable: false,
  unfinishedCountNos: [],
  events: [],
  ...extra,
});
const DETAILS = Object.fromEntries(
  [
    period("2026-12", "OPEN"),
    period("2026-11", "OPEN", { closable: true, unfinishedCountNos: ["SC-20261130-001"] }),
    period("2026-10", "CLOSED", {
      reopenable: true,
      closedBy: { id: ME.id, name: "김마감" },
      closedAt: "2026-11-02T01:00:00Z",
      events: [
        {
          action: "CLOSE",
          actedBy: { id: ME.id, name: "김마감" },
          actedAt: "2026-11-02T01:00:00Z",
        },
      ],
    }),
  ].map((p) => [p.period, p]),
) as Record<string, ReturnType<typeof period>>;

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data }, { status });

let me: Record<string, unknown> = ME;
let details: Record<string, ReturnType<typeof period>> = DETAILS;
let listUrls: URL[] = [];
let cutoverDate: string | null = "2026-10-01";
let valuationUrls: URL[] = [];
let posts: { url: string; body: unknown; key: string | null }[] = [];
let respond: (url: string) => Response = () => ok(period("2026-11", "CLOSED"));

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/inventory/period-closing", ({ request }) => {
    listUrls.push(new URL(request.url));
    // 기준일이 없으면 달 목록이 비어 있다(PeriodClosingService.list).
    const items = (cutoverDate ? Object.values(details) : [])
      .sort((a, b) => b.period.localeCompare(a.period))
      .map((d) => ({
        period: d.period,
        status: d.status,
        snapshotVersion: d.snapshotVersion,
        closable: d.closable,
        reopenable: d.reopenable,
        closedBy: "closedBy" in d ? d.closedBy : undefined,
        closedAt: "closedAt" in d ? d.closedAt : undefined,
        unfinishedStockCounts: d.unfinishedCountNos.length,
      }));
    return ok({
      cutoverDate,
      openIntegrityCount: 2,
      items,
      page: 1,
      size: 50,
      totalCount: items.length,
    });
  }),
  http.get("*/api/v1/cost/stock-valuation", ({ request }) => {
    valuationUrls.push(new URL(request.url));
    return ok({ items: [], page: 1, size: 1, totalCount: 0, totalKrw: "0", unknownQuantity: 4 });
  }),
  http.get("*/api/v1/inventory/period-closing/:period", ({ params }) => {
    const found = details[String(params.period)];
    return found ? ok(found) : fail(404, "NOT_FOUND");
  }),
  http.post("*/api/v1/inventory/period-closing/:period/:action", async ({ request }) => {
    const text = await request.text();
    posts.push({
      url: request.url,
      body: text ? JSON.parse(text) : null,
      key: request.headers.get("Idempotency-Key"),
    });
    return respond(request.url);
  }),
  http.post("*/api/v1/admin/integrity-check/run", ({ request }) => {
    posts.push({ url: request.url, body: null, key: request.headers.get("Idempotency-Key") });
    return ok({ openCount: 1, newCount: 1, resolvedCount: 2 });
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", ({ params }) =>
    ok(
      params.id === NEW_TX
        ? {
            ...RECEIPT,
            id: NEW_TX,
            transactionNo: "ST-20261207-000009",
            transactionType: "ADJUSTMENT",
            businessDate: "2026-12-07",
            reasonCode: "ERROR_CORRECTION",
            reason: "수량 착오",
            referenceNo: RECEIPT.transactionNo,
            source: { type: "STOCK_TRANSACTION", id: TX },
          }
        : RECEIPT,
    ),
  ),
  http.post("*/api/v1/inventory/adjustment", async ({ request }) => {
    posts.push({
      url: request.url,
      body: await request.json(),
      key: request.headers.get("Idempotency-Key"),
    });
    return respond(request.url);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  details = DETAILS;
  listUrls = [];
  cutoverDate = "2026-10-01";
  valuationUrls = [];
  posts = [];
  respond = () => ok(period("2026-11", "CLOSED"));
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

describe("S-82 월 마감", () => {
  it("모두 볼 수 있다. 달 목록은 최근 달부터 페이지로 본다. AUDIT_VIEW가 없으면 점검 실행이 없다", async () => {
    open("/admin/closing?page=2");
    const table = await screen.findByRole("table", { name: "월 마감 목록" });
    expect(await within(table).findByRole("link", { name: "2026-10" })).toBeInTheDocument();
    expect(listUrls.some((u) => u.searchParams.get("page") === "2")).toBe(true);
    const nov = within(table).getByRole("link", { name: "2026-11" }).closest("tr")!;
    expect(within(nov).getByText("마감할 차례")).toBeInTheDocument();
    expect(within(nov).getByText("1")).toBeInTheDocument();
    // 다음 마감 카드는 목록의 쪽과 상관없이 첫 페이지로 정한다. 다른 권한의 일은 누가 하는지 한 줄로.
    const card = await screen.findByRole("region", { name: "다음 마감: 2026-11" });
    expect(card).toHaveTextContent(
      "해결 안 된 정합성 점검 결과 2건 · 정합성 결과는 감사 권한자가 봅니다",
    );
    expect(card).toHaveTextContent("마감은 마감 권한자가 합니다");
    expect(within(card).queryByRole("link", { name: "결과 보기" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
    expect(card).toHaveTextContent("해제할 수 있는 달 2026-10");
    // 화면은 모두 열지만 메뉴에는 마감·조정할 사람과 금액 담당에게만 보인다.
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).queryByRole("link", { name: "월 마감" })).not.toBeInTheDocument();
  });

  it("달을 고르면 그 달의 실사·이력을 본다. CLOSING이 없으면 마감·해제가 없다", async () => {
    const ui = userEvent.setup();
    const router = open("/admin/closing");
    await ui.click(await screen.findByRole("link", { name: "2026-10" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/closing/2026-10"));
    const history = await screen.findByRole("table", { name: "마감·해제 이력" });
    expect(screen.getByRole("heading", { name: "2026-10 마감" })).toBeInTheDocument();
    expect(within(history).getByText("김마감")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "2026-10 마감 해제" })).not.toBeInTheDocument();

    await ui.click(screen.getByRole("link", { name: "← 월 마감" }));
    await ui.click(await screen.findByRole("link", { name: "2026-11" }));
    expect(await screen.findByRole("link", { name: "SC-20261130-001" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "2026-11 마감" })).not.toBeInTheDocument();
  });

  it("범위 밖 달은 없다고 알린다", async () => {
    open("/admin/closing/2026-09");
    expect(await screen.findByText("마감할 수 있는 달이 아닙니다.")).toBeInTheDocument();
  });

  it.each(["CLOSING", "STOCK_ADJUST", "COST_VIEW"])(
    "%s가 있으면 메뉴에 월 마감이 있다",
    async (permission) => {
      me = withPermissions(permission);
      open("/admin/closing");
      const nav = await screen.findByRole("navigation", { name: "주 메뉴" });
      expect(within(nav).getByRole("link", { name: "월 마감" })).toHaveAttribute(
        "href",
        "/admin/closing",
      );
    },
  );

  it("CLOSING: 마감할 차례인 달만 마감한다", async () => {
    me = withPermissions("CLOSING");
    const ui = userEvent.setup();
    open("/admin/closing/2026-12");
    await screen.findByRole("table", { name: "마감·해제 이력" });
    expect(screen.queryByRole("button", { name: "2026-12 마감" })).not.toBeInTheDocument();

    await ui.click(screen.getByRole("link", { name: "← 월 마감" }));
    await ui.click(await screen.findByRole("link", { name: "2026-11" }));
    await ui.click(await screen.findByRole("button", { name: "2026-11 마감" }));
    const dialog = await screen.findByRole("dialog", { name: "2026-11 마감" });
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts).toHaveLength(1);
    expect(screen.getByText("2026-11 마감을 완료했습니다")).toBeInTheDocument();
    expect(posts[0]!.url).toMatch(/period-closing\/2026-11\/close$/);
    expect(posts[0]!.key).toBeTruthy();
  });

  it("마감을 막은 실사·점검을 알려 준다", async () => {
    me = withPermissions("CLOSING");
    respond = () =>
      fail(409, "PERIOD_STOCK_COUNT_OPEN", { details: { countNos: ["SC-20261130-001"] } });
    const ui = userEvent.setup();
    open("/admin/closing/2026-11");
    await ui.click(await screen.findByRole("button", { name: "2026-11 마감" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    expect(
      await within(dialog).findByText(
        "끝나지 않은 실사가 있어 마감할 수 없습니다 (SC-20261130-001)",
      ),
    ).toBeInTheDocument();

    respond = () => fail(409, "PERIOD_INTEGRITY_OPEN", { details: { openCount: 3 } });
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    expect(
      await within(dialog).findByText(
        "해결되지 않은 정합성 점검 결과가 있어 마감할 수 없습니다 (3건)",
      ),
    ).toBeInTheDocument();
    expect(posts[0]!.key).not.toBe(posts[1]!.key);
  });

  it("보내는 중에는 닫을 수 없고, 응답을 못 받으면 연 동안에는 달을 다시 읽지 않다가 닫을 때 읽어 마감된 것이 보인다", async () => {
    me = withPermissions("CLOSING");
    let reads = 0;
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", () => {
        reads += 1;
        return ok(details["2026-11"]);
      }),
      http.post("*/api/v1/inventory/period-closing/:period/close", async () => {
        details = { ...DETAILS, "2026-11": period("2026-11", "CLOSED") };
        await held;
        return HttpResponse.error();
      }),
    );
    const ui = userEvent.setup();
    open("/admin/closing/2026-11");
    await ui.click(await screen.findByRole("button", { name: "2026-11 마감" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    const close = within(dialog).getByRole("button", { name: "닫기" });
    await waitFor(() => expect(close).toBeDisabled());
    reply();
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 마감 상세에서 반영됐는지/),
    ).toBeInTheDocument();
    // 마감은 처리 이력에 남지 않는다. 그 달의 마감 상세를 새 탭으로 연다.
    expect(within(dialog).getByRole("link", { name: "마감 상세 새 탭으로 열기" })).toHaveAttribute(
      "href",
      "/admin/closing/2026-11",
    );
    expect(within(dialog).queryByRole("link", { name: /처리 이력 새 탭/ })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reads).toBe(1);

    await ui.click(close);
    expect(await screen.findByText("마감", { selector: ".MuiChip-label" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "2026-11 마감" })).not.toBeInTheDocument();
  });

  it("해제는 사유가 필요하다", async () => {
    me = withPermissions("CLOSING");
    const ui = userEvent.setup();
    open("/admin/closing/2026-10");
    await ui.click(await screen.findByRole("button", { name: "2026-10 마감 해제" }));
    const dialog = await screen.findByRole("dialog", { name: "2026-10 마감 해제" });
    await ui.click(within(dialog).getByRole("button", { name: "해제" }));
    expect(within(dialog).getByText("해제 사유를 넣어 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await ui.type(within(dialog).getByRole("textbox", { name: "해제 사유" }), "입고 누락");
    await ui.click(within(dialog).getByRole("button", { name: "해제" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.url).toMatch(/2026-10\/reopen$/);
    expect(posts[0]!.body).toEqual({ reason: "입고 누락" });
  });

  it("AUDIT_VIEW: 점검을 지금 돌리고 결과 수를 보여 준다", async () => {
    me = withPermissions("AUDIT_VIEW");
    const ui = userEvent.setup();
    open("/admin/closing");
    const card = await screen.findByRole("region", { name: "다음 마감: 2026-11" });
    expect(within(card).getByRole("link", { name: "결과 보기" })).toHaveAttribute(
      "href",
      "/admin/integrity",
    );
    await ui.click(within(card).getByRole("button", { name: "정합성 점검 다시 돌리기" }));
    expect(
      await screen.findByText("점검을 마쳤습니다. 해결 안 된 결과 1건 (새로 1건, 해결 2건)"),
    ).toBeInTheDocument();
    expect(posts[0]!.key).toBeNull();
  });

  it("다음 마감 카드는 막는 것을 줄마다 보이고, CLOSING이면 카드에서 마감하고 해제할 수 있는 달을 해제한다", async () => {
    me = withPermissions("CLOSING");
    const ui = userEvent.setup();
    open("/admin/closing");
    const card = await screen.findByRole("region", { name: "다음 마감: 2026-11" });
    const rows = within(card).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "통과달이 끝났습니다",
      "통과앞 달(2026-10) 마감됨",
      "막힘끝나지 않은 실사 1건: SC-20261130-001",
      "막힘해결 안 된 정합성 점검 결과 2건 · 정합성 결과는 감사 권한자가 봅니다",
      "안내마감할 때 정합성 점검을 다시 돌립니다. 해결 안 된 결과가 있으면 마감하지 않습니다",
    ]);
    expect(within(rows[2]!).getByRole("link", { name: "SC-20261130-001" })).toHaveAttribute(
      "href",
      "/stock/count?countNo=SC-20261130-001",
    );

    // 마감은 그 달의 금액도 잠근다고 알린다.
    await ui.click(within(card).getByRole("button", { name: "2026-11 마감" }));
    const closeDialog = await screen.findByRole("dialog", { name: "2026-11 마감" });
    expect(closeDialog).toHaveTextContent(
      "이 달로 귀속된 단가·부대비용·대여료·초기 단가도 고치거나 비울 수 없게 됩니다",
    );
    await ui.click(within(closeDialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(within(card).getByRole("button", { name: "2026-10 마감 해제" }));
    const reopen = await screen.findByRole("dialog", { name: "2026-10 마감 해제" });
    await ui.type(within(reopen).getByRole("textbox", { name: "해제 사유" }), "입고 누락");
    await ui.click(within(reopen).getByRole("button", { name: "해제" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.url).toMatch(/2026-10\/reopen$/);
  });

  it("목록 카드에서 마감하면 카드가 다음 달(아직 끝나지 않은 이번 달)로 넘어간다", async () => {
    me = withPermissions("CLOSING");
    respond = () => {
      details = {
        ...DETAILS,
        "2026-11": period("2026-11", "CLOSED", { reopenable: true }),
        "2026-10": period("2026-10", "CLOSED"),
      };
      return ok(details["2026-11"]);
    };
    const ui = userEvent.setup();
    open("/admin/closing");
    const card = await screen.findByRole("region", { name: "다음 마감: 2026-11" });
    await ui.click(within(card).getByRole("button", { name: "2026-11 마감" }));
    const dialog = await screen.findByRole("dialog", { name: "2026-11 마감" });
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    expect(await screen.findByText("2026-11 마감을 완료했습니다")).toBeInTheDocument();
    const next = await screen.findByRole("region", { name: "다음 마감: 2026-12" });
    expect(next).toHaveTextContent("달이 끝나지 않았습니다. 1월 1일부터 마감할 수 있습니다");
    expect(next).toHaveTextContent("해제할 수 있는 달 2026-11");
    expect(within(next).queryByRole("button", { name: "2026-12 마감" })).not.toBeInTheDocument();
  });

  it("끝나지 않은 달은 언제부터 마감하는지, 앞 달이 열려 있으면 그 달로 가는 링크를 보인다. 마감 버튼은 없다", async () => {
    me = withPermissions("CLOSING");
    open("/admin/closing/2026-12");
    const card = await screen.findByRole("region", { name: "마감 전 확인" });
    const rows = within(card).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("막힘달이 끝나지 않았습니다. 1월 1일부터 마감할 수 있습니다");
    expect(rows[1]).toHaveTextContent(
      "막힘앞 달(2026-11)이 아직 열려 있습니다. 앞 달부터 마감합니다",
    );
    expect(within(rows[1]!).getByRole("link", { name: "2026-11 보기" })).toHaveAttribute(
      "href",
      "/admin/closing/2026-11",
    );
    expect(rows[2]).toHaveTextContent("통과끝나지 않은 실사 없음");
    expect(within(card).queryByRole("button", { name: /마감/ })).not.toBeInTheDocument();
  });

  it("마감된 달은 체크리스트 없이 해제만 보인다", async () => {
    me = withPermissions("CLOSING");
    open("/admin/closing/2026-10");
    expect(await screen.findByRole("button", { name: "2026-10 마감 해제" })).toBeInTheDocument();
    expect(screen.getByText("해제할 차례")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "마감 전 확인" })).not.toBeInTheDocument();
  });

  it("기준일을 정하지 않았으면 카드가 그 까닭을 보인다", async () => {
    cutoverDate = null;
    open("/admin/closing");
    const card = await screen.findByRole("region", { name: "다음 마감" });
    expect(card).toHaveTextContent("기준일을 정한 뒤 마감할 수 있습니다");
    expect(screen.getByText("마감할 달이 없습니다.")).toBeInTheDocument();
  });

  it("COST_VIEW: 달 상세에 그 달 말 기준 단가를 모르는 재고 수를 마감을 막지 않는 확인으로 보인다", async () => {
    me = withPermissions("COST_VIEW");
    open("/admin/closing/2026-11");
    const cost = await screen.findByRole("region", { name: "금액 확인(마감을 막지 않음)" });
    expect(cost).toHaveTextContent("안내2026-11-30 기준 단가를 모르는 재고 4개");
    expect(within(cost).getByRole("link", { name: "재고 평가액 보기" })).toHaveAttribute(
      "href",
      "/stock/valuation?asOfDate=2026-11-30",
    );
    expect(valuationUrls[0]!.searchParams.get("asOfDate")).toBe("2026-11-30");
  });

  it("COST_VIEW가 없으면 금액 확인이 없고 평가액을 부르지 않는다", async () => {
    open("/admin/closing/2026-11");
    await screen.findByRole("region", { name: "마감 전 확인" });
    expect(
      screen.queryByRole("region", { name: "금액 확인(마감을 막지 않음)" }),
    ).not.toBeInTheDocument();
    expect(valuationUrls).toHaveLength(0);
  });
});

describe("S-83 재고 조정", () => {
  const closedNov = {
    ...DETAILS,
    "2026-11": period("2026-11", "CLOSED", { reopenable: true }),
  };

  it("마감된 달의 처리는 취소·정정 대신 재고 조정을 보인다(STOCK_ADJUST만)", async () => {
    details = closedNov;
    me = withPermissions("STOCK_OPERATE");
    open(`/stock/transactions/${TX}`);
    expect(
      await screen.findByRole("heading", { name: `입고 ${RECEIPT.transactionNo}` }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "처리 취소" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("link", { name: "정정" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "재고 조정" })).not.toBeInTheDocument();
  });

  it("조정 처리는 사유 이름과 원래 처리 링크를 보인다", async () => {
    open(`/stock/transactions/${NEW_TX}`);
    expect(
      await screen.findByRole("link", { name: `원래 처리 ${RECEIPT.transactionNo} 보기` }),
    ).toHaveAttribute("href", `/stock/transactions/${TX}`);
    expect(screen.getByText(/오류 수정 — 수량 착오/)).toBeInTheDocument();
    expect(screen.queryByText(/거래명세서 번호/)).not.toBeInTheDocument();
  });

  it("STOCK_ADJUST가 없으면 조정 화면에 들어오지 못한다", async () => {
    details = closedNov;
    open(`/stock/transactions/${TX}/adjustment`);
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("열린 달의 처리는 조정하지 않는다", async () => {
    me = withPermissions("STOCK_ADJUST");
    open(`/stock/transactions/${TX}/adjustment`);
    expect(await screen.findByText(/마감된 달의 확정된 처리만/)).toBeInTheDocument();
    const title = `재고 조정 · ${RECEIPT.transactionNo}`;
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(document.title).toBe(`${title} - INVENFOLD`);
  });

  it("원래 처리의 줄로 채우고, 바꾼 줄만 보낸다. 발주 품목은 처리 수량도 고친다", async () => {
    details = closedNov;
    me = withPermissions("STOCK_ADJUST");
    respond = () => ok({ ...RECEIPT, id: NEW_TX }, 201);
    const ui = userEvent.setup();
    const router = open(`/stock/transactions/${TX}`);
    await ui.click(await screen.findByRole("link", { name: "재고 조정" }));
    expect(await screen.findByRole("heading", { name: /재고 조정/ })).toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(2);
    expect(screen.getByText("원래 +3")).toBeInTheDocument();
    expect(screen.getByText("원래 +2")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "발주 처리 수량도 고치기" })).toBeChecked();

    await ui.click(screen.getByRole("button", { name: "조정하기" }));
    expect(screen.getByText("고칠 줄에 수량을 넣어 주세요")).toBeInTheDocument();
    expect(screen.getByText("조정 사유를 넣어 주세요")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "조정 사유" })).toHaveFocus());

    await ui.type(screen.getByRole("textbox", { name: "1번 줄 늘리기·줄이기 수량" }), "-1");
    await ui.type(screen.getByRole("textbox", { name: "2번 줄 늘리기·줄이기 수량" }), "+2");
    await ui.type(screen.getByRole("textbox", { name: "새 시리얼 (한 줄에 하나)" }), "B-9");
    await ui.type(screen.getByRole("textbox", { name: "조정 사유" }), "입고 수량 착오");
    const serialDelta = screen.getByRole("textbox", { name: "2번 줄 늘리기·줄이기 수량" });
    await ui.type(serialDelta, "0000");
    await ui.click(screen.getByRole("button", { name: "조정하기" }));
    expect(serialDelta).toHaveAccessibleDescription(
      "시리얼 제품은 한 번에 10,000대까지 넣을 수 있습니다",
    );
    expect(posts).toHaveLength(0);
    await ui.clear(serialDelta);
    await ui.type(serialDelta, "+2");
    await ui.click(screen.getByRole("button", { name: "조정하기" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/stock/transactions/${NEW_TX}`),
    );
    expect(posts[0]!.key).toBeTruthy();
    expect(posts[0]!.body).toMatchObject({
      sourceTransactionId: TX,
      reason: "입고 수량 착오",
      lines: [
        {
          productId: PRODUCT.id,
          locationId: LOC.id,
          ownerType: "OWN",
          quantityDelta: -1,
          tradeLineId: TRADE_LINE,
          equipmentIds: [],
          serials: [],
        },
        { productId: SERIAL_PRODUCT.id, quantityDelta: 2, serials: ["B-9", ""], equipmentIds: [] },
      ],
    });
  });

  it("조정 날짜를 비우면 보내지 않고 그 칸에 알린다", async () => {
    details = closedNov;
    me = withPermissions("STOCK_ADJUST");
    const ui = userEvent.setup();
    open(`/stock/transactions/${TX}/adjustment`);
    await ui.type(await screen.findByRole("textbox", { name: "1번 줄 늘리기·줄이기 수량" }), "+1");
    await ui.type(screen.getByRole("textbox", { name: "조정 사유" }), "분실");
    const date = screen.getByLabelText(/^조정 날짜/);
    await ui.clear(date);
    await ui.click(screen.getByRole("button", { name: "조정하기" }));
    await waitFor(() => expect(date).toHaveFocus());
    expect(date).toHaveAccessibleDescription("조정 날짜를 넣어 주세요");
    expect(posts).toHaveLength(0);
  });

  it("시리얼 제품을 줄이면 뺄 장비를 골라야 하고, 서버의 줄 오류는 줄 이름으로 보인다", async () => {
    details = closedNov;
    me = withPermissions("STOCK_ADJUST");
    respond = () =>
      fail(400, "VALIDATION_FAILED", {
        errors: [
          {
            field: "lines[0].tradeLineId",
            code: "NOT_OWN",
            message: "발주 품목은 자사 재고로만 고칩니다",
          },
        ],
      });
    server.use(
      http.get("*/api/v1/equipment", () => ok({ items: [], page: 1, size: 200, totalCount: 0 })),
    );
    const ui = userEvent.setup();
    open(`/stock/transactions/${TX}/adjustment`);
    await ui.type(await screen.findByRole("textbox", { name: "2번 줄 늘리기·줄이기 수량" }), "-1");
    await ui.type(screen.getByRole("textbox", { name: "조정 사유" }), "분실");
    await ui.click(screen.getByRole("button", { name: "조정하기" }));
    expect(screen.getByText("뺄 장비를 1대 골라 주세요")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await ui.clear(screen.getByRole("textbox", { name: "2번 줄 늘리기·줄이기 수량" }));
    await ui.type(screen.getByRole("textbox", { name: "1번 줄 늘리기·줄이기 수량" }), "+1");
    await ui.click(screen.getByRole("button", { name: "조정하기" }));
    expect(
      await screen.findByText(/^1번 줄 \(.+\): 발주 품목은 자사 재고로만 고칩니다$/),
    ).toBeInTheDocument();
  });
});
