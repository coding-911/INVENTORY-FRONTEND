import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-50 배정 상세의 이력·머리(U5-18)와 해제·옮기기·바꾸기 문구(U5-19).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const OPERATOR = { ...ME, permissions: ["STOCK_OPERATE"] };

const P1 = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  projectCode: "P-001",
  projectName: "서울 데이터센터",
};
const P2 = {
  id: "0195f0b2-0000-7000-8000-0000000000d2",
  projectCode: "P-002",
  projectName: "부산",
};
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const ALLOCATOR = { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "이영업" };
const RECEIVER = { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "박창고" };
const ID = "0195f0b2-0000-7000-8000-00000000a001";
const PLANNED_ID = "0195f0b2-0000-7000-8000-00000000a000";
const MOVED_ID = "0195f0b2-0000-7000-8000-00000000a009";
const RECEIPT = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  transactionNo: "ST-20261201-000001",
  transactionType: "RECEIPT",
};
const ISSUE = {
  id: "0195f0b2-0000-7000-8000-0000000000c2",
  transactionNo: "ST-20261202-000001",
  transactionType: "ISSUE",
};

const project = (p: typeof P1) => ({ type: "PROJECT", project: p });

/** 발주 예정 → 입고로 넘어온 보유 재고 배정. 2개를 출고했다가 그 출고를 취소했다. */
const CONVERTED = {
  id: ID,
  target: project(P1),
  product: UPS,
  sourceType: "STOCK",
  ownerType: "OWN",
  quantity: 5,
  consumedQuantity: 0,
  remainingQuantity: 5,
  status: "ACTIVE",
  createdBy: ALLOCATOR,
  createdAt: "2026-12-01T03:00:00Z",
  version: 3,
  events: [
    {
      action: "CONVERT",
      quantity: 5,
      actedBy: RECEIVER,
      actedAt: "2026-12-01T03:00:00Z",
      relatedAllocation: { id: PLANNED_ID, target: project(P1), sourceType: "PLANNED" },
      transaction: RECEIPT,
    },
    {
      action: "CONSUME",
      quantity: 2,
      actedBy: RECEIVER,
      actedAt: "2026-12-02T03:00:00Z",
      transaction: ISSUE,
    },
    {
      action: "CONSUME",
      quantity: -2,
      actedBy: RECEIVER,
      actedAt: "2026-12-02T05:00:00Z",
      transaction: ISSUE,
    },
  ],
};

/** 남은 3개를 모두 P-002로 옮겨 끝난 배정. */
const MOVED = {
  ...CONVERTED,
  lastAction: "MOVE_OUT",
  events: [
    {
      action: "ALLOCATE",
      quantity: 3,
      actedBy: ALLOCATOR,
      actedAt: "2026-12-01T01:00:00Z",
      transaction: null,
    },
    {
      action: "MOVE_OUT",
      quantity: 3,
      actedBy: ALLOCATOR,
      actedAt: "2026-12-03T01:00:00Z",
      relatedAllocation: { id: MOVED_ID, target: project(P2), sourceType: "STOCK" },
      transaction: null,
    },
  ],
  quantity: 3,
  remainingQuantity: 0,
  status: "RELEASED",
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let me: Record<string, unknown> = ME;
let detail: Record<string, unknown> = CONVERTED;
let listUrls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/allocation/:id", () => ok(detail)),
  http.get("*/api/v1/allocation", ({ request }) => {
    listUrls.push(new URL(request.url));
    return ok({
      items: [],
      page: 1,
      size: 1,
      totalCount: 2,
      summary: { stockQuantity: 4, receivedQuantity: 1, plannedQuantity: 2 },
    });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  detail = CONVERTED;
  listUrls = [];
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

describe("S-50 배정 상세 이력 (U5-18)", () => {
  it("이력 줄은 처리로 가고, 되돌린 소진은 원래 처리의 취소로 되돌림이며 전환 상대는 출처 단계 이름이다", async () => {
    open(`/allocations/${ID}`);
    const table = await screen.findByRole("table", { name: "배정 이력" });
    const rows = within(table).getAllByRole("row").slice(1);

    expect(rows[0]).toHaveTextContent("전환 ← 발주 예정 배정 · 입고 ST-20261201-000001");
    expect(within(rows[0]!).getByRole("link", { name: "발주 예정 배정" })).toHaveAttribute(
      "href",
      `/allocations/${PLANNED_ID}`,
    );
    expect(within(rows[0]!).getByRole("link", { name: "입고 ST-20261201-000001" })).toHaveAttribute(
      "href",
      `/stock/transactions/${RECEIPT.id}`,
    );

    expect(rows[1]).toHaveTextContent("출고 소진 · 출고 ST-20261202-000001");
    expect(within(rows[1]!).getAllByRole("cell")[2]).toHaveTextContent(/^2$/);

    // 음수 소진은 "출고 소진 -2"가 아니라 원래 출고의 취소로 되돌린 수량이다.
    expect(rows[2]).toHaveTextContent("출고 ST-20261202-000001 취소로 되돌림");
    expect(within(rows[2]!).getAllByRole("cell")[2]).toHaveTextContent(/^2$/);
    expect(within(rows[2]!).getAllByRole("cell")[1]).not.toHaveTextContent("소진");
  });

  it("입고로 넘어온 배정의 머리는 넘어온 때·처리자와 처음 배정한 사람이다", async () => {
    open(`/allocations/${ID}`);
    expect(
      await screen.findByText(/입고·검수로 넘어옴 박창고 2026-12-01 12:00 · 처음 배정 이영업/),
    ).toBeInTheDocument();
    // 활성 배정은 같은 대상의 남은 배정을 읽지 않는다.
    expect(listUrls).toHaveLength(0);
  });

  it("옮겨서 끝난 배정은 '옮김'이고, 같은 대상·제품에 남은 활성 배정과 그 목록을 보인다", async () => {
    detail = MOVED;
    open(`/allocations/${ID}`);
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.parentElement).toHaveTextContent("옮김");
    expect(screen.queryByText("해제", { selector: ".MuiChip-label" })).not.toBeInTheDocument();
    const left = await screen.findByText(/이 대상·제품에 배정 중인 남은 수량 7개/);
    const link = within(left).getByRole("link", { name: "배정 현황" });
    expect(link.getAttribute("href")).toBe(`/allocations?projectId=${P1.id}&productId=${UPS.id}`);
    const sent = listUrls.at(-1)!.searchParams;
    expect(sent.get("projectId")).toBe(P1.id);
    expect(sent.get("productId")).toBe(UPS.id);
    expect(sent.getAll("status")).toEqual(["ACTIVE"]);

    const rows = within(screen.getByRole("table", { name: "배정 이력" })).getAllByRole("row");
    expect(rows[2]).toHaveTextContent("옮김 → P-002 부산");
  });

  it("전환됨 칩에 뜻이 있다", async () => {
    detail = { ...CONVERTED, sourceType: "PLANNED", status: "CONSUMED", events: [] };
    open(`/allocations/${ID}`);
    const ui = userEvent.setup();
    await ui.hover(await screen.findByText("전환됨"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/배정이 다음 단계로 바뀌는 것/);
  });
});

describe("S-50 배정 동작 문구 (U5-19)", () => {
  it.each([
    { sourceType: "STOCK", text: "배정 가능 수량으로 돌아갑니다." },
    { sourceType: "RECEIVED", text: "물건은 검수 대기 재고로 남습니다." },
    { sourceType: "PLANNED", text: "발주 잔량은 그대로이고 이 프로젝트 몫만 풉니다." },
  ])("$sourceType 배정 해제는 풀린 뒤를 출처에 맞게 알린다", async ({ sourceType, text }) => {
    me = OPERATOR;
    detail = { ...CONVERTED, sourceType, events: [] };
    open(`/allocations/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 해제/ }));
    const dialog = await screen.findByRole("dialog", { name: "배정 해제" });
    expect(within(dialog).getByText(new RegExp(text.replace(".", "\\.")))).toBeInTheDocument();
  });

  it("옮기기는 옮긴 뒤 남는 수량을 보이고, 전부면 옮김으로 끝난다고 알린다", async () => {
    me = OPERATOR;
    open(`/allocations/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 옮기기/ }));
    const dialog = await screen.findByRole("dialog", { name: "다른 대상으로 옮기기" });
    expect(within(dialog).getByText("이 배정은 옮김으로 끝납니다")).toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText("옮길 수량"), "2");
    expect(within(dialog).getByText("옮긴 뒤 이 배정에 남는 수량 3개")).toBeInTheDocument();
    await ui.clear(within(dialog).getByLabelText("옮길 수량"));
    await ui.type(within(dialog).getByLabelText("옮길 수량"), "5");
    expect(within(dialog).getByText("이 배정은 옮김으로 끝납니다")).toBeInTheDocument();
  });

  it("예정·검수 대기 배정은 줄이기만 되고, 큰 값은 보내기 전에 칸에서 막는다", async () => {
    me = OPERATOR;
    detail = { ...CONVERTED, sourceType: "RECEIVED", quantity: 5, consumedQuantity: 2, events: [] };
    let sent = 0;
    server.use(
      http.patch("*/api/v1/allocation/:id", () => {
        sent++;
        return ok(detail);
      }),
    );
    open(`/allocations/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 수량 바꾸기/ }));
    const dialog = await screen.findByRole("dialog", { name: "배정 수량·비고 바꾸기" });
    const field = within(dialog).getByRole("textbox", { name: /배정 수량/ });
    expect(within(dialog).getByText("전환 2 · 줄이기만 됩니다")).toBeInTheDocument();

    await ui.clear(field);
    await ui.type(field, "6");
    expect(
      within(dialog).getByText("줄이기만 됩니다. 더 필요하면 새로 배정해 주세요"),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(sent).toBe(0);

    await ui.clear(field);
    await ui.type(field, "2");
    expect(within(dialog).getByText("저장하면 이 배정은 끝납니다(전환 2)")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toBe(1));
  });

  it("보유 재고 배정은 늘릴 수 있다", async () => {
    me = OPERATOR;
    detail = { ...CONVERTED, events: [] };
    open(`/allocations/${ID}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 수량 바꾸기/ }));
    const dialog = await screen.findByRole("dialog", { name: "배정 수량·비고 바꾸기" });
    const field = within(dialog).getByRole("textbox", { name: /배정 수량/ });
    await ui.clear(field);
    await ui.type(field, "8");
    expect(within(dialog).queryByText(/줄이기만/)).not.toBeInTheDocument();
    expect(field).not.toHaveAttribute("aria-invalid", "true");
  });
});
