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

const PJ = "0195f0b2-0000-7000-8000-0000000000a1";
const SO = "0195f0b2-0000-7000-8000-0000000000d1";
const PO = "0195f0b2-0000-7000-8000-0000000000d2";
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000c1", itemCode: "0123", productName: "UPS" };
const RACK = { id: "0195f0b2-0000-7000-8000-0000000000c2", itemCode: "0456", productName: "랙" };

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
  documents: [],
  createdAt: "2026-12-01T01:00:00Z",
  updatedAt: "2026-12-01T01:00:00Z",
  version: 1,
};

// 재고 원장 처리 규칙 14절 예시: 예정 920(30.7%), 2대 출고 뒤 실제 603(30.2%). 랙은 매출 단가가 없다.
const MARGIN = {
  projectId: PJ,
  planned: {
    salesKrw: "3000.00",
    costKrw: "2080.00",
    extraCostKrw: "100.00",
    marginKrw: "920.00",
    marginRate: "30.7",
    unknownCostQuantity: 0,
  },
  actual: {
    salesKrw: "2000.00",
    costKrw: "1397.00",
    extraCostKrw: "100.00",
    marginKrw: "603.00",
    marginRate: "30.2",
    unknownCostQuantity: 1,
  },
  warnings: [
    { type: "COST_UNKNOWN", product: UPS, detail: "기준일 이전 납품 1개" },
    { type: "PRICE_MISSING", product: RACK, detail: "매출서 SO-1 2번 품목 단가 없음" },
  ],
  products: [
    {
      product: UPS,
      sales: {
        quantity: 3,
        amountKrw: "3000.00",
        deliveredQuantity: 2,
        deliveredAmountKrw: "2000.00",
        lines: [
          {
            tradeLineId: "s1",
            documentId: SO,
            documentNo: "SO-1",
            lineNo: 1,
            quantity: 3,
            unitPriceKrw: "1000.00",
            amountKrw: "3000.00",
            deliveredQuantity: 2,
            deliveredAmountKrw: "2000.00",
          },
        ],
      },
      purchase: {
        quantity: 2,
        amountKrw: "1400.00",
        lines: [
          {
            tradeLineId: "p1",
            documentId: PO,
            documentNo: "PO-1",
            lineNo: 1,
            tradeType: "PURCHASE",
            quantity: 2,
            unitPriceKrw: "700.00",
            amountKrw: "1400.00",
          },
        ],
      },
      allocatedStock: { quantity: 1, amountKrw: "580.00", unknownQuantity: 0 },
      actualCost: {
        quantity: 2,
        amountKrw: "1297.00",
        bases: ["MOVING_AVERAGE", "DIRECT"],
        unknownQuantity: 1,
      },
      plannedMarginKrw: "1020.00",
      actualMarginKrw: "703.00",
    },
    {
      product: RACK,
      sales: {
        quantity: 1,
        amountKrw: "0.00",
        deliveredQuantity: 0,
        deliveredAmountKrw: "0.00",
        lines: [
          {
            tradeLineId: "s2",
            documentId: SO,
            documentNo: "SO-1",
            lineNo: 2,
            quantity: 1,
            amountKrw: "0.00",
            deliveredQuantity: 0,
            deliveredAmountKrw: "0.00",
          },
        ],
      },
      purchase: { quantity: 0, amountKrw: "0.00", lines: [] },
      allocatedStock: { quantity: 0, amountKrw: "0.00", unknownQuantity: 0 },
      actualCost: { quantity: 0, amountKrw: "0.00", bases: [], unknownQuantity: 0 },
      plannedMarginKrw: "0.00",
      actualMarginKrw: "0.00",
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let project: Record<string, unknown> = PROJECT;
let margin: Record<string, unknown> = MARGIN;
let urls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document", () => page([])),
  http.get("*/api/v1/project/:id", () => ok(project)),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/partner", () => page([])),
  http.get("*/api/v1/cost/currency", () => ok([])),
  http.get("*/api/v1/cost/extra-cost", () =>
    ok({ items: [], page: 1, size: 20, totalCount: 0, totalKrw: "0" }),
  ),
  http.get("*/api/v1/cost/project/:id/margin", ({ request }) => {
    urls.push(new URL(request.url));
    return ok(margin);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  project = PROJECT;
  margin = MARGIN;
  urls = [];
});
afterAll(() => server.close());

function open(...permissions: string[]) {
  me = { ...ME, permissions };
  const router = createMemoryRouter(routes, { initialEntries: [`/projects/${PJ}`] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("S-31 금액·마진", () => {
  it("COST_VIEW가 없으면 칸이 없고 마진을 부르지 않는다", async () => {
    open("DOCUMENT_MANAGE");
    expect(await screen.findByRole("table", { name: "거래 문서" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "금액·마진" })).not.toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });

  it("스탁 프로젝트는 마진을 보지 않는다", async () => {
    project = { ...PROJECT, isStock: true };
    open("COST_VIEW");
    expect(await screen.findByRole("region", { name: "부대비용" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "금액·마진" })).not.toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });

  it("예정·실제 합계와 경고를 본다", async () => {
    open("COST_VIEW");
    const summary = await screen.findByRole("table", { name: "마진 합계" });
    const row = (name: string) =>
      within(summary).getByRole("row", { name: new RegExp(`^${name} [\\d—-]`) });
    expect(row("매출")).toHaveTextContent("3,000원2,000원");
    expect(row("마진율")).toHaveTextContent("30.7%30.2%");
    expect(row("원가 모름")).toHaveTextContent("1개");
    const section = screen.getByRole("region", { name: "금액·마진" });
    const alert = within(section).getByRole("alert");
    // 경고는 제품마다 한 줄로 묶는다.
    expect(alert).toHaveTextContent("확인할 제품 2개");
    expect(alert).toHaveTextContent("0123 UPS: 원가 모름(기준일 이전 납품 1개)");
    expect(alert).toHaveTextContent("0456 랙: 매출서 SO-1 2번 품목 단가 없음");
    // 단가 없는 매출 품목(랙 1개)은 예정에만 걸린다.
    expect(row("매출 단가 없음")).toHaveTextContent("1개");
  });

  it("매출이 0이면 마진율은 비우고, 원가 모름이 없으면 경고가 없다", async () => {
    margin = {
      ...MARGIN,
      planned: {
        salesKrw: "0.00",
        costKrw: "500.00",
        marginKrw: "-500.00",
        unknownCostQuantity: 0,
      },
      warnings: [],
      products: [],
    };
    open("COST_VIEW");
    const summary = await screen.findByRole("table", { name: "마진 합계" });
    expect(within(summary).getByRole("row", { name: /^마진율/ })).toHaveTextContent("—30.2%");
    expect(within(summary).getByRole("row", { name: /^마진 / })).toHaveTextContent("-500원");
    const section = screen.getByRole("region", { name: "금액·마진" });
    expect(within(section).queryByRole("alert")).not.toBeInTheDocument();
    expect(section).toHaveTextContent("매출·매입 문서나 배정이 아직 없습니다.");
  });

  it("제품별 예정·실제 마진과 원가 근거를 보고, 문서 품목을 펼친다", async () => {
    const user = userEvent.setup();
    open("COST_VIEW");
    const table = await screen.findByRole("table", { name: "제품별 마진" });
    const ups = within(table).getByRole("row", { name: /0123/ });
    expect(ups).toHaveTextContent("1,020원");
    expect(ups).toHaveTextContent("1,297원2개원가 모름 1개출고 때 이동평균, 직납 단가");
    expect(ups).toHaveTextContent("703원아는 금액만");
    // 단가가 전부 없으면 0원이 아니라 "단가 없음"으로 보이고, 마진은 아는 금액만이다.
    const rack = within(table).getByRole("row", { name: /0456/ });
    expect(rack).toHaveTextContent("단가 없음1개");
    expect(rack).not.toHaveTextContent("0원1개");
    expect(rack).toHaveTextContent("0원아는 금액만");
    expect(ups).toHaveTextContent("703원");

    await user.click(within(table).getByRole("button", { name: "0456 문서 품목" }));
    const lines = await screen.findByRole("table", { name: "0456 문서 품목" });
    expect(within(lines).getByRole("row", { name: /SO-1/ })).toHaveTextContent("단가 없음");
    expect(within(lines).getByRole("link", { name: "SO-1" })).toHaveAttribute(
      "href",
      `/trade-documents/${SO}`,
    );
  });
});
