import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, periodClosingHandler } from "../../test-handlers";

const PJ = "0195f0b2-0000-7000-8000-0000000000a1";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const LOAN = "0195f0b2-0000-7000-8000-0000000000d2";
const C1 = "0195f0b2-0000-7000-8000-0000000000b1";
const C2 = "0195f0b2-0000-7000-8000-0000000000b2";
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김비용",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const PROJECT = {
  id: PJ,
  projectCode: "P-1",
  projectName: "센터",
  status: "ACTIVE",
  isStock: false,
  documents: [
    {
      id: DOC,
      tradeType: "PURCHASE",
      partner: PARTNER,
      documentNo: "PO-1",
      documentDate: "2026-12-01",
      status: "CONFIRMED",
    },
  ],
  createdAt: "2026-12-01T01:00:00Z",
  updatedAt: "2026-12-01T01:00:00Z",
  version: 1,
};

const SHIPPING = {
  id: C1,
  project: { id: PJ, projectCode: "P-1", projectName: "센터" },
  costType: "SHIPPING",
  amount: "300000.0000",
  currency: "KRW",
  exchangeRate: "1.000000",
  amountKrw: "300000",
  costDate: "2026-12-05",
  tradeDocument: { id: DOC, documentNo: "PO-1", tradeType: "PURCHASE" },
  note: "화물",
  attributionBasis: "COST_DATE",
  attributionPeriod: "2026-12",
  locked: false,
  version: 3,
};

const RENTAL = {
  id: C2,
  project: { id: PJ, projectCode: "P-1", projectName: "센터" },
  costType: "RENTAL",
  amount: "100.0000",
  currency: "USD",
  exchangeRate: "1400.000000",
  exchangeRateDate: "2026-11-30",
  amountKrw: "140000",
  costDate: "2026-11-30",
  loanDocument: { id: LOAN, loanNo: "LN-1", direction: "IN" },
  attributionBasis: "COST_DATE",
  attributionPeriod: "2026-11",
  locked: true,
  version: 0,
};

function loan(extra: Record<string, unknown> = {}) {
  return {
    id: LOAN,
    loanNo: "LN-1",
    direction: "OUT",
    partner: PARTNER,
    settlementMethod: "RETURN_ORIGINAL",
    dueDate: "2026-12-20",
    status: "OPEN",
    preCutover: false,
    approval: { status: "APPROVED" },
    lines: [],
    changes: [],
    settlements: [],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 1,
    ...extra,
  };
}

const FEE = {
  loanDocumentId: LOAN,
  amount: "500000.0000",
  currency: "KRW",
  exchangeRate: "1.000000",
  amountKrw: "500000",
  attributionBasis: "SETTLED_DATE",
  locked: false,
  version: 4,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });

let me: Record<string, unknown> = ME;
let costs: Record<string, unknown>[] = [SHIPPING, RENTAL];
let fee: Record<string, unknown> = FEE;
let currentLoan: Record<string, unknown> = loan();
let urls: URL[] = [];
let sent: { method: string; url: string; body: unknown }[] = [];

async function record(request: Request) {
  sent.push({ method: request.method, url: request.url, body: await request.json() });
}

const CHANGES = [
  {
    id: "c1",
    targetType: "EXTRA_COST",
    targetId: C1,
    targetLabel: "P-1 · 운송 · 2026-12-05",
    link: { type: "PROJECT", id: PJ },
    currencyBefore: "KRW",
    currencyAfter: "USD",
    fields: [
      { field: "amount", oldValue: "250000", newValue: "200" },
      { field: "currency", oldValue: "KRW", newValue: "USD" },
    ],
    reason: "견적 정정",
    changedBy: { name: "김비용" },
    changedAt: "2026-12-09T01:00:00Z",
  },
  {
    id: "c2",
    targetType: "LOAN_FEE",
    targetId: LOAN,
    targetLabel: "LN-1",
    link: { type: "LOAN", id: LOAN },
    currencyBefore: "KRW",
    currencyAfter: "KRW",
    fields: [{ field: "attributionBasis", newValue: "DUE_DATE" }],
    changedAt: "2026-12-09T00:00:00Z",
  },
  {
    id: "c3",
    targetType: "OPENING_COST",
    targetId: "e1",
    targetLabel: "ST-1 · 0123 UPS",
    link: { type: "STOCK_TRANSACTION", id: "t1" },
    currencyBefore: "KRW",
    currencyAfter: "KRW",
    fields: [{ field: "note", oldValue: "견적" }],
    changedAt: "2026-12-08T00:00:00Z",
  },
];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document", () =>
    ok({ items: PROJECT.documents, page: 1, size: 20, totalCount: 1 }),
  ),
  http.get("*/api/v1/project/:id", () => ok(PROJECT)),
  http.get("*/api/v1/allocation", () => ok({ items: [], page: 1, size: 50, totalCount: 0 })),
  http.get("*/api/v1/loan", () =>
    ok({ items: [loan({ direction: "IN", loanNo: "LN-9" })], page: 1, size: 20, totalCount: 1 }),
  ),
  http.get("*/api/v1/loan/:id", () => ok(currentLoan)),
  http.get("*/api/v1/cost/currency", () =>
    ok([
      { code: "KRW", name: "원화", minorUnit: 0, isActive: true },
      { code: "USD", name: "미국 달러", minorUnit: 2, isActive: true },
    ]),
  ),
  http.get("*/api/v1/cost/extra-cost", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ items: costs, page: 1, size: 20, totalCount: costs.length, totalKrw: "440000" });
  }),
  http.post("*/api/v1/cost/extra-cost", async ({ request }) => {
    await record(request);
    return ok(SHIPPING, 201);
  }),
  http.patch("*/api/v1/cost/extra-cost/:id", async ({ request }) => {
    await record(request);
    return ok(SHIPPING);
  }),
  http.delete("*/api/v1/cost/extra-cost/:id", async ({ request }) => {
    await record(request);
    return ok(null);
  }),
  http.get("*/api/v1/cost/loan-fee/:id", ({ request }) => {
    urls.push(new URL(request.url));
    return ok(fee);
  }),
  http.patch("*/api/v1/cost/loan-fee/:id", async ({ request }) => {
    await record(request);
    return ok(fee);
  }),
  http.get("*/api/v1/cost/project/:id/margin", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ projectId: PJ, planned: {}, actual: {}, warnings: [], products: [] });
  }),
  http.get("*/api/v1/cost/change", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ items: CHANGES, page: 1, size: 50, totalCount: CHANGES.length });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  costs = [SHIPPING, RENTAL];
  fee = FEE;
  currentLoan = loan();
  urls = [];
  sent = [];
});
afterAll(() => server.close());

function open(path: string, ...permissions: string[]) {
  me = { ...ME, permissions };
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** 조회를 한 번만 해 보고, 그 조회가 500이다가 다시 시도하면 읽히는지 본다. */
async function retries(api: string, path: string, region: string, ...permissions: string[]) {
  server.use(
    http.get(api, () =>
      HttpResponse.json({ status: 500, code: "INTERNAL_ERROR" }, { status: 500 }),
    ),
  );
  me = { ...ME, permissions };
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
  const section = await screen.findByRole("region", { name: region });
  const alert = await within(section).findByRole("alert");
  server.resetHandlers();
  await userEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
  await waitFor(() => expect(within(section).queryByRole("alert")).not.toBeInTheDocument());
  return section;
}

const called = (path: string) => urls.filter((u) => u.pathname.includes(path));
const EDITOR = ["DOCUMENT_MANAGE", "COST_VIEW", "COST_EDIT"];

describe("S-36 부대비용 (S-31 안)", () => {
  it("COST_VIEW만 있으면 금액·합계·연결 문서·귀속월을 보고 바꿀 수 없다", async () => {
    open(`/projects/${PJ}`, "COST_VIEW");
    const table = await screen.findByRole("table", { name: "부대비용" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("운송");
    expect(rows[1]).toHaveTextContent("300,000");
    expect(within(rows[1]!).getByRole("link", { name: "PO-1" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(rows[2]).toHaveTextContent("1,400 (2026-11-30)");
    expect(rows[2]).toHaveTextContent("2026-11 (마감)");
    expect(within(rows[2]!).getByRole("link", { name: "차입 LN-1" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}`,
    );
    expect(screen.getByText("합계 440,000원 · 2건")).toBeInTheDocument();
    expect(called("extra-cost")[0]!.searchParams.get("projectId")).toBe(PJ);
    expect(screen.queryByRole("button", { name: /부대비용 (넣기|고치기|삭제)/ })).toBeNull();
    expect(screen.getByRole("link", { name: "센터 금액 변경 이력" })).toHaveAttribute(
      "href",
      `/admin/cost-changes?projectId=${PJ}`,
    );
  });

  it("대여료(차입)는 빌려 온 대차 문서를 골라야 넣고, 고른 값을 보낸다", async () => {
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "센터 부대비용 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "부대비용 넣기" });
    await user.click(within(dialog).getByLabelText("종류"));
    await user.click(await screen.findByRole("option", { name: "대여료(차입)" }));
    // 비용 발생일은 오늘로 채워져 열린다.
    expect(within(dialog).getByLabelText("비용 발생일 *")).not.toHaveValue("");
    await user.clear(within(dialog).getByLabelText("비용 발생일 *"));
    await user.type(within(dialog).getByLabelText("비용 발생일 *"), "2026-12-08");
    // 쉼표가 든 금액을 붙여 넣어도 되고, Enter로는 보내지 않는다.
    await user.click(within(dialog).getByLabelText("금액 *"));
    await user.paste("200,000");
    expect(fireEvent.keyDown(within(dialog).getByLabelText("금액 *"), { key: "Enter" })).toBe(
      false,
    );
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText("대여료는 빌려 온 대차 문서를 골라 주세요"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "빌려 온 대차 문서" })).toHaveFocus(),
    );
    expect(sent).toHaveLength(0);

    await user.click(within(dialog).getByRole("combobox", { name: "빌려 온 대차 문서" }));
    await user.click(await screen.findByRole("option", { name: /차입 LN-9/ }));
    await user.click(within(dialog).getByLabelText("연결 거래 문서"));
    await user.click(await screen.findByRole("option", { name: /PO-1/ }));
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.method).toBe("POST");
    expect(sent[0]!.body).toEqual({
      projectId: PJ,
      costType: "RENTAL",
      costDate: "2026-12-08",
      amount: "200000",
      currency: "KRW",
      tradeDocumentId: DOC,
      loanDocumentId: LOAN,
      attributionBasis: "COST_DATE",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("고치기는 사유와 version을 보내고, 귀속월이 마감된 비용은 고치거나 지울 수 없다", async () => {
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    expect(
      await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 고치기" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /2026-11-30 .* 고치기/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "2026-12-05 운송 부대비용 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "부대비용 고치기" });
    const amount = within(dialog).getByLabelText("금액 *");
    expect(amount).toHaveValue("300000");
    await user.clear(amount);
    await user.type(amount, "320000");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByText("사유를 넣어 주세요")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("사유 *"), "견적 정정");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.method).toBe("PATCH");
    expect(sent[0]!.url).toContain(`/extra-cost/${C1}`);
    expect(sent[0]!.body).toEqual({
      costType: "SHIPPING",
      costDate: "2026-12-05",
      amount: "320000",
      currency: "KRW",
      tradeDocumentId: DOC,
      note: "화물",
      attributionBasis: "COST_DATE",
      version: 3,
      reason: "견적 정정",
    });
  });

  it("칸에 붙일 수 없거나 숨은 칸을 짚은 서버 오류도 보인다", async () => {
    server.use(
      http.post("*/api/v1/cost/extra-cost", () =>
        HttpResponse.json(
          {
            status: 400,
            code: "VALIDATION_FAILED",
            message: "입력 내용을 확인해 주세요",
            data: {
              errors: [
                { field: "projectId", code: "INVALID", message: "끝난 프로젝트입니다" },
                { field: "exchangeRate", code: "INVALID", message: "원화는 환율이 없습니다" },
              ],
            },
          },
          { status: 400 },
        ),
      ),
    );
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "센터 부대비용 넣기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 넣기" }));
    await user.type(dialog.getByLabelText("금액 *"), "300000");
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(await dialog.findByText("프로젝트: 끝난 프로젝트입니다")).toBeInTheDocument();
    expect(dialog.getByLabelText("통화")).toHaveAccessibleDescription("원화는 환율이 없습니다");
  });

  it("지우려면 사유를 넣고, 지우면 마진을 다시 부른다", async () => {
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "부대비용 삭제" });
    await user.type(within(dialog).getByLabelText(/사유/), "중복 입력");
    await user.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      method: "DELETE",
      body: { version: 3, reason: "중복 입력" },
    });
    await waitFor(() => expect(called("/margin")).toHaveLength(2));
  });

  it("넣기는 중복 요청 키를 보내고, 응답을 잃으면 같은 키로 다시 보내게 알리며, 닫으면 목록을 다시 읽는다", async () => {
    costs = [];
    const keys: (string | null)[] = [];
    server.use(
      http.post("*/api/v1/cost/extra-cost", ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        costs = [SHIPPING];
        return new HttpResponse(null, { status: 502 });
      }),
    );
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    expect(await screen.findByText("넣은 부대비용이 없습니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "센터 부대비용 넣기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 넣기" }));
    await user.type(dialog.getByLabelText("금액 *"), "300000");
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(
      await dialog.findByText(/프로젝트의 부대비용 목록에서 반영됐는지 먼저 확인해 주세요/),
    ).toBeInTheDocument();
    expect(dialog.getByLabelText("금액 *")).toHaveValue("300000");
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    await user.click(dialog.getByRole("button", { name: "취소" }));
    expect(
      await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 고치기" }),
    ).toBeInTheDocument();
    expect(called("/margin")).toHaveLength(2);
  });

  it("삭제 응답을 잃은 뒤 닫으면 목록을 다시 읽는다", async () => {
    costs = [SHIPPING];
    server.use(
      http.delete("*/api/v1/cost/extra-cost/:id", () => {
        costs = [];
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 삭제" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 삭제" }));
    await user.type(dialog.getByLabelText(/사유/), "중복 입력");
    await user.click(dialog.getByRole("button", { name: "삭제" }));
    expect(await dialog.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("넣은 부대비용이 없습니다.")).toBeInTheDocument();
  });

  it.each([
    { button: "고치기", confirm: "저장", method: "patch" as const },
    { button: "삭제", confirm: "삭제", method: "delete" as const },
  ])(
    "$button 대화상자가 충돌하면 최신 내용 다시 보기로 목록을 다시 읽어 새 version으로 보낸다",
    async ({ button, confirm, method }) => {
      costs = [SHIPPING];
      server.use(
        http[method]("*/api/v1/cost/extra-cost/:id", async ({ request }) => {
          await record(request);
          if (sent.length > 1) return ok(SHIPPING);
          costs = [{ ...SHIPPING, note: "다른 사람 메모", version: 7 }];
          return HttpResponse.json(
            {
              status: 409,
              code: "VERSION_CONFLICT",
              message: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
              data: null,
            },
            { status: 409 },
          );
        }),
      );
      const user = userEvent.setup();
      open(`/projects/${PJ}`, ...EDITOR);
      const name = `2026-12-05 운송 부대비용 ${button}`;
      await user.click(await screen.findByRole("button", { name }));
      let dialog = within(await screen.findByRole("dialog"));
      await user.type(dialog.getByLabelText(/사유/), "정정");
      await user.click(dialog.getByRole("button", { name: confirm }));
      const reload = await dialog.findByRole("button", { name: "최신 내용 다시 보기" });
      expect(dialog.queryByRole("button", { name: confirm })).not.toBeInTheDocument();
      await user.click(reload);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(await screen.findByText("다른 사람 메모")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name }));
      dialog = within(await screen.findByRole("dialog"));
      await user.type(dialog.getByLabelText(/사유/), "정정");
      await user.click(dialog.getByRole("button", { name: confirm }));
      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent.map((s) => (s.body as { version: number }).version)).toEqual([3, 7]);
    },
  );
});

describe("S-72 대여료", () => {
  it("빌려준 대차는 대여료를 보고, 고치려면 사유와 version을 보낸다", async () => {
    const user = userEvent.setup();
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    const region = await screen.findByRole("region", { name: "대여료" });
    expect(await within(region).findByText("500,000 KRW")).toBeInTheDocument();
    expect(within(region).getByText("정산 전")).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "대여료 변경 이력" })).toHaveAttribute(
      "href",
      `/admin/cost-changes?targetId=${LOAN}`,
    );

    await user.click(screen.getByRole("button", { name: "대여 LN-1 대여료 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "대여료 고치기" });
    await user.click(within(dialog).getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "기한 · 2026-12-20" }));
    await user.type(within(dialog).getByLabelText("사유 *"), "계약 변경");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      amount: "500000",
      currency: "KRW",
      attributionBasis: "DUE_DATE",
      version: 4,
      reason: "계약 변경",
    });
  });

  it("넣은 대여료가 없으면 사유 없이 넣는다", async () => {
    fee = { loanDocumentId: LOAN, locked: false };
    const user = userEvent.setup();
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    expect(await screen.findByText("넣은 대여료가 없습니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "대여 LN-1 대여료 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "대여료 넣기" });
    expect(within(dialog).queryByLabelText(/^사유/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("대여료 *"), "450000");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      amount: "450000",
      currency: "KRW",
      attributionBasis: "SETTLED_DATE",
    });
  });

  it("고치는 사이 대여료를 다시 읽어도 넣던 값과 연 때의 version을 지키고, 충돌하면 다시 보게 한다", async () => {
    server.use(
      http.patch("*/api/v1/cost/loan-fee/:id", async ({ request }) => {
        await record(request);
        return HttpResponse.json(
          {
            status: 409,
            code: "VERSION_CONFLICT",
            message: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
            data: null,
          },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "대여 LN-1 대여료 고치기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "대여료 고치기" }));
    await user.clear(dialog.getByLabelText("대여료 *"));
    await user.type(dialog.getByLabelText("대여료 *"), "450000");
    await user.type(dialog.getByLabelText("사유 *"), "계약 변경");

    // 다른 사람이 고쳤고, 창으로 돌아와 다시 읽었다.
    fee = { ...FEE, amount: "600000.0000", version: 5 };
    window.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("600,000 KRW")).toBeInTheDocument();
    expect(dialog.getByLabelText("대여료 *")).toHaveValue("450000");
    expect(dialog.getByLabelText("사유 *")).toHaveValue("계약 변경");

    await user.click(dialog.getByRole("button", { name: "저장" }));
    await user.click(await dialog.findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(sent[0]!.body).toMatchObject({ amount: "450000", version: 4 });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "대여 LN-1 대여료 고치기" }));
    const again = within(await screen.findByRole("dialog", { name: "대여료 고치기" }));
    expect(again.getByLabelText("대여료 *")).toHaveValue("600000");
  });

  it("기한이 없는 대여는 기한 기준을 고를 수 없다", async () => {
    currentLoan = loan({ dueDate: null });
    fee = { loanDocumentId: LOAN, locked: false };
    const user = userEvent.setup();
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "대여 LN-1 대여료 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "대여료 넣기" });
    await user.click(within(dialog).getByRole("combobox", { name: "귀속 기준" }));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["마지막 정산일 · 아직 없음", "직접 고름"]);
  });

  it("취소된 대여는 대여료를 보기만 한다", async () => {
    currentLoan = loan({ status: "CANCELLED" });
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    expect(await screen.findByText("500,000 KRW")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /대여료 (넣기|고치기)/ })).toBeNull();
  });

  it("빌려 온 대차는 연결한 비용과 합계를 본다", async () => {
    currentLoan = loan({ direction: "IN" });
    costs = [RENTAL];
    open(`/stock/loans/${LOAN}`, "COST_VIEW");
    const table = await screen.findByRole("table", { name: "대여료 비용" });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("100.00 USD");
    expect(within(table).getByRole("link", { name: "P-1 센터" })).toHaveAttribute(
      "href",
      `/projects/${PJ}`,
    );
    expect(called("extra-cost")[0]!.searchParams.get("loanDocumentId")).toBe(LOAN);
    expect(called("loan-fee")).toHaveLength(0);
  });
});

describe("U4 마감된 달의 부대비용·대여료", () => {
  const closedIn = (...periods: string[]) =>
    http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
      ok({
        period: params.period,
        status: periods.includes(params.period as string) ? "CLOSED" : "OPEN",
      }),
    );

  it("U4-19 부대비용은 귀속월을 늘 보이고, 마감된 달이면 저장하기 전에 막는다", async () => {
    server.use(closedIn("2026-11"));
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "센터 부대비용 넣기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 넣기" }));
    const costDate = dialog.getByLabelText("비용 발생일 *");
    await user.clear(costDate);
    await user.type(costDate, "2026-11-20");
    await user.type(dialog.getByLabelText("금액 *"), "300000");
    await waitFor(() =>
      expect(dialog.getByLabelText("귀속 기준")).toHaveAccessibleDescription(
        "2026-11은 마감돼 이 달로 넣을 수 없습니다",
      ),
    );
    expect(dialog.getByLabelText("귀속 기준")).toHaveTextContent(
      "비용 발생일 · 2026-11-20 (2026-11 마감)",
    );
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();

    await user.clear(costDate);
    await user.type(costDate, "2026-12-08");
    await waitFor(() =>
      expect(dialog.getByLabelText("귀속 기준")).toHaveAccessibleDescription(
        "귀속월 2026-12. 그 달이 마감되면 바꿀 수 없습니다",
      ),
    );
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ costDate: "2026-12-08", attributionBasis: "COST_DATE" });
  });

  it("U4-19 부대비용을 고치는 사이 그 달이 마감되면 보내기 직전에 알고 보내지 않는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(
      await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 고치기" }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "견적 정정");
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());

    status = "CLOSED";
    await user.click(dialog.getByRole("button", { name: "저장" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it("원래 귀속월이 마감된 부대비용은 열린 달로 옮길 수 없다", async () => {
    server.use(closedIn("2026-12"));
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(
      await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 고치기" }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 고치기" }));
    await user.type(dialog.getByLabelText("사유 *"), "귀속 정정");
    await user.click(dialog.getByLabelText("귀속 기준"));
    await user.click(await screen.findByRole("option", { name: "직접 고름" }));
    await user.type(dialog.getByLabelText("귀속일 *"), "2026-11-15");
    expect(
      await dialog.findByText("귀속월 2026-11. 그 달이 마감되면 바꿀 수 없습니다"),
    ).toBeInTheDocument();
    expect(
      within(dialog.getByRole("alert")).getByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it("삭제 확인을 띄워 둔 사이 귀속월이 마감되면 보내기 직전에 알고 지우지 않으며, 닫으면 목록을 다시 읽는다", async () => {
    let status = "OPEN";
    server.use(
      http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
        ok({ period: params.period, status }),
      ),
    );
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 삭제" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 삭제" }));
    await user.type(dialog.getByLabelText(/사유/), "중복 입력");
    await waitFor(() => expect(dialog.getByRole("button", { name: "삭제" })).toBeEnabled());

    status = "CLOSED";
    await user.click(dialog.getByRole("button", { name: "삭제" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "삭제" })).toBeDisabled();
    expect(sent).toHaveLength(0);

    const before = called("/extra-cost").length;
    await user.click(dialog.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(called("/extra-cost").length).toBeGreaterThan(before));
  });

  it("삭제 확인을 열 때 귀속월이 이미 마감됐으면 지우기를 막는다", async () => {
    server.use(closedIn("2026-12"));
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    await user.click(await screen.findByRole("button", { name: "2026-12-05 운송 부대비용 삭제" }));
    const dialog = within(await screen.findByRole("dialog", { name: "부대비용 삭제" }));
    expect(
      await dialog.findByText(
        "2026-12이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
      ),
    ).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "삭제" })).toBeDisabled();
  });

  it("U4-20 귀속월이 마감된 부대비용은 버튼 자리에 잠김과 까닭을 보인다", async () => {
    const user = userEvent.setup();
    open(`/projects/${PJ}`, ...EDITOR);
    const table = await screen.findByRole("table", { name: "부대비용" });
    await within(table).findByText("2026-11 (마감)");
    const row = within(table).getAllByRole("row")[2]!;
    expect(within(row).queryByRole("button")).toBeNull();
    await user.hover(within(row).getByText("잠김"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "2026-11이 마감돼 고칠 수 없습니다. 고치려면 월 마감 담당에게 해제를 요청하세요",
    );
  });

  it("U4-19 대여료는 마감된 달로 처음 넣을 수 없어 미리 막고, 고르는 칸에 기준의 날짜를 보인다", async () => {
    server.use(closedIn("2026-11"));
    fee = { loanDocumentId: LOAN, locked: false };
    currentLoan = loan({
      settlements: [
        { id: "s1", status: "POSTED", settledDate: "2026-11-25", quantity: 1 },
        { id: "s2", status: "CANCELLED", settledDate: "2026-12-02", quantity: 1 },
      ],
    });
    const user = userEvent.setup();
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    await user.click(await screen.findByRole("button", { name: "대여 LN-1 대여료 넣기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "대여료 넣기" }));
    await user.type(dialog.getByLabelText("대여료 *"), "450000");
    // 마지막 정산일은 반영된 정산 중 가장 늦은 날이다(취소된 정산은 넣지 않는다).
    await waitFor(() =>
      expect(dialog.getByLabelText("귀속 기준")).toHaveAccessibleDescription(
        "2026-11은 마감돼 이 달로 넣을 수 없습니다",
      ),
    );
    expect(dialog.queryByLabelText("금액을 다시 확인했습니다")).toBeNull();
    expect(dialog.getByRole("button", { name: "저장" })).toBeDisabled();

    await user.click(dialog.getByLabelText("귀속 기준"));
    expect(
      screen.getByRole("option", { name: "마지막 정산일 · 2026-11-25 (2026-11 마감)" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "기한 · 2026-12-20" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "저장" })).toBeEnabled());
    await user.click(dialog.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ amount: "450000", attributionBasis: "DUE_DATE" });
  });

  it("U4-20 귀속월이 마감된 대여료는 고치기 대신 잠김을 보인다", async () => {
    fee = { ...FEE, attributionPeriod: "2026-11", locked: true };
    open(`/stock/loans/${LOAN}`, "STOCK_OPERATE", "COST_VIEW", "COST_EDIT");
    const region = await screen.findByRole("region", { name: "대여료" });
    expect(await within(region).findByText("잠김")).toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: /대여료 (넣기|고치기)/ })).toBeNull();
  });
});

describe("금액 칸을 못 읽으면", () => {
  it("프로젝트의 부대비용·마진은 그 칸에서 다시 시도한다", async () => {
    const path = `/projects/${PJ}`;
    const costs = await retries("*/api/v1/cost/extra-cost", path, "부대비용", "COST_VIEW");
    expect(await within(costs).findByRole("table", { name: "부대비용" })).toBeInTheDocument();
    cleanup();
    const margin = await retries(
      "*/api/v1/cost/project/:id/margin",
      path,
      "금액·마진",
      "COST_VIEW",
    );
    expect(await within(margin).findByRole("table", { name: "마진 합계" })).toBeInTheDocument();
  });

  it("대차의 대여료·대여료 비용은 그 칸에서 다시 시도한다", async () => {
    const path = `/stock/loans/${LOAN}`;
    const section = await retries("*/api/v1/cost/loan-fee/:id", path, "대여료", "COST_VIEW");
    expect(await within(section).findByText("500,000 KRW")).toBeInTheDocument();
    cleanup();
    currentLoan = loan({ direction: "IN" });
    const rental = await retries("*/api/v1/cost/extra-cost", path, "대여료 비용", "COST_VIEW");
    expect(await within(rental).findByRole("table", { name: "대여료 비용" })).toBeInTheDocument();
  });
});

describe("S-87 금액 변경 이력", () => {
  it("COST_VIEW가 없으면 화면을 보여 주지 않는다", async () => {
    open("/admin/cost-changes", "AUDIT_VIEW");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(called("cost/change")).toHaveLength(0);
  });

  it("한 번에 바꾼 항목을 한 건으로 묶고 금액에 통화를 붙이며 대상 화면으로 링크한다", async () => {
    open("/admin/cost-changes", "COST_VIEW");
    const table = await screen.findByRole("table", { name: "금액 변경 이력" });
    await within(table).findByText("견적 정정");
    const rows = within(table).getAllByRole("row").slice(1);
    const cells = (i: number) =>
      within(rows[i]!)
        .getAllByRole("cell")
        .map((c) => c.textContent);
    expect(cells(0).slice(1)).toEqual([
      "부대비용 · P-1 · 운송 · 2026-12-05",
      "금액",
      "250,000 KRW",
      "200 USD",
      "견적 정정",
      "김비용",
    ]);
    expect(within(rows[0]!).getByRole("link")).toHaveAttribute("href", `/projects/${PJ}`);
    // 같은 건의 둘째 줄은 항목·전·후만 있다(바꾼 때·대상·사유·바꾼 사람은 첫 줄에 합쳤다).
    expect(cells(1)).toEqual(["통화", "KRW", "USD"]);
    expect(cells(2).slice(1, 5)).toEqual(["대여료 · LN-1", "귀속 기준", "—", "기한"]);
    expect(within(rows[2]!).getByRole("link")).toHaveAttribute("href", `/stock/loans/${LOAN}`);
    expect(cells(3).slice(2, 5)).toEqual(["평가 근거", "견적", "—"]);
    expect(within(rows[3]!).getByRole("link")).toHaveAttribute("href", "/stock/transactions/t1");
  });

  it("대상 종류·바꾼 날을 조회 조건으로 넘기고, 프로젝트만 보다가 넓힌다", async () => {
    const user = userEvent.setup();
    open(`/admin/cost-changes?projectId=${PJ}`, "COST_VIEW");
    expect(
      await screen.findByText("이 프로젝트의 단가·부대비용·대여료의 변경 이력만 봅니다."),
    ).toBeInTheDocument();
    expect(called("cost/change").at(-1)!.searchParams.get("projectId")).toBe(PJ);

    await user.click(screen.getByLabelText("대상"));
    await user.click(await screen.findByRole("option", { name: "부대비용" }));
    await waitFor(() =>
      expect(called("cost/change").at(-1)!.searchParams.get("targetType")).toBe("EXTRA_COST"),
    );
    await user.type(screen.getByLabelText("바꾼 날부터"), "2026-12-01{Enter}");
    await waitFor(() =>
      expect(called("cost/change").at(-1)!.searchParams.get("changedFrom")).toBe("2026-12-01"),
    );

    await user.click(screen.getByRole("button", { name: "모든 이력 보기" }));
    await waitFor(() =>
      expect(called("cost/change").at(-1)!.searchParams.get("projectId")).toBeNull(),
    );
    expect(called("cost/change").at(-1)!.searchParams.get("targetType")).toBe("EXTRA_COST");
  });

  it("대상 하나만 볼 때는 그 대상의 이름을 보인다", async () => {
    open("/admin/cost-changes?targetId=c1", "COST_VIEW");
    expect(
      await screen.findByText("부대비용 P-1 · 운송 · 2026-12-05의 변경 이력만 봅니다."),
    ).toBeInTheDocument();
    expect(called("cost/change").at(-1)!.searchParams.get("targetId")).toBe("c1");
  });
});
