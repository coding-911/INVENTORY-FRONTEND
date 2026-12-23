import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const DOC = "0195f0b2-0000-7000-8000-0000000000a5";
const TL1 = "0195f0b2-0000-7000-8000-0000000000a6";
const E1 = "0195f0b2-0000-7000-8000-00000000e001";
const E2 = "0195f0b2-0000-7000-8000-00000000e002";
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000e9",
  projectCode: "P-1",
  projectName: "데이터센터",
};
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };
const SITE = {
  id: "0195f0b2-0000-7000-8000-000000000102",
  locationCode: "S-01",
  locationName: "고객사 현장",
  locationType: "CUSTOMER_SITE",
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
const CORRECTOR = { ...ME, permissions: ["STOCK_OPERATE", "RECORD_CORRECT"] };

function line(id: string, lineNo: number, product: object, extra: Record<string, unknown> = {}) {
  return {
    id,
    lineNo,
    product,
    quantity: 2,
    movedQuantity: 2,
    settledQuantity: 0,
    remainingQuantity: 0,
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
    lines: [line(L1, 1, UPS), line(L2, 2, PDU)],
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

const INSTALLED = [E1, E2].map((id, i) => ({
  id,
  serialNo: `SN-${i + 1}`,
  product: UPS,
  status: "TEMP_INSTALLED",
  currentLocation: SITE,
  project: PROJECT,
}));

let me: Record<string, unknown> = ME;
let current: Record<string, unknown> = loan();
let urls: URL[] = [];
let sent: { path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/loan/:id", () => ok(current)),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok({ ...(params.id === UPS.id ? UPS : PDU), serialManaged: params.id === UPS.id }),
  ),
  http.get("*/api/v1/warehouse/location", () => page([SITE])),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page(INSTALLED);
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ id: DOC, documentNo: "SO-0001", documentDate: "2026-12-09" }]);
  }),
  http.get("*/api/v1/project/trade-document/:id", () =>
    ok({
      id: DOC,
      documentNo: "SO-0001",
      lines: [
        { id: TL1, lineNo: 1, product: UPS, route: "WAREHOUSE", quantity: 5, remainingQuantity: 5 },
        {
          id: "0195f0b2-0000-7000-8000-0000000000a7",
          lineNo: 2,
          product: UPS,
          route: "DIRECT",
          quantity: 1,
          remainingQuantity: 1,
        },
      ],
    }),
  ),
  http.post("*/api/v1/loan/:id/settlement-method", async ({ request }) => {
    sent.push({
      path: new URL(request.url).pathname,
      body: await request.json(),
      key: request.headers.get("Idempotency-Key"),
    });
    return ok(current);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  current = loan();
  urls = [];
  sent = [];
});
afterAll(() => server.close());

/** retry가 false면 조회가 실패한 것을 바로 본다(기본은 세 번 더 읽은 뒤다). */
function open(path: string, retry?: false) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** 상세의 "더 보기"(있으면 열어서)에 정산 방식 바꾸기가 없다. */
async function expectNoMethodItem() {
  const more = screen.queryByRole("button", { name: "더 보기" });
  if (more) await userEvent.setup().click(more);
  expect(screen.queryByRole("menuitem", { name: "정산 방식 바꾸기" })).not.toBeInTheDocument();
}

describe("S-72-method 정산 방식 바꾸기", () => {
  it("STOCK_OPERATE만 있으면 상세에 버튼이 없고 화면도 막는다", async () => {
    me = OPERATOR;
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("link", { name: "차입 LN-20261210-000001 수정" })).toBeVisible();
    await expectNoMethodItem();
  });

  it("권한이 없으면 화면을 보여 주지 않는다", async () => {
    me = OPERATOR;
    open(`/stock/loans/${LOAN}/settlement-method`);
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("정산한 수량이 있으면 버튼이 없고, 바꾼 이력은 방식 이름으로 보인다", async () => {
    me = CORRECTOR;
    current = loan({
      lines: [line(L1, 1, UPS, { settledQuantity: 1 }), line(L2, 2, PDU)],
      changes: [
        {
          field: "settlementMethod",
          oldValue: "IN_KIND",
          newValue: "RETURN_ORIGINAL",
          reason: "고객이 돌려준다고 함",
          changedAt: "2026-12-10T02:00:00Z",
          changedBy: { name: "김정정" },
        },
      ],
    });
    open(`/stock/loans/${LOAN}`);
    const history = await screen.findByRole("table", { name: "변경 이력" });
    const row = within(history).getByRole("row", { name: /정산 방식/ });
    expect(within(row).getByText("현물")).toBeVisible();
    expect(within(row).getByText("원물 반환")).toBeVisible();
    await expectNoMethodItem();
  });

  it("방식만 바꾸면 사유와 version만 보내고 상세로 돌아간다", async () => {
    me = CORRECTOR;
    current = loan({ settlementMethod: "IN_KIND" });
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}`);
    await ui.click(await screen.findByRole("button", { name: "더 보기" }));
    await ui.click(screen.getByRole("menuitem", { name: "정산 방식 바꾸기" }));
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    expect(within(form).queryByRole("radio", { name: /^현물/ })).not.toBeInTheDocument();
    expect(within(form).getByText(/차입 상환 배정이 있으면/)).toBeVisible();

    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    expect(within(form).getByText("새 정산 방식을 골라 주세요")).toBeVisible();
    await waitFor(() =>
      expect(within(form).getByRole("radio", { name: /^거래 전환/ })).toHaveFocus(),
    );
    expect(sent).toHaveLength(0);

    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "고객이 사기로 함");
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toEqual({
      settlementMethod: "CONVERT",
      reason: "고객이 사기로 함",
      version: 1,
    });
    expect(sent[0]?.key).toBeTruthy();
    expect(urls.some((u) => u.pathname.endsWith("/equipment"))).toBe(false);
    // 저장한 뒤에는 묻지 않고 옮긴 화면에서 알린다.
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
    expect(
      await screen.findByText("차입 LN-20261210-000001 정산 방식을 바꿨습니다"),
    ).toBeInTheDocument();
  });

  it("방식이나 사유를 넣은 뒤 취소하면 묻고, 나가면 상세로 간다", async () => {
    me = CORRECTOR;
    current = loan({ settlementMethod: "IN_KIND" });
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.click(within(form).getByRole("link", { name: "취소" }));
    await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
  });

  it("보낸 뒤 폼을 고쳐도 서버가 짚은 줄을 보낸 때의 이름으로 알린다", async () => {
    me = CORRECTOR;
    server.use(
      http.post("*/api/v1/loan/:id/settlement-method", () =>
        HttpResponse.json(
          {
            status: 400,
            code: "INVALID_INPUT",
            message: "입력값을 확인해 주세요",
            data: {
              errors: [
                {
                  field: "lines[1].quantity",
                  code: "EXCEEDS",
                  message: "설치한 수량보다 많습니다",
                },
              ],
            },
          },
          { status: 400 },
        ),
      ),
      http.get("*/api/v1/project/trade-document/:id", () =>
        ok({
          id: DOC,
          documentNo: "SO-0001",
          lines: [UPS, PDU].map((product, i) => ({
            id: `trade-line-${i}`,
            lineNo: i + 1,
            product,
            route: "WAREHOUSE",
            quantity: 5,
            remainingQuantity: 5,
          })),
        }),
      ),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "사기로 함");
    await within(form).findByRole("group", { name: "0123 UPS 임시 설치 장비" });
    const pdu = within(form).getByRole("group", { name: "2번 품목" });
    await ui.type(within(pdu).getByLabelText("임시 설치 수량"), "1");
    await ui.click(within(pdu).getByRole("combobox", { name: "고객사 현장" }));
    await ui.click(await screen.findByRole("option", { name: /S-01/ }));
    await ui.click(within(form).getByRole("combobox", { name: "매출서" }));
    await ui.click(await screen.findByRole("option", { name: /SO-0001/ }));
    await within(pdu).findByDisplayValue("2번 · 잔량 5");
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    const line = "2번 품목: 설치한 수량보다 많습니다";
    expect(await within(form).findByText(line)).toBeVisible();
    await ui.clear(within(pdu).getByLabelText("임시 설치 수량"));
    expect(within(form).getByText(line)).toBeVisible();
  });

  it("원물 반환을 현물로 바꾸면 임시 설치 장비를 모두 매출 납품으로 보낸다", async () => {
    me = CORRECTOR;
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^현물/ }));
    await ui.type(within(form).getByLabelText(/사유/), "고객이 계속 씀");

    const group = await within(form).findByRole("group", { name: "0123 UPS 임시 설치 장비" });
    expect(within(group).getByText(/SN-1, SN-2 \(2대\)/)).toBeVisible();
    const equipment = urls.find((u) => u.pathname.endsWith("/equipment"))!;
    expect(equipment.searchParams.getAll("status")).toEqual(["TEMP_INSTALLED"]);
    expect(equipment.searchParams.getAll("loanLineId")).toEqual([L1, L2]);

    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    expect(within(form).getByText("매출서를 골라 주세요")).toBeVisible();

    await ui.click(within(form).getByRole("combobox", { name: "매출서" }));
    await ui.click(await screen.findByRole("option", { name: /SO-0001/ }));
    const documents = urls.find((u) => u.pathname.endsWith("/trade-document"))!;
    expect(documents.searchParams.get("projectId")).toBe(PROJECT.id);
    expect(documents.searchParams.getAll("tradeType")).toEqual(["SALES"]);
    // 직납 품목은 빼므로 창고 경로 품목 하나가 자동으로 골라진다.
    expect(await within(group).findByDisplayValue("1번 · 잔량 5")).toBeVisible();

    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toMatchObject({
      settlementMethod: "IN_KIND",
      reason: "고객이 계속 씀",
      version: 1,
      tradeDocumentId: DOC,
      lines: [{ tradeLineId: TL1, locationId: SITE.id, quantity: 2, equipmentIds: [E1, E2] }],
    });
    expect((sent[0]?.body as { businessDate?: string }).businessDate).toBeTruthy();
  });

  it("방식만 바꾼 응답을 못 받으면 처리 이력이 아닌 대차 상세를 새 탭으로 열게 한다", async () => {
    me = CORRECTOR;
    current = loan({ settlementMethod: "IN_KIND" });
    server.use(http.post("*/api/v1/loan/:id/settlement-method", () => HttpResponse.error()));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "고객이 사기로 함");
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    expect(
      await within(form).findByText(/처리됐는지 알 수 없습니다\. 대차 상세에서 반영됐는지/),
    ).toBeInTheDocument();
    expect(within(form).getByRole("link", { name: "대차 상세 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}`,
    );
    expect(within(form).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
  });

  it("임시 설치분을 납품으로 바꾼 응답을 못 받으면 그 납품이 남는 처리 이력을 열게 한다", async () => {
    me = CORRECTOR;
    server.use(http.post("*/api/v1/loan/:id/settlement-method", () => HttpResponse.error()));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^현물/ }));
    await ui.type(within(form).getByLabelText(/사유/), "고객이 계속 씀");
    const group = await within(form).findByRole("group", { name: "0123 UPS 임시 설치 장비" });
    await ui.click(within(form).getByRole("combobox", { name: "매출서" }));
    await ui.click(await screen.findByRole("option", { name: /SO-0001/ }));
    expect(await within(group).findByDisplayValue("1번 · 잔량 5")).toBeVisible();
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    expect(
      await within(form).findByRole("link", { name: "처리 이력 새 탭으로 열기" }),
    ).toHaveAttribute("href", "/stock/transactions");
    expect(within(form).queryByRole("link", { name: /대차 상세/ })).not.toBeInTheDocument();
  });

  it("임시 설치 장비를 못 읽었으면 없다고 하지 않고, 다시 시도하면 보인다", async () => {
    me = CORRECTOR;
    current = loan({ lines: [line(L1, 1, UPS)] });
    let down = true;
    server.use(
      http.get("*/api/v1/equipment", () =>
        down ? new HttpResponse("Bad Gateway", { status: 502 }) : page(INSTALLED),
      ),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`, false);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^현물/ }));
    const retry = await within(form).findByRole("button", { name: "다시 시도" });
    expect(within(form).queryByText(/임시 설치된 장비가 없습니다/)).not.toBeInTheDocument();
    down = false;
    await ui.click(retry);
    expect(
      await within(form).findByRole("group", { name: "0123 UPS 임시 설치 장비" }),
    ).toBeInTheDocument();
  });

  it("연 뒤에 문서를 다시 읽어 와도 연 때의 방식과 version으로 보낸다", async () => {
    me = CORRECTOR;
    current = loan({ settlementMethod: "IN_KIND" });
    let reads = 0;
    server.use(
      http.get("*/api/v1/loan/:id", () => {
        reads += 1;
        return ok(current);
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "사기로 함");
    current = loan({ settlementMethod: "RETURN_ORIGINAL", version: 2 });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(reads).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(form).getByText("현물")).toBeVisible();
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toEqual({
      settlementMethod: "CONVERT",
      reason: "사기로 함",
      version: 1,
    });
    focusManager.setFocused(undefined);
  });

  it("다른 사람이 먼저 고쳤으면 최신 내용이 있는 대차 상세로 보낸다", async () => {
    me = CORRECTOR;
    current = loan({ settlementMethod: "IN_KIND" });
    server.use(
      http.post("*/api/v1/loan/:id/settlement-method", () =>
        HttpResponse.json(
          { status: 409, code: "VERSION_CONFLICT", message: "먼저 수정", data: null },
          { status: 409 },
        ),
      ),
    );
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "사기로 함");
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    const again = await within(form).findByRole("button", { name: "최신 내용 다시 보기" });
    expect(
      within(form).queryByRole("button", { name: "정산 방식 바꾸기" }),
    ).not.toBeInTheDocument();
    await ui.click(again);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
  });

  it("수량 제품은 현장과 수량을 넣은 것만 보내고, 비우면 넣지 않는다", async () => {
    me = CORRECTOR;
    server.use(http.get("*/api/v1/equipment", () => page([])));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/settlement-method`);
    const form = await screen.findByRole("form", { name: "정산 방식 바꾸기" });
    await ui.click(within(form).getByRole("radio", { name: /^거래 전환/ }));
    await ui.type(within(form).getByLabelText(/사유/), "사기로 함");
    const pdu = await within(form).findByRole("group", { name: "2번 품목" });
    await ui.type(within(pdu).getByLabelText("임시 설치 수량"), "1");
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    expect(within(pdu).getByText("고객사 현장을 골라 주세요")).toBeVisible();

    await ui.click(within(pdu).getByRole("combobox", { name: "고객사 현장" }));
    await ui.click(await screen.findByRole("option", { name: /S-01/ }));
    await ui.click(within(form).getByRole("combobox", { name: "매출서" }));
    await ui.click(await screen.findByRole("option", { name: /SO-0001/ }));
    await ui.click(within(form).getByRole("button", { name: "정산 방식 바꾸기" }));
    // 문서에 PDU 품목이 없다.
    expect(await within(pdu).findByText("매출 품목을 골라 주세요")).toBeVisible();
    expect(sent).toHaveLength(0);
  });
});
