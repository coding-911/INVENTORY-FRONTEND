import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-31 진행표(U5-1). 숫자의 계산은 서버가 하고(API "프로젝트 진행"), 화면은 보이고 그 조건의 목록으로 잇는다.

const PJ = "0195f0b2-0000-7000-8000-0000000000b1";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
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

const PROJECT = {
  id: PJ,
  projectCode: "P-2026-000001",
  projectName: "서울 데이터센터",
  status: "ACTIVE",
  isStock: false,
  documents: [
    {
      id: DOC,
      tradeType: "SALES",
      documentNo: "SO-1",
      documentDate: "2026-12-01",
      status: "CONFIRMED",
    },
  ],
  createdAt: "2026-12-01T01:00:00Z",
  updatedAt: "2026-12-01T01:00:00Z",
  version: 1,
};

function item(product: typeof UPS, extra: Record<string, unknown> = {}) {
  return {
    product: { ...product, serialManaged: false },
    purchase: { ordered: 10, received: 6, direct: 0, remaining: 4 },
    sales: { ordered: 10, delivered: 3, directDelivered: 0, remaining: 7, directRemaining: 0 },
    allocation: { stock: 3, received: 0, planned: 4 },
    shortage: 0,
    state: "IN_PROGRESS",
    ...extra,
  };
}

const PROGRESS = {
  project: { id: PJ, projectCode: PROJECT.projectCode, projectName: PROJECT.projectName },
  draftDocumentCount: 0,
  documents: [{ id: DOC, quantity: 10, fulfilledQuantity: 3 }],
  items: [
    item(UPS),
    item(PDU, {
      purchase: { ordered: 0, received: 0, direct: 2, remaining: 0 },
      sales: { ordered: 5, delivered: 2, directDelivered: 2, remaining: 3, directRemaining: 3 },
      allocation: { stock: 0, received: 0, planned: 0 },
      shortage: 3,
      state: "SHORT",
    }),
  ],
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

let me: Record<string, unknown> = ME;
let progress: Record<string, unknown> = PROGRESS;

const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/:id", () => ok(PROJECT)),
  http.get("*/api/v1/dashboard/project/:id/progress", () => ok(progress)),
  http.get("*/api/v1/allocation", () => ok({ items: [], page: 1, size: 50, totalCount: 0 })),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  progress = PROGRESS;
});
afterAll(() => server.close());

function open() {
  const router = createMemoryRouter(routes, { initialEntries: [`/projects/${PJ}`] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe("S-31 진행표", () => {
  // 결론인 확인 칩은 제품 바로 뒤에 둔다: 태블릿 폭에서 뒤 열이 가려져도 확인은 보인다.
  it("제품마다 확인·발주·입고·매출·납품·남은 납품·배정을 한 줄로 보인다", async () => {
    open();
    const table = await screen.findByRole("table", { name: "제품별 진행" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "확인", "발주", "입고", "매출", "납품", "남은 납품", "배정"]);
    const [, ups, pdu] = within(table).getAllByRole("row");
    expect(ups).toHaveTextContent("0123 UPS진행1061037보유 3 · 예정 4");
    // 직납은 따로 적고, 모자라면 모자란 수를 칩에 쓴다.
    expect(pdu).toHaveTextContent("0456 PDU모자람 300 · 직납 2523 (직납 3)—");
    // 긴 제품명은 칸 폭을 넘지 않게 줄이고 마우스를 올리면 전체를 보인다.
    const product = within(ups!).getAllByRole("cell")[0]!;
    expect(product).toHaveAttribute("title", "0123 UPS");
    expect(product).toHaveStyle({ maxWidth: "200px", textOverflow: "ellipsis" });
  });

  // 진행표는 확정·완료 문서만 세므로(Q2) 문서 목록도 그 상태로 연다.
  it("숫자를 누르면 그 제품의 문서·납품·배정 목록으로 간다", async () => {
    open();
    const table = await screen.findByRole("table", { name: "제품별 진행" });
    expect(within(table).getByRole("link", { name: "0123" })).toHaveAttribute(
      "href",
      `/products/${UPS.id}`,
    );
    expect(within(table).getByRole("link", { name: "0123 발주 문서 10" })).toHaveAttribute(
      "href",
      `/trade-documents?projectId=${PJ}&productId=${UPS.id}&tradeType=PURCHASE&tradeType=PRE_ORDER&status=CONFIRMED&status=COMPLETED`,
    );
    expect(within(table).getByRole("link", { name: "0123 매출 문서 10" })).toHaveAttribute(
      "href",
      `/trade-documents?projectId=${PJ}&productId=${UPS.id}&tradeType=SALES&status=CONFIRMED&status=COMPLETED`,
    );
    expect(within(table).getByRole("link", { name: "0123 납품 회차 3" })).toHaveAttribute(
      "href",
      `/deliveries?projectId=${PJ}&productId=${UPS.id}`,
    );
    expect(within(table).getByRole("link", { name: "0123 배정 보유 3 · 예정 4" })).toHaveAttribute(
      "href",
      `/allocations?projectId=${PJ}&productId=${UPS.id}`,
    );
    // 0은 갈 곳이 없어 링크가 아니다.
    expect(within(table).queryByRole("link", { name: /0456 발주 문서/ })).not.toBeInTheDocument();
  });

  it("열 이름과 확인 칩에 뜻이 있다", async () => {
    const ui = userEvent.setup();
    open();
    const table = await screen.findByRole("table", { name: "제품별 진행" });
    await ui.hover(within(table).getByText("모자람 3"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /남은 납품을 채울 것이 모자랍니다/,
    );
    // 매출은 이미 마감을 뺀 수량이므로 남은 납품은 매출 − 납품이다(마감을 두 번 빼지 않는다).
    expect(within(table).getByText("매출")).toHaveAccessibleDescription(
      "매출서 수량입니다. 잔량을 마감한 수량은 뺍니다.",
    );
    expect(within(table).getByText("남은 납품")).toHaveAccessibleDescription(
      '매출 수량(마감을 이미 뺀 수량)에서 납품을 뺀 수량입니다. 그중 현장 직납으로 보낼 것은 "직납 n"으로 적습니다.',
    );
  });

  it("작성 중 문서는 숫자에 넣지 않고 건수와 그 목록을 보인다", async () => {
    progress = { ...PROGRESS, draftDocumentCount: 2 };
    open();
    const section = await screen.findByRole("region", { name: "진행" });
    expect(
      await within(section).findByText("작성 중 문서 2건은 숫자에 넣지 않았습니다."),
    ).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: "보기" })).toHaveAttribute(
      "href",
      `/trade-documents?projectId=${PJ}&status=DRAFT`,
    );
  });

  it("문서가 없으면 빈 표 대신 한 줄과 거래 문서 만들기를 보인다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    progress = { ...PROGRESS, documents: [], items: [] };
    open();
    const section = await screen.findByRole("region", { name: "진행" });
    expect(await within(section).findByText("거래 문서가 아직 없습니다.")).toBeInTheDocument();
    expect(within(section).queryByRole("table")).not.toBeInTheDocument();
    expect(within(section).getByRole("link", { name: "거래 문서 만들기" })).toHaveAttribute(
      "href",
      `/trade-documents/new?projectId=${PJ}`,
    );
  });

  it("거래 문서 표의 처리 칸은 문서별 처리 수량/수량이다", async () => {
    open();
    const documents = await screen.findByRole("table", { name: "거래 문서" });
    expect(await within(documents).findByText("3/10")).toBeInTheDocument();
  });
});
