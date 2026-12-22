import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { approverHandler, APPROVERS, layoutHandlers, serverMessage } from "../../test-handlers";

const LOAN = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const OTHER = { id: "0195f0b2-0000-7000-8000-0000000000e3", partnerName: "한빛전자" };
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };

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
    movedQuantity: 0,
    settledQuantity: 0,
    remainingQuantity: 3,
    note: "",
    ...extra,
  };
}

function loan(extra: Record<string, unknown> = {}) {
  return {
    id: LOAN,
    loanNo: "LN-20261209-000001",
    direction: "OUT",
    partner: PARTNER,
    settlementMethod: "RETURN_ORIGINAL",
    dueDate: "2026-12-01",
    overdueDays: 8,
    status: "OPEN",
    preCutover: false,
    approval: { status: "PENDING" },
    note: "",
    lines: [line(L1, 1, UPS), line(L2, 2, PDU, { quantity: 2, remainingQuantity: 2 })],
    changes: [
      {
        field: "partnerId",
        oldValue: "한빛전자",
        newValue: "버티브코리아",
        changedBy: { name: "김재고" },
        changedAt: "2026-12-09T01:00:00Z",
      },
      { field: "deleted", oldValue: "true", newValue: "false", changedAt: "2026-12-09T02:00:00Z" },
      {
        field: "approvalStatus",
        oldValue: "PENDING",
        newValue: "PENDING",
        changedAt: "2026-12-09T03:00:00Z",
      },
    ],
    createdAt: "2026-12-09T00:00:00Z",
    updatedAt: "2026-12-09T03:00:00Z",
    version: 4,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = serverMessage(code), data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let current: Record<string, unknown> = loan();
let urls: URL[] = [];
let sent: { method: string; path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/loan", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ ...current, changes: undefined }]);
  }),
  http.get("*/api/v1/loan/:id", () => ok(current)),
  http.get("*/api/v1/partner", () => page([PARTNER, OTHER])),
  http.get("*/api/v1/product", () => page([UPS, PDU])),
  http.get("*/api/v1/project", () => page([])),
  // S-72의 대여료 칸(금액 테스트는 cost 폴더).
  http.get("*/api/v1/cost/*", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ loanDocumentId: LOAN, locked: false });
  }),
);

/** 바꾸는 요청을 받아 둔다. respond가 없으면 지금 문서로 답한다. */
function capture(method: "post" | "patch" | "delete", path: string, respond?: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      sent.push({
        method,
        path: new URL(request.url).pathname,
        body: await request.json(),
        key: request.headers.get("Idempotency-Key"),
      });
      return respond ? respond() : ok(current);
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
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

async function pick(
  ui: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  label: string,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

describe("S-70 대차 목록", () => {
  it("권한이 없어도 목록과 지난 날수를 보지만 만들기 버튼은 없다", async () => {
    open("/stock/loans");
    const table = await screen.findByRole("table", { name: "대차 목록" });
    expect(await within(table).findByRole("link", { name: "LN-20261209-000001" })).toBeVisible();
    expect(table).toHaveTextContent("8일 지남");
    expect(table).toHaveTextContent("승인 대기");
    expect(screen.queryByRole("link", { name: "대차 문서 만들기" })).not.toBeInTheDocument();
  });

  it("기한 지남·구분 조건을 주소에 담아 서버에 보낸다", async () => {
    const ui = userEvent.setup();
    open("/stock/loans");
    await screen.findByRole("link", { name: "LN-20261209-000001" });
    await ui.click(screen.getByRole("combobox", { name: "기한" }));
    await ui.click(screen.getByRole("option", { name: "기한 지남" }));
    await ui.click(screen.getByRole("combobox", { name: "구분" }));
    await ui.click(screen.getByRole("option", { name: "대여" }));
    await waitFor(() => {
      const url = urls.at(-1)!;
      expect(url.searchParams.get("overdue")).toBe("true");
      expect(url.searchParams.get("direction")).toBe("OUT");
    });
  });

  it("번호 뒤에 상태·승인을 보이고 처음에는 만든 때로 정렬한다. 줄을 누르면 상세로 간다", async () => {
    const ui = userEvent.setup();
    const router = open("/stock/loans");
    const table = await screen.findByRole("table", { name: "대차 목록" });
    const heads = within(table).getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent).slice(0, 3)).toEqual(["대차 번호", "상태", "승인"]);
    expect(within(table).getByRole("columnheader", { name: "만든 때" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    await ui.click(await within(table).findByText("2026-12-09 09:00"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
  });

  it("진행 열에 내보낸·정산한 수량을 문서 전체로 보인다 (OP8)", async () => {
    open("/stock/loans");
    const table = await screen.findByRole("table", { name: "대차 목록" });
    expect(await within(table).findByText("내보냄 0/5 · 정산 0/5")).toBeVisible();
  });

  it("주소의 상대 업체·제품을 고르기 칸에 이름으로 보이고, 고르면 주소에 담는다", async () => {
    server.use(
      http.get("*/api/v1/partner/:id", ({ params }) =>
        ok([PARTNER, OTHER].find((p) => p.id === params.id)),
      ),
      http.get("*/api/v1/product/:id", () => ok(UPS)),
    );
    const ui = userEvent.setup();
    const router = open(`/stock/loans?partnerId=${PARTNER.id}&productId=${UPS.id}`);
    await screen.findByRole("link", { name: "LN-20261209-000001" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "상대 업체" })).toHaveValue("버티브코리아"),
    );
    // 제품은 접힌 칸에 있고, 걸려 있으니 펼쳐져 있다.
    expect(screen.getByRole("button", { name: "조건 더 보기 (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("0123 UPS"),
    );
    expect(urls.at(-1)!.searchParams.get("productId")).toBe(UPS.id);
    await pick(ui, screen.getByRole("search"), "상대 업체", /한빛전자/);
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBe(OTHER.id));
    expect(new URLSearchParams(router.state.location.search).get("partnerId")).toBe(OTHER.id);
  });

  it("조건을 지우면 대차 번호 칸도 비운다", async () => {
    const ui = userEvent.setup();
    const router = open("/stock/loans?loanNo=LN-1&size=20");
    const box = await screen.findByLabelText("대차 번호");
    expect(box).toHaveValue("LN-1");
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(box).toHaveValue("");
    expect(router.state.location.search).toBe("?size=20");
  });
});

describe("S-71 대차 문서 만들기·수정", () => {
  it("권한이 없으면 만들기 화면에 들어오지 못한다", async () => {
    open("/stock/loans/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("정산 방식 셋을 뜻과 함께 견주어 고른다 (NE10)", async () => {
    me = OPERATOR;
    const ui = userEvent.setup();
    open("/stock/loans/new");
    const group = await screen.findByRole("radiogroup", { name: "정산 방식" });
    const names = within(group)
      .getAllByRole("radio")
      .map((r) => r.closest("label")?.textContent);
    expect(names).toEqual([
      "현물 — 같은 제품(다른 장비)으로 갚거나 돌려받는다",
      "거래 전환 — 빌린 것을 사들이거나 빌려준 것을 판다",
      "원물 반환 — 빌린 장비를 그대로 돌려주거나 돌려받는다",
    ]);
    await ui.click(within(group).getByRole("radio", { name: /^거래 전환/ }));
    expect(within(group).getByRole("radio", { name: /^거래 전환/ })).toBeChecked();
  });

  it("대여는 승인자를 골라 만들고 상세로 간다", async () => {
    me = OPERATOR;
    capture("post", "*/api/v1/loan", () => ok(loan(), 201));
    const ui = userEvent.setup();
    const router = open("/stock/loans/new");
    const form = await screen.findByRole("form", { name: "대차 문서 만들기" });
    expect(within(form).queryByLabelText(/기준일 전 대차/)).not.toBeInTheDocument();
    await ui.click(within(form).getByRole("combobox", { name: "구분" }));
    await ui.click(screen.getByRole("option", { name: "대여" }));
    await pick(ui, form, "상대 업체", /버티브코리아/);
    await pick(ui, form, "제품", /UPS/);
    await ui.click(within(form).getByRole("button", { name: "만들기" }));
    expect(await within(form).findByText("승인자를 골라 주세요")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: "승인자" })).toHaveFocus(),
    );
    expect(sent).toHaveLength(0);
    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
    expect(sent[0]!.body).toEqual({
      direction: "OUT",
      partnerId: PARTNER.id,
      settlementMethod: "RETURN_ORIGINAL",
      reviewerId: APPROVERS[1]!.id,
      lines: [{ productId: UPS.id, quantity: 1 }],
    });
    expect(sent[0]!.key).toBeNull();
  });

  it("STOCK_ADJUST는 기준일 전 대차를 승인자 없이 만든다", async () => {
    me = ADJUSTER;
    capture("post", "*/api/v1/loan", () => ok(loan(), 201));
    const ui = userEvent.setup();
    open("/stock/loans/new?direction=OUT");
    const form = await screen.findByRole("form", { name: "대차 문서 만들기" });
    expect(within(form).getByRole("combobox", { name: "승인자" })).toBeInTheDocument();
    await ui.click(within(form).getByLabelText(/기준일 전 대차/));
    expect(within(form).queryByRole("combobox", { name: "승인자" })).not.toBeInTheDocument();
    await pick(ui, form, "상대 업체", /버티브코리아/);
    await pick(ui, form, "제품", /PDU/);
    await ui.click(within(form).getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ direction: "OUT", preCutover: true });
    expect(sent[0]!.body).not.toHaveProperty("reviewerId");
  });

  it("처리된 품목은 상대 업체·제품을 못 바꾸고, 품목을 바꾸면 승인자를 받아 폼 전체를 보낸다", async () => {
    me = OPERATOR;
    current = loan({ lines: [line(L1, 1, UPS, { movedQuantity: 2 }), line(L2, 2, PDU)] });
    capture("patch", "*/api/v1/loan/:id");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/edit`);
    const form = await screen.findByRole("form", { name: "대차 문서 수정" });
    expect(within(form).getByRole("combobox", { name: "상대 업체" })).toBeDisabled();
    const first = within(form).getByRole("group", { name: "1번 품목" });
    expect(within(first).getByRole("combobox", { name: "제품" })).toBeDisabled();
    expect(within(first).getByRole("button", { name: "1번 품목 빼기" })).toBeDisabled();
    // 메모만 바꾸면 승인을 다시 받지 않는다.
    expect(within(form).queryByRole("combobox", { name: "승인자" })).not.toBeInTheDocument();
    const quantity = within(first).getByLabelText(/^수량/);
    await ui.clear(quantity);
    await ui.type(quantity, "1");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(first).findByText("처리된 수량(2)보다 적을 수 없습니다")).toBeVisible();
    await ui.clear(quantity);
    await ui.type(quantity, "5");
    await ui.click(within(form).getByRole("button", { name: "2번 품목 빼기" }));
    await pick(ui, form, "승인자", /박승인/);
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      version: 4,
      partnerId: PARTNER.id,
      note: "",
      reviewerId: APPROVERS[1]!.id,
      lines: [{ id: L1, productId: UPS.id, quantity: 5, note: "" }],
    });
  });

  it("서버의 품목 칸 오류를 그 줄에 붙인다", async () => {
    me = OPERATOR;
    current = loan({ direction: "IN", approval: undefined });
    capture("patch", "*/api/v1/loan/:id", () =>
      fail(400, "INVALID_INPUT", "입력값을 확인해 주세요", {
        errors: [
          { field: "lines[1].productId", code: "INACTIVE", message: "사용 중지된 제품입니다" },
          { field: "lines[0].id", code: "NOT_FOUND", message: "이 문서의 품목이 아닙니다" },
        ],
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/edit`);
    const form = await screen.findByRole("form", { name: "대차 문서 수정" });
    await ui.type(within(form).getByLabelText("메모"), "급함");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    const second = within(form).getByRole("group", { name: "2번 품목" });
    expect(await within(second).findByText("사용 중지된 제품입니다")).toBeVisible();
    await waitFor(() =>
      expect(within(second).getByRole("combobox", { name: "제품" })).toHaveFocus(),
    );
    // 붙일 칸이 없는 것만 안내에 품목 이름과 함께 나열한다.
    expect(
      within(form)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["1번 품목: 이 문서의 품목이 아닙니다"]);
    expect(sent[0]!.body).not.toHaveProperty("reviewerId");
  });

  it("보내는 동안 줄을 빼면 서버의 품목 칸 오류를 그 자리에 온 다른 품목에 붙이지 않는다", async () => {
    me = OPERATOR;
    let reply = () => {};
    const waiting = new Promise<void>((resolve) => (reply = resolve));
    server.use(
      http.post("*/api/v1/loan", async () => {
        await waiting;
        return fail(400, "INVALID_INPUT", "입력값을 확인해 주세요", {
          errors: [{ field: "lines[0].quantity", code: "MAX", message: "수량이 많습니다" }],
        });
      }),
    );
    const ui = userEvent.setup();
    open("/stock/loans/new?direction=IN");
    const form = await screen.findByRole("form", { name: "대차 문서 만들기" });
    await pick(ui, form, "상대 업체", /버티브/);
    const first = within(form).getByRole("group", { name: "새 품목" });
    await pick(ui, first, "제품", /UPS/);
    await ui.click(within(form).getByRole("button", { name: "품목 추가" }));
    await pick(ui, within(form).getAllByRole("group", { name: "새 품목" })[1]!, "제품", /PDU/);
    await ui.click(within(form).getByRole("button", { name: "만들기" }));
    await ui.click(within(first).getByRole("button", { name: "새 품목 빼기" }));
    reply();
    expect(await within(form).findByText("새 품목: 수량이 많습니다")).toBeInTheDocument();
    expect(within(form).getByLabelText(/^수량/)).toBeValid();
  });

  it("고치는 중에 문서를 다시 받아 와도 연 때의 version을 보내고, 충돌하면 최신 내용으로 되돌린다", async () => {
    me = OPERATOR;
    current = loan({ direction: "IN", approval: undefined });
    capture("patch", "*/api/v1/loan/:id", () =>
      sent.length === 1
        ? fail(409, "VERSION_CONFLICT", "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요")
        : ok(current),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}/edit`);
    const form = await screen.findByRole("form", { name: "대차 문서 수정" });
    await ui.type(within(form).getByLabelText("메모"), "급함");
    // 다른 사람이 먼저 고쳤고, 창으로 돌아와 문서를 다시 받아 온다.
    current = loan({ direction: "IN", approval: undefined, version: 5, note: "다른 사람 메모" });
    let fetched = 0;
    server.use(
      http.get("*/api/v1/loan/:id", () => {
        fetched += 1;
        return ok(current);
      }),
    );
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(fetched).toBe(1));
    focusManager.setFocused(undefined);

    await ui.click(within(form).getByRole("button", { name: "저장" }));
    const again = await screen.findByRole("button", { name: "최신 내용 다시 보기" });
    expect(within(form).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    await ui.click(again);
    await waitFor(() => expect(within(form).getByLabelText("메모")).toHaveValue("다른 사람 메모"));
    await ui.click(within(form).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]!.body).toMatchObject({ version: 4, note: "급함" });
    expect(sent[1]!.body).toMatchObject({ version: 5, note: "다른 사람 메모" });
  });

  it("넣던 값이 있으면 떠나기 전에 묻고, 저장한 뒤에는 묻지 않고 알린다", async () => {
    me = OPERATOR;
    current = loan({ direction: "IN", approval: undefined });
    capture("patch", "*/api/v1/loan/:id");
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}/edit`);
    const form = await screen.findByRole("form", { name: "대차 문서 수정" });
    await ui.type(within(form).getByLabelText("메모"), "급함");
    await ui.click(screen.getByRole("link", { name: /대차 상세$/ }));
    await ui.click(await screen.findByRole("button", { name: "계속 입력" }));
    expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}/edit`);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
    expect(
      await screen.findByText("차입 LN-20261209-000001 문서를 저장했습니다"),
    ).toBeInTheDocument();
  });

  it("고른 것이 없으면 만들기 화면을 떠날 때 묻지 않는다", async () => {
    me = OPERATOR;
    const ui = userEvent.setup();
    const router = open("/stock/loans/new?direction=OUT");
    await screen.findByRole("form", { name: "대차 문서 만들기" });
    await ui.click(screen.getByRole("link", { name: /대차 목록$/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/loans"));
  });
});

describe("S-72 대차 문서 상세", () => {
  it("진행 단계를 보이고 승인 전 대여는 승인이 지금 단계다. 정산 방식의 뜻도 보인다 (OP8·NE10)", async () => {
    open(`/stock/loans/${LOAN}`);
    const steps = await screen.findByLabelText("진행 단계");
    expect(within(steps).getByText("승인")).toHaveClass("Mui-active");
    expect(within(steps).getByText("내보내기")).not.toHaveClass("Mui-active");
    expect(within(steps).getAllByText("0/5")).toHaveLength(2);
    expect(screen.getByText("빌린 장비를 그대로 돌려주거나 돌려받는다")).toBeVisible();
  });

  it("권한이 없으면 보기만 하고 변경 이력을 읽을 수 있게 보인다", async () => {
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("heading", { name: "대여 LN-20261209-000001" })).toBeVisible();
    const history = screen.getByRole("table", { name: "변경 이력" });
    expect(history).toHaveTextContent("상대 업체한빛전자버티브코리아");
    expect(history).toHaveTextContent("되살리기");
    expect(history).toHaveTextContent("승인 다시 요청");
    expect(screen.queryByRole("link", { name: /수정/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /기한 바꾸기/ })).not.toBeInTheDocument();
  });

  it("승인 요청마다 상태를 한 줄씩 보이고, 내가 낸 요청에는 그 요청으로 가는 링크를 단다 (U4-5)", async () => {
    const approver = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
    me = OPERATOR;
    current = loan({
      reviews: [
        {
          id: "0195f0b2-0000-7000-8000-0000000009c1",
          requestType: "LOAN_DUE_CHANGE",
          kind: "CONFIRM",
          status: "PENDING",
          requestedBy: { id: "0195f0b2-0000-7000-8000-0000000000e9", name: "최재고" },
          requestedAt: "2026-12-09T02:00:00+09:00",
          reviewer: approver,
        },
        {
          id: "0195f0b2-0000-7000-8000-0000000009c2",
          requestType: "LOAN_OUT",
          kind: "APPROVAL",
          status: "PENDING",
          requestedBy: { id: ME.id, name: ME.name },
          requestedAt: "2026-12-09T01:00:00+09:00",
          reviewer: approver,
        },
      ],
    });
    open(`/stock/loans/${LOAN}`);
    const due = await screen.findByText("대차 기한 변경 사후 확인 대기 · 확인자 박승인");
    expect(within(due).queryByRole("link")).not.toBeInTheDocument();
    const out = screen.getByText(/^대여 출고 승인 대기 · 승인자 박승인/);
    expect(within(out).getByRole("link", { name: "승인 요청 보기" })).toHaveAttribute(
      "href",
      "/admin/review/0195f0b2-0000-7000-8000-0000000009c2",
    );
  });

  it("대여 출고 승인 요청이 문서의 승인 상태와 같으면 안내를 요청 줄 하나로 합친다", async () => {
    const approver = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
    me = OPERATOR;
    current = loan({
      approval: { status: "REJECTED" },
      reviews: [
        {
          id: "0195f0b2-0000-7000-8000-0000000009c2",
          requestType: "LOAN_OUT",
          kind: "APPROVAL",
          status: "REJECTED",
          requestedBy: { id: ME.id, name: ME.name },
          requestedAt: "2026-12-09T01:00:00+09:00",
          reviewer: approver,
          decidedBy: approver,
          decidedAt: "2026-12-09T15:04:00+09:00",
          decisionReason: "기한이 너무 깁니다",
        },
      ],
    });
    open(`/stock/loans/${LOAN}`);
    const out = await screen.findByText(/^대여 출고 반려됨 · 사유: 기한이 너무 깁니다/);
    expect(out).toHaveTextContent("문서를 고치거나 승인을 다시 요청해 주세요.");
    expect(screen.queryByText(/승인이 반려됐습니다/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/반려/, { selector: ".MuiAlert-message" })).toHaveLength(1);
  });

  it("거둔 대여 출고 요청(요청자가 거둠·문서 삭제)은 '거둠'으로 보이고 승인 요청 안내와 한 줄로 합친다", async () => {
    const approver = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" };
    const other = { id: "0195f0b2-0000-7000-8000-0000000000e9", name: "최재고" };
    me = OPERATOR;
    // 요청은 내가 냈고, 다른 담당자가 문서를 지웠다가 되살렸다(서버는 요청을 거둠으로 닫고 문서는 승인 요청 전으로).
    current = loan({
      approval: { status: "REQUIRED" },
      reviews: [
        {
          id: "0195f0b2-0000-7000-8000-0000000009c2",
          requestType: "LOAN_OUT",
          kind: "APPROVAL",
          status: "WITHDRAWN",
          requestedBy: { id: ME.id, name: ME.name },
          requestedAt: "2026-12-09T01:00:00+09:00",
          reviewer: approver,
          decidedBy: other,
          decidedAt: "2026-12-09T15:04:00+09:00",
          decisionReason: "대차 문서 삭제",
        },
      ],
    });
    open(`/stock/loans/${LOAN}`);
    const out = await screen.findByText(
      /^대여 출고 거둠 · 사유: 대차 문서 삭제 · 최재고 · 2026-12-09 15:04/,
    );
    expect(out).toHaveTextContent("내보내려면 승인을 요청해 주세요.");
    const asking = screen
      .getAllByRole("alert")
      .filter((a) => a.textContent?.includes("승인을 요청해 주세요"));
    expect(asking).toHaveLength(1);
    expect(screen.queryByText(/승인 요청이 없습니다/)).not.toBeInTheDocument();
    expect(screen.queryByText(/반려/, { selector: ".MuiAlert-message" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "대여 LN-20261209-000001 승인 요청" }),
    ).toBeInTheDocument();
  });

  it("COST_VIEW가 없으면 대여료를 부르지 않는다", async () => {
    me = OPERATOR;
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByRole("table", { name: "품목" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "대여료" })).not.toBeInTheDocument();
    expect(urls.filter((u) => u.pathname.includes("loan-fee"))).toHaveLength(0);
  });

  it("기한을 사유·확인자와 함께 바꾸고, 같은 기한이면 날짜 칸에 오류를 보인다", async () => {
    me = OPERATOR;
    capture("post", "*/api/v1/loan/:id/due-date", () =>
      fail(400, "INVALID_INPUT", "입력값을 확인해 주세요", {
        errors: [{ field: "dueDate", code: "UNCHANGED", message: "지금 기한과 같습니다" }],
      }),
    );
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    await ui.click(
      await screen.findByRole("button", { name: "대여 LN-20261209-000001 기한 바꾸기" }),
    );
    const dialog = screen.getByRole("dialog");
    await pick(ui, dialog, "확인자", /박승인/);
    await ui.type(within(dialog).getByLabelText(/사유/), "업체 요청");
    await ui.click(within(dialog).getByRole("button", { name: "기한 바꾸기" }));
    expect(await within(dialog).findByText("지금 기한과 같습니다")).toBeVisible();
    expect(sent[0]!.body).toEqual({
      dueDate: "2026-12-01",
      reason: "업체 요청",
      reviewerId: APPROVERS[1]!.id,
      version: 4,
    });
  });

  it("확인 대기 중인 기한 변경 요청이 있어도 확인자를 골라 새 확인 요청으로 보낸다", async () => {
    me = OPERATOR;
    current = loan({
      reviews: [
        {
          id: "0195f0b2-0000-7000-8000-0000000009c1",
          requestType: "LOAN_DUE_CHANGE",
          kind: "CONFIRM",
          status: "PENDING",
          requestedBy: { id: ME.id, name: ME.name },
          requestedAt: "2026-12-09T02:00:00+09:00",
          reviewer: APPROVERS[0],
        },
      ],
    });
    capture("post", "*/api/v1/loan/:id/due-date");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    await ui.click(
      await screen.findByRole("button", { name: "대여 LN-20261209-000001 기한 바꾸기" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText(/함께 확인합니다/)).not.toBeInTheDocument();
    expect(within(dialog).getByText("고른 사람에게 사후 확인 요청 알림이 갑니다")).toBeVisible();
    const date = within(dialog).getByLabelText(/새 기한/);
    await ui.clear(date);
    await ui.type(date, "2027-01-10");
    await pick(ui, dialog, "확인자", /박승인/);
    await ui.type(within(dialog).getByLabelText(/사유/), "2차 연장");
    await ui.click(within(dialog).getByRole("button", { name: "기한 바꾸기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      dueDate: "2027-01-10",
      reason: "2차 연장",
      reviewerId: APPROVERS[1]!.id,
      version: 4,
    });
  });

  it("기한 바꾸기에서 빈 새 기한·확인자는 누른 뒤 칸에 까닭을 보이고 첫 칸으로 간다", async () => {
    me = OPERATOR;
    capture("post", "*/api/v1/loan/:id/due-date");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    await ui.click(
      await screen.findByRole("button", { name: "대여 LN-20261209-000001 기한 바꾸기" }),
    );
    const dialog = screen.getByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "기한 바꾸기" });
    const date = within(dialog).getByLabelText(/새 기한/);
    await ui.clear(date);
    await ui.type(within(dialog).getByLabelText(/사유/), "업체 요청");
    await ui.click(send);
    expect(within(dialog).getByText("새 기한을 넣어 주세요")).toBeVisible();
    expect(within(dialog).getByText("확인자를 골라 주세요")).toBeVisible();
    await waitFor(() => expect(date).toHaveFocus());

    await ui.type(date, "2027-01-10");
    await ui.click(send);
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "확인자" })).toHaveFocus(),
    );
    expect(sent).toHaveLength(0);
    await pick(ui, dialog, "확인자", /박승인/);
    await ui.click(send);
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it("반려된 대여는 승인을 다시 요청하고, 처리된 문서는 삭제 버튼이 없다", async () => {
    me = OPERATOR;
    current = loan({
      approval: { status: "REJECTED" },
      lines: [line(L1, 1, UPS, { settledQuantity: 1 })],
    });
    capture("post", "*/api/v1/loan/:id/approval-request");
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    expect(await screen.findByText(/승인이 반려됐습니다/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /삭제/ })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "대여 LN-20261209-000001 승인 요청" }));
    const dialog = screen.getByRole("dialog");
    // 승인자를 고르지 않고 누르면 보내지 않고 그 칸으로 간다.
    await ui.click(within(dialog).getByRole("button", { name: "승인 요청" }));
    expect(within(dialog).getByText("승인자를 골라 주세요")).toBeVisible();
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "승인자" })).toHaveFocus(),
    );
    await pick(ui, dialog, "승인자", /박승인/);
    await ui.click(within(dialog).getByRole("button", { name: "승인 요청" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ reviewerId: APPROVERS[1]!.id, version: 4 });
    expect(
      await screen.findByText("대여 LN-20261209-000001 승인을 요청했습니다"),
    ).toBeInTheDocument();
  });

  it("삭제하면 목록으로 가서 알린다", async () => {
    me = OPERATOR;
    capture("delete", "*/api/v1/loan/:id");
    const ui = userEvent.setup();
    const router = open(`/stock/loans/${LOAN}`);
    await ui.click(await screen.findByRole("button", { name: "대여 LN-20261209-000001 삭제" }));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/loans"));
    expect(
      await screen.findByText("대여 LN-20261209-000001 문서를 삭제했습니다"),
    ).toBeInTheDocument();
  });

  it("지울 수 없으면 서버 문구를 보인다", async () => {
    me = OPERATOR;
    capture("delete", "*/api/v1/loan/:id", () => fail(409, "LOAN_HAS_HISTORY"));
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    await ui.click(await screen.findByRole("button", { name: "대여 LN-20261209-000001 삭제" }));
    const dialog = screen.getByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(
      await within(dialog).findByText("받거나 내보내거나 정산한 대차 문서는 삭제할 수 없습니다"),
    ).toBeVisible();
    expect(sent[0]!.body).toEqual({ version: 4 });
  });

  const ACTIONS: {
    button: string;
    path: string;
    method?: "post" | "delete";
    picker?: string;
    reason?: boolean;
    /** 입력 대화상자의 닫는 버튼은 "취소", 확인 대화상자는 "닫기". */
    close?: string;
    extra?: Record<string, unknown>;
  }[] = [
    {
      button: "기한 바꾸기",
      path: "/due-date",
      picker: "확인자",
      reason: true,
      close: "취소",
    },
    {
      button: "승인 요청",
      path: "/approval-request",
      picker: "승인자",
      close: "취소",
      extra: { approval: { status: "REJECTED" } },
    },
    { button: "삭제", path: "", method: "delete" },
    {
      button: "되살리기",
      path: "/restore",
      extra: { deletedAt: "2026-12-09T05:00:00Z", deletedBy: { name: "김재고" } },
    },
  ];

  it.each(ACTIONS)(
    "$button: 연 동안 다른 사람이 고친 것을 다시 읽어 와도 연 때의 version을 보내 충돌로 알고, 다시 열면 새 version을 보낸다",
    async ({ button, path, method = "post", picker, reason = false, extra = {} }) => {
      me = OPERATOR;
      current = loan(extra);
      capture(method, `*/api/v1/loan/:id${path}`, () => fail(409, "VERSION_CONFLICT"));
      const ui = userEvent.setup();
      open(`/stock/loans/${LOAN}`);
      const send = async (whileOpen = () => Promise.resolve()) => {
        await ui.click(
          await screen.findByRole("button", { name: `대여 LN-20261209-000001 ${button}` }),
        );
        const dialog = screen.getByRole("dialog");
        await whileOpen();
        if (picker) await pick(ui, dialog, picker, /박승인/);
        if (reason) await ui.type(within(dialog).getByLabelText(/사유/), "업체 요청");
        await ui.click(within(dialog).getByRole("button", { name: button }));
        return within(dialog).findByRole("button", { name: "최신 내용 다시 보기" });
      };
      const reload = await send(async () => {
        current = { ...current, dueDate: "2027-03-31", note: "다른 사람 메모", version: 5 };
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        await screen.findByText("다른 사람 메모");
      });
      expect(sent[0]!.body).toMatchObject({ version: 4 });
      await ui.click(reload);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await send();
      expect(sent[1]!.body).toMatchObject({ version: 5 });
      if (button === "기한 바꾸기") {
        expect(sent.map((s) => (s.body as { dueDate: string }).dueDate)).toEqual([
          "2026-12-01",
          "2027-03-31",
        ]);
      }
    },
  );

  it.each<{ button: string; filled: string; picker?: string }>([
    { button: "기한 바꾸기", filled: "확인자", picker: "확인자" },
    { button: "기한 바꾸기", filled: "날짜" },
    { button: "승인 요청", filled: "승인자", picker: "승인자" },
  ])("$button: $filled 하나만 넣어도 Esc로 닫지 않는다", async (c) => {
    me = OPERATOR;
    current = loan({ approval: { status: "REJECTED" } });
    const ui = userEvent.setup();
    open(`/stock/loans/${LOAN}`);
    await ui.click(
      await screen.findByRole("button", { name: `대여 LN-20261209-000001 ${c.button}` }),
    );
    const dialog = screen.getByRole("dialog");
    if (c.picker) {
      await pick(ui, dialog, c.picker, /박승인/);
    } else {
      const date = within(dialog).getByLabelText(/새 기한/);
      await ui.clear(date);
      await ui.type(date, "2027-01-15");
      expect(date).toHaveValue("2027-01-15");
    }
    await ui.keyboard("{Escape}");
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it.each(ACTIONS)(
    "$button 응답을 못 받으면 대차 상세를 새 탭으로 열게 하고, 대화상자를 닫을 때 문서를 다시 읽는다. 연 동안에는 읽지 않는다",
    async ({
      button,
      path,
      method = "post",
      picker,
      reason = false,
      close = "닫기",
      extra = {},
    }) => {
      me = OPERATOR;
      current = loan(extra);
      capture(method, `*/api/v1/loan/:id${path}`, () => {
        current = { ...current, note: "반영된 문서", version: 5 };
        return HttpResponse.error();
      });
      const ui = userEvent.setup();
      open(`/stock/loans/${LOAN}`);
      await ui.click(
        await screen.findByRole("button", { name: `대여 LN-20261209-000001 ${button}` }),
      );
      const dialog = screen.getByRole("dialog");
      if (picker) await pick(ui, dialog, picker, /박승인/);
      if (reason) await ui.type(within(dialog).getByLabelText(/사유/), "업체 요청");
      await ui.click(within(dialog).getByRole("button", { name: button }));
      expect(
        await within(dialog).findByText(/다시 보내기 전에 결과를 확인해 주세요/),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("link", { name: "대차 상세 새 탭으로 열기" }),
      ).toHaveAttribute("href", `/stock/loans/${LOAN}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByText("반영된 문서")).not.toBeInTheDocument();
      await ui.click(within(dialog).getByRole("button", { name: close }));
      expect(await screen.findByText("반영된 문서")).toBeInTheDocument();
    },
  );
});

describe("S-96 삭제된 대차 문서", () => {
  it("권한이 없으면 되살리기 버튼이 없고, 줄을 누르면 상세로 간다", async () => {
    current = loan({ deletedAt: "2026-12-09T05:00:00Z", deletedBy: { name: "김재고" } });
    const ui = userEvent.setup();
    const router = open("/deleted-documents/loans");
    const table = await screen.findByRole("table", { name: "삭제된 대차 문서" });
    expect(await within(table).findByText("김재고")).toBeVisible();
    expect(urls.at(-1)!.searchParams.get("deleted")).toBe("true");
    expect(screen.queryByRole("button", { name: /되살리기/ })).not.toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["대차 번호", "구분", "상대 업체", "삭제한 사람", "삭제한 때"]);
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
      /^LN-20261209-000001대여.*김재고2026-12-09/,
    );
    expect(urls.at(-1)!.searchParams.get("sort")).toBe("deletedAt,desc");
    await ui.click(within(table).getByText("김재고"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/loans/${LOAN}`));
  });

  it("STOCK_OPERATE는 version을 보내 되살린다", async () => {
    me = OPERATOR;
    current = loan({ deletedAt: "2026-12-09T05:00:00Z", deletedBy: { name: "김재고" } });
    capture("post", "*/api/v1/loan/:id/restore");
    const ui = userEvent.setup();
    const router = open("/deleted-documents/loans");
    await ui.click(await screen.findByRole("button", { name: "대여 LN-20261209-000001 되살리기" }));
    // 창은 목록 줄 안에서 열리지만 창의 글을 눌러도 줄을 누른 것이 아니다.
    await ui.click(screen.getByText(/지우기 전 상태 그대로/));
    expect(router.state.location.pathname).toBe("/deleted-documents/loans");
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "되살리기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/v1/loan/${LOAN}/restore`);
    expect(sent[0]!.body).toEqual({ version: 4 });
  });

  it("되살리기가 충돌하면 최신 내용 다시 보기로 목록을 다시 읽어 새 version으로 보낸다", async () => {
    me = OPERATOR;
    const deleted = { deletedAt: "2026-12-09T05:00:00Z", deletedBy: { name: "김재고" } };
    current = loan(deleted);
    capture("post", "*/api/v1/loan/:id/restore", () => {
      if (sent.length > 1) return ok(current);
      current = loan({ ...deleted, deletedBy: { name: "이재고" }, version: 6 });
      return fail(409, "VERSION_CONFLICT");
    });
    const ui = userEvent.setup();
    open("/deleted-documents/loans");
    const restore = { name: "대여 LN-20261209-000001 되살리기" };
    await ui.click(await screen.findByRole("button", restore));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "되살리기" }));
    await ui.click(await screen.findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("이재고")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", restore));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "되살리기" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ version: 6 });
  });
});
