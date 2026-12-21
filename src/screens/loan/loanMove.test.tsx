import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import {
  approverHandler,
  layoutHandlers,
  periodClosingHandler,
  serverMessage,
} from "../../test-handlers";

const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const TX = "0195f0b2-0000-7000-8000-0000000000b1";
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000a1",
  projectCode: "P-001",
  projectName: "본사 전산실",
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
const ADJUSTER = { ...ME, permissions: ["STOCK_OPERATE", "STOCK_ADJUST"] };

function line(id: string, lineNo: number, product: object, extra: Record<string, unknown> = {}) {
  return {
    id,
    lineNo,
    product,
    quantity: 3,
    movedQuantity: 1,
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
    project: PROJECT,
    settlementMethod: "RETURN_ORIGINAL",
    status: "OPEN",
    preCutover: false,
    lines: [line(L1, 1, UPS), line(L2, 2, PDU, { quantity: 2, movedQuantity: 2 })],
    changes: [],
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    version: 1,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let current: Record<string, unknown> = loan();
let urls: URL[] = [];
let sent: { path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/loan/:id", () => ok(current)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: false }),
  ),
  http.get("*/api/v1/project", () => page([PROJECT])),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const types = url.searchParams.getAll("locationType");
    return page([A01, SITE, RENT].filter((l) => types.includes(l.locationType)));
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok({ id: TX, lines: [] })),
  // 출발 위치 고르기가 읽는 위치별 재고. A-01에 그 제품 5개가 있다.
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page([
      {
        product: { id: url.searchParams.get("productId") },
        location: A01,
        warehouse: A01.warehouse,
        stockCondition: "AVAILABLE",
        ownerType: url.searchParams.get("ownerType") ?? "OWN",
        quantity: 5,
      },
    ]);
  }),
);

/** 바꾸는 요청을 받아 둔다. respond가 없으면 만든 처리 묶음으로 답한다. */
function capture(path: string, respond?: () => Response) {
  server.use(
    http.post(path, async ({ request }) => {
      sent.push({
        path: new URL(request.url).pathname,
        body: await request.json(),
        key: request.headers.get("Idempotency-Key"),
      });
      return respond ? respond() : ok({ id: TX }, 201);
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  current = loan();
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

describe("S-72 대차 문서 상세의 이동 버튼", () => {
  it("권한이 없으면 받기·임시 설치 버튼이 없다", async () => {
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("table", { name: "품목" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /받기$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /임시 설치$/ })).not.toBeInTheDocument();
  });

  it("원물 반환 차입은 받기·임시 설치, 현물 차입은 받기와 상환 배정을 연다", async () => {
    me = OPERATOR;
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("link", { name: /LN-20261210-000001 받기/ })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}/receive`,
    );
    // 드문 동작은 "더 보기"에 있다.
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    expect(screen.getByRole("menuitem", { name: "임시 설치" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}/temp-install`,
    );
    expect(screen.queryByRole("link", { name: /상환 배정하기/ })).not.toBeInTheDocument();
  });

  it("현물 차입은 차입 상환 배정으로 가는 길이 있다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "IN_KIND" });
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("link", { name: /상환 배정하기/ })).toHaveAttribute(
      "href",
      `/allocations/new?loanDocumentId=${LOAN}`,
    );
    expect(screen.getByRole("link", { name: "상환 배정 보기" })).toHaveAttribute(
      "href",
      `/allocations?loanDocumentId=${LOAN}`,
    );
    expect(screen.queryByRole("link", { name: /임시 설치/ })).not.toBeInTheDocument();
  });

  it("대여는 승인된 뒤에만 내보내기가 보인다", async () => {
    me = OPERATOR;
    current = loan({ direction: "OUT", approval: { status: "PENDING" } });
    open(`/stock/loans/${LOAN}`);
    await screen.findByRole("table", { name: "품목" });
    expect(screen.queryByRole("link", { name: /내보내기/ })).not.toBeInTheDocument();
  });

  it("기준일 전 대차는 STOCK_ADJUST에게 초기 재고 넣기를 보인다", async () => {
    me = ADJUSTER;
    current = loan({ preCutover: true, direction: "OUT" });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    // 기준일 전 대여는 승인 없이 내보낸다.
    expect(await screen.findByRole("link", { name: /내보내기/ })).toBeVisible();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    expect(screen.getByRole("menuitem", { name: "초기 재고 넣기" })).toHaveAttribute(
      "href",
      `/admin/opening?loanId=${LOAN}`,
    );
  });
});

describe("S-72-receive 차입 받기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open(`/stock/loans/${LOAN}/receive`);
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("받은 품목만 보내고 처리 묶음으로 간다. 다 받은 품목은 없다", async () => {
    me = OPERATOR;
    capture("*/api/v1/loan/:id/receive");
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/receive`);
    const form = await screen.findByRole("form", { name: "차입 받기" });
    expect(within(form).queryByRole("rowgroup", { name: "2번 품목" })).not.toBeInTheDocument();
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    expect(within(form).getByText("받은 수량을 하나 이상 넣어 주세요")).toBeVisible();
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: "받는 위치" })).toHaveFocus(),
    );
    await pick(ui, form, "받는 위치", /A-01/);
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "3");
    // 남은 수량을 넘으면 누르기 전에 그 칸에 보인다.
    expect(within(ups).getByText("3 / 남은 2")).toBeInTheDocument();
    expect(within(ups).getByLabelText("받은 수량")).toHaveAttribute("aria-invalid", "true");
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    expect(sent).toHaveLength(0);

    await ui.clear(within(ups).getByLabelText("받은 수량"));
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 처리 상세가 넘겨받은 알림을 그린다(주소의 상태는 옮긴 화면이 읽자마자 지운다).
    expect(
      await screen.findByText("차입 LN-20261210-000001 받기 처리를 마쳤습니다"),
    ).toBeInTheDocument();
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.body).toMatchObject({
      locationId: A01.id,
      lines: [{ loanLineId: L1, stockCondition: "AVAILABLE", quantity: 2 }],
    });
    expect((sent[0]?.body as { projectId?: string }).projectId).toBeUndefined();
  });

  it("품목을 표로 보이고, 남은 수량 모두 채우기는 수량 품목만 채운다", async () => {
    me = OPERATOR;
    server.use(
      http.get("*/api/v1/product/:id", ({ params }) =>
        ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: params.id === PDU.id }),
      ),
    );
    current = loan({
      lines: [line(L1, 1, UPS), line(L2, 2, PDU, { quantity: 2, movedQuantity: 0 })],
    });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/receive`);
    const form = await screen.findByRole("form", { name: "차입 받기" });
    const table = within(form).getByRole("table", { name: "받을 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["제품", "수량", "남은", "받은 수량", "상태"]);
    await ui.click(within(form).getByRole("button", { name: "남은 수량 모두 채우기" }));
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    expect(within(ups).getByLabelText("받은 수량")).toHaveValue("2");
    // 시리얼 품목은 시리얼을 함께 넣으니 비워 둔다.
    const pdu = within(form).getByRole("rowgroup", { name: "2번 품목" });
    expect(within(pdu).getByLabelText("받은 수량")).toHaveValue("");
    expect(within(pdu).getByLabelText(/^시리얼/)).toBeInTheDocument();
  });

  it("시리얼이 수량보다 많거나 겹치면 시리얼 칸에 보이고 보내지 않는다", async () => {
    me = OPERATOR;
    server.use(
      http.get("*/api/v1/product/:id", ({ params }) =>
        ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: true }),
      ),
    );
    capture("*/api/v1/loan/:id/receive");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/receive`);
    const form = await screen.findByRole("form", { name: "차입 받기" });
    await pick(ui, form, "받는 위치", /A-01/);
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "1");
    const serials = within(ups).getByLabelText(/^시리얼/);
    await ui.type(serials, "SN-1{Enter}SN-2");
    expect(
      within(ups).getByText("시리얼이 수량보다 많습니다 (시리얼 2 / 수량 1)"),
    ).toBeInTheDocument();
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    await waitFor(() => expect(serials).toHaveFocus());
    expect(sent).toHaveLength(0);

    await ui.clear(serials);
    await ui.type(serials, "SN-1");
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({ lines: [{ serials: [{ serialNo: "SN-1" }] }] });
  });

  it.each(["receive", "issue", "temp-install"])(
    "%s: 그대로 두고 나가면 묻지 않고, 넣던 값이 있으면 묻는다",
    async (action) => {
      me = OPERATOR;
      if (action === "issue") {
        current = loan({ direction: "OUT", approval: { status: "APPROVED" } });
      }
      const ui = userEvent.setup();
      const router = open(`/stock/loans/${LOAN}/${action}`);
      await ui.click(await screen.findByRole("link", { name: "취소" }));
      await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
      await act(() => router.navigate(`/stock/loans/${LOAN}/${action}`));
      await ui.type(await screen.findByLabelText("메모"), "급함");
      await ui.click(screen.getByRole("link", { name: "취소" }));
      expect(await screen.findByRole("button", { name: "계속 입력" })).toBeVisible();
      expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}/${action}`);
    },
  );

  it("원물 반환 차입을 고객사 현장으로 받으면 프로젝트를 함께 보낸다", async () => {
    me = OPERATOR;
    capture("*/api/v1/loan/:id/receive");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/receive`);
    const form = await screen.findByRole("form", { name: "차입 받기" });
    await pick(ui, form, "받는 위치", /S-01/);
    expect(within(form).getByRole("combobox", { name: "프로젝트" })).toHaveValue(
      "P-001 본사 전산실",
    );
    expect(within(form).queryByRole("combobox", { name: "상태" })).not.toBeInTheDocument();
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "1");
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({ locationId: SITE.id, projectId: PROJECT.id });
  });

  it("남은 수량을 넘었다고 서버가 막으면 어느 품목인지 알린다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "IN_KIND" });
    capture("*/api/v1/loan/:id/receive", () =>
      fail(400, "LOAN_EXCEEDS_REMAINING", serverMessage("LOAN_EXCEEDS_REMAINING"), {
        details: { lineNo: 1, remainingQuantity: 1, requested: 2 },
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/receive`);
    const form = await screen.findByRole("form", { name: "차입 받기" });
    // 현물 차입은 고객사 현장으로 받지 않는다(INV-40).
    await ui.click(within(form).getByRole("combobox", { name: "받는 위치" }));
    expect(await screen.findByRole("option", { name: /A-01/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /S-01/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("option", { name: /A-01/ }));
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("받은 수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "받기" }));
    expect(
      await screen.findByText(/대차 품목의 남은 수량을 넘습니다 \(1번 품목 남은 1, 요청 2\)/),
    ).toBeInTheDocument();
  });
});

describe("S-72-issue 대여 출고", () => {
  it("빌려 가는 업체의 대여처로 품목을 내보낸다", async () => {
    me = OPERATOR;
    current = loan({ direction: "OUT", approval: { status: "APPROVED" } });
    capture("*/api/v1/loan/:id/issue");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/issue`);
    const form = await screen.findByRole("form", { name: "대여 출고" });
    await pick(ui, form, "대여처 위치", /R-01/);
    expect(
      urls.some(
        (u) =>
          u.searchParams.get("partnerId") === PARTNER.id &&
          u.searchParams.getAll("locationType").join() === "LOAN_OUT",
      ),
    ).toBe(true);
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    // 수량만 넣고 출발 위치를 비우면 그 칸에 까닭을 보인다.
    await ui.type(within(ups).getByLabelText("수량"), "2");
    await ui.click(within(form).getByRole("button", { name: "내보내기" }));
    expect(within(ups).getByText("출발 위치를 골라 주세요")).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await pick(ui, ups, "출발 위치", /A-01/);
    // 자사 소유 정상 재고가 있는 위치를 수량과 함께 보인다.
    expect(within(ups).getByText("이 위치 정상 5")).toBeInTheDocument();
    expect(
      urls.some(
        (u) =>
          u.pathname === "/api/v1/inventory/stock" &&
          u.searchParams.get("productId") === UPS.id &&
          u.searchParams.get("ownerType") === "OWN",
      ),
    ).toBe(true);
    await ui.click(within(form).getByRole("button", { name: "내보내기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({
      toLocationId: RENT.id,
      lines: [{ loanLineId: L1, fromLocationId: A01.id, quantity: 2 }],
    });
  });

  it("고른 위치의 정상 재고보다 많이 넣으면 누르기 전에 그 칸에 보인다", async () => {
    me = OPERATOR;
    current = loan({
      direction: "OUT",
      approval: { status: "APPROVED" },
      lines: [line(L1, 1, UPS, { quantity: 10, remainingQuantity: 10 })],
    });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/issue`);
    const form = await screen.findByRole("form", { name: "대여 출고" });
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await pick(ui, ups, "출발 위치", /A-01/);
    const quantity = within(ups).getByLabelText("수량");
    // 남은 수량(10) 안이지만 A-01에는 5개뿐이다.
    await ui.type(quantity, "6");
    expect(quantity).toHaveAccessibleDescription(/이 위치 정상 재고 5/);
    expect(quantity).toBeInvalid();
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    expect(quantity).toBeValid();
  });

  it("남은 수량은 바로 보이고 모두 채울 수 있으며, 장비를 고른 뒤 출발 위치를 바꾸면 먼저 묻는다", async () => {
    me = OPERATOR;
    server.use(
      http.get("*/api/v1/product/:id", ({ params }) =>
        ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: params.id === PDU.id }),
      ),
      http.get("*/api/v1/warehouse/location", () =>
        page([A01, { ...A01, id: "0195f0b2-0000-7000-8000-000000000104", locationCode: "B-01" }]),
      ),
      http.get("*/api/v1/equipment", () =>
        page([
          {
            id: "0195f0b2-0000-7000-8000-00000000e001",
            serialNo: "SN-PDU",
            ownerType: "OWN",
            product: PDU,
            location: A01,
            status: "IN_STOCK",
          },
        ]),
      ),
    );
    current = loan({
      direction: "OUT",
      approval: { status: "APPROVED" },
      lines: [line(L1, 1, UPS), line(L2, 2, PDU, { quantity: 2, movedQuantity: 0 })],
    });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/issue`);
    const form = await screen.findByRole("form", { name: "대여 출고" });
    const ups = within(form).getByRole("rowgroup", { name: "1번 품목" });
    await ui.type(within(ups).getByLabelText("수량"), "3");
    expect(within(ups).getByText("3 / 남은 2")).toBeInTheDocument();
    await ui.click(within(form).getByRole("button", { name: "남은 수량 모두 채우기" }));
    expect(within(ups).getByLabelText("수량")).toHaveValue("2");
    expect(within(ups).queryByText("3 / 남은 2")).not.toBeInTheDocument();

    const pdu = within(form).getByRole("rowgroup", { name: "2번 품목" });
    await pick(ui, pdu, "출발 위치", /A-01/);
    await ui.click(within(pdu).getByRole("combobox", { name: "장비" }));
    await ui.click(await screen.findByRole("option", { name: /SN-PDU/ }));
    expect(within(pdu).getByText("1대")).toBeInTheDocument();
    // 출발 위치를 바꾸면 고른 장비가 비므로 먼저 묻는다.
    await pick(ui, pdu, "출발 위치", /B-01/);
    const ask = await screen.findByRole("dialog", { name: "출발 위치 바꾸기" });
    expect(ask).toHaveTextContent("2번 품목: A-01");
    expect(ask).toHaveTextContent("B-01");
    expect(ask).toHaveTextContent("고른 장비 1대를 비웁니다");
    await ui.click(within(ask).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(pdu).getByText("1대")).toBeInTheDocument();
    expect(within(pdu).getByRole("combobox", { name: "출발 위치" })).toHaveValue(
      "A-01 1층 선반 (본사 창고)",
    );
    await pick(ui, pdu, "출발 위치", /B-01/);
    await ui.click(
      within(await screen.findByRole("dialog", { name: "출발 위치 바꾸기" })).getByRole("button", {
        name: "출발 위치 바꾸기",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(pdu).getByText("0대")).toBeInTheDocument();
  });

  it("승인되지 않은 대여는 내보내지 않는다", async () => {
    me = OPERATOR;
    current = loan({ direction: "OUT", approval: { status: "PENDING" } });
    open(`/stock/loans/${LOAN}/issue`);
    expect(await screen.findByText("승인된 대여만 내보낼 수 있습니다.")).toBeInTheDocument();
  });
});

describe("S-72-temp-install 임시 설치", () => {
  it("이 대차의 제품을 고객사 현장으로 옮긴다", async () => {
    me = OPERATOR;
    capture("*/api/v1/loan/:id/temp-install");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/temp-install`);
    const form = await screen.findByRole("form", { name: "임시 설치" });
    await pick(ui, form, "고객사 현장", /S-01/);
    const pdu = within(form).getByRole("rowgroup", { name: /PDU/ });
    await pick(ui, pdu, "출발 위치", /A-01/);
    await ui.type(within(pdu).getByLabelText("수량"), "1");
    await ui.click(within(form).getByRole("button", { name: "임시 설치" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({
      projectId: PROJECT.id,
      siteLocationId: SITE.id,
      lines: [{ productId: PDU.id, fromLocationId: A01.id, quantity: 1 }],
    });
  });

  it("시리얼 제품은 이 대차로 받은 빌려준 업체 소유 장비만 고른다", async () => {
    me = OPERATOR;
    let equipmentUrl: URL | undefined;
    server.use(
      http.get("*/api/v1/product/:id", ({ params }) =>
        ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: params.id === UPS.id }),
      ),
      http.get("*/api/v1/equipment", ({ request }) => {
        equipmentUrl = new URL(request.url);
        return page([
          {
            id: "0195f0b2-0000-7000-8000-00000000e001",
            serialNo: "SN-LENT",
            ownerType: "THIRD_PARTY",
            ownerPartner: PARTNER,
          },
          { id: "0195f0b2-0000-7000-8000-00000000e002", serialNo: "SN-OWN", ownerType: "OWN" },
          {
            id: "0195f0b2-0000-7000-8000-00000000e003",
            serialNo: "SN-OTHER",
            ownerType: "THIRD_PARTY",
            ownerPartner: { id: "0195f0b2-0000-7000-8000-0000000000e9", partnerName: "다른 업체" },
          },
        ]);
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/temp-install`);
    const form = await screen.findByRole("form", { name: "임시 설치" });
    const ups = within(form).getByRole("rowgroup", { name: /UPS/ });
    await pick(ui, ups, "출발 위치", /A-01/);
    // 빌려준 업체 소유 재고가 있는 위치를 고른다.
    expect(
      urls.some(
        (u) =>
          u.pathname === "/api/v1/inventory/stock" &&
          u.searchParams.get("ownerType") === "THIRD_PARTY" &&
          u.searchParams.get("ownerPartnerId") === PARTNER.id,
      ),
    ).toBe(true);
    await ui.click(within(ups).getByRole("combobox", { name: "장비" }));
    expect(await screen.findByRole("option", { name: "SN-LENT" })).toBeVisible();
    expect(screen.queryByRole("option", { name: "SN-OWN" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "SN-OTHER" })).not.toBeInTheDocument();
    expect(equipmentUrl?.searchParams.getAll("loanLineId")).toEqual([L1, L2]);
  });

  it("아직 받은 것이 없으면 임시 설치 버튼이 없고 화면도 막는다", async () => {
    me = OPERATOR;
    current = loan({
      lines: [line(L1, 1, UPS, { movedQuantity: 0 }), line(L2, 2, PDU, { movedQuantity: 0 })],
    });
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("link", { name: /받기$/ })).toBeVisible();
    expect(screen.queryByRole("link", { name: /임시 설치$/ })).not.toBeInTheDocument();
    cleanup();
    open(`/stock/loans/${LOAN}/temp-install`);
    expect(await screen.findByText(/아직 받은 품목이 없습니다/)).toBeInTheDocument();
  });

  it("원물 반환이 아닌 차입은 임시 설치하지 않는다", async () => {
    me = OPERATOR;
    current = loan({ settlementMethod: "CONVERT" });
    open(`/stock/loans/${LOAN}/temp-install`);
    expect(await screen.findByText(/원물 반환 방식의 차입만 임시 설치합니다/)).toBeInTheDocument();
  });
});
