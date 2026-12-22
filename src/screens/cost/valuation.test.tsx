import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { EXPORTED_NAME, exportHandler, mockDownload } from "../../test-export";
import { daysBefore, today } from "../common/work";

const UPS = "0195f0b2-0000-7000-8000-0000000000c1";
const CABLE = "0195f0b2-0000-7000-8000-0000000000c2";
const WH = { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김비용",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const VALUATION = {
  asOfDate: "2026-12-10",
  totalKrw: "12500000.00",
  unknownQuantity: 3,
  items: [
    {
      product: { id: UPS, itemCode: "0123", productName: "UPS 10K", categoryName: "UPS" },
      quantity: 5,
      movingAverageKrw: "2500000.0000",
      amountKrw: "12500000.00",
      unknownQuantity: 0,
    },
    {
      product: { id: CABLE, itemCode: "0456", productName: "케이블", categoryName: "부품" },
      quantity: 3,
      amountKrw: "0.00",
      unknownQuantity: 3,
    },
  ],
  page: 1,
  size: 50,
  totalCount: 2,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let closedPeriods: string[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", () =>
    ok({
      items: [{ id: "0195f0b2-0000-7000-8000-0000000000b1", name: "UPS", isActive: true }],
      page: 1,
      size: 20,
      totalCount: 1,
    }),
  ),
  http.get("*/api/v1/warehouse", () => ok({ items: [WH], page: 1, size: 20, totalCount: 1 })),
  http.get("*/api/v1/warehouse/:id", () => ok(WH)),
  http.get("*/api/v1/cost/stock-valuation", ({ request }) => {
    urls.push(new URL(request.url));
    return ok(VALUATION);
  }),
  http.get("*/api/v1/inventory/period-closing/:period", ({ params }) =>
    ok({
      period: params.period,
      status: closedPeriods.includes(params.period as string) ? "CLOSED" : "OPEN",
    }),
  ),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ items: [], page: 1, size: 50, totalCount: 0 });
  }),
  // 거래 문서 목록의 고르기 칸(제품은 주소의 id로 이름을 읽는다).
  http.get("*/api/v1/product/:id", () =>
    ok({ id: CABLE, itemCode: "0456", productName: "케이블" }),
  ),
  http.get("*/api/v1/product", () => ok({ items: [], page: 1, size: 20, totalCount: 0 })),
  http.get("*/api/v1/partner", () => ok({ items: [], page: 1, size: 20, totalCount: 0 })),
  http.get("*/api/v1/project", () => ok({ items: [], page: 1, size: 20, totalCount: 0 })),
  http.get("*/api/v1/cost/opening-cost", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ items: [], page: 1, size: 50, totalCount: 0 });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
  closedPeriods = [];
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

describe("S-86 창고 재고 평가액", () => {
  it("COST_VIEW가 없으면 화면을 열지 않고 메뉴에도 없다", async () => {
    open("/stock/valuation", "STOCK_OPERATE");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "재고 평가액" })).not.toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });

  it("합계·제품별 평균과 평가액을 보고, 단가 모르는 수량은 따로 알린다", async () => {
    open("/stock/valuation", "COST_VIEW");
    const table = await screen.findByRole("table", { name: "재고 평가액" });
    await within(table).findByRole("link", { name: "0123" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("0123UPS 10KUPS52,500,00012,500,000");
    expect(within(rows[1]!).getByRole("link", { name: "0123" })).toHaveAttribute(
      "href",
      `/products/${UPS}`,
    );
    expect(rows[2]).toHaveTextContent("0456케이블부품3——3");
    expect(screen.getByText("2026-12-10 평가액 합계 12,500,000원")).toBeInTheDocument();
    expect(
      screen.getByText(
        "단가를 모르는 재고 3개는 평가액에 넣지 않았습니다. 발주 품목 단가·초기 단가·발주 없이 입고 단가를 넣으면 반영됩니다.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "재고 평가액" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("기준일·검색어·창고를 주소에 담아 보낸다", async () => {
    const user = userEvent.setup();
    const router = open("/stock/valuation", "COST_VIEW");
    await screen.findByRole("table", { name: "재고 평가액" });

    await user.type(screen.getByLabelText("Item Code·제품명"), "UPS{Enter}");
    await user.click(screen.getByLabelText("창고"));
    await user.click(await screen.findByRole("option", { name: "본사 창고" }));
    fireEvent.change(screen.getByLabelText("기준일"), { target: { value: "2026-11-30" } });

    await waitFor(() => {
      const last = urls.at(-1)!;
      expect(last.searchParams.get("keyword")).toBe("UPS");
      expect(last.searchParams.get("warehouseId")).toBe(WH.id);
      expect(last.searchParams.get("asOfDate")).toBe("2026-11-30");
    });
    expect(router.state.location.search).toContain("asOfDate=2026-11-30");
  });

  it("CO3 단가 모름만 보고, 열 제목으로 정렬한다", async () => {
    const user = userEvent.setup();
    open("/stock/valuation", "COST_VIEW");
    const table = await screen.findByRole("table", { name: "재고 평가액" });

    await user.click(screen.getByLabelText("단가 모름만"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("unknownOnly")).toBe("true"));
    await user.click(within(table).getByRole("button", { name: /평가액/ }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("sort")).toBe("amountKrw,desc"));
    expect(urls.at(-1)!.searchParams.get("unknownOnly")).toBe("true");
  });

  it("CO7 마감 때 저장한 값이면 그렇게 알린다", async () => {
    server.use(
      http.get("*/api/v1/cost/stock-valuation", () =>
        ok({ ...VALUATION, asOfDate: "2026-11-30", closedPeriod: "2026-11" }),
      ),
    );
    open("/stock/valuation?asOfDate=2026-11-30", "COST_VIEW");
    expect(
      await screen.findByText(
        "2026-11 마감 때 저장한 값입니다. 마감 뒤에 넣은 단가는 들어가지 않습니다.",
      ),
    ).toBeInTheDocument();
  });

  it("미래 기준일은 부르지 않고 칸에 알린다", async () => {
    open("/stock/valuation?asOfDate=2999-01-01", "COST_VIEW");
    expect(await screen.findByText("기준일은 오늘까지 고릅니다")).toBeInTheDocument();
    expect(screen.queryByText(/평가액 합계/)).not.toBeInTheDocument();
    expect(screen.getByText("기준일을 오늘까지로 고르면 보입니다.")).toBeInTheDocument();
    expect(screen.queryByText(/총 0건/)).not.toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });

  it("TB11 기준일·조건 그대로 내보내고, 미래 기준일이면 막는다", async () => {
    const exported: URL[] = [];
    server.use(exportHandler("/api/v1/cost/stock-valuation/export", exported));
    const download = mockDownload();
    open(`/stock/valuation?asOfDate=2026-11-30&warehouseId=${WH.id}&unknownOnly=true`, "COST_VIEW");
    await screen.findByRole("table", { name: "재고 평가액" });
    await userEvent.setup().click(screen.getByRole("button", { name: "내보내기(CSV)" }));
    await waitFor(() => expect(download.names).toEqual([EXPORTED_NAME]));
    const params = exported[0]!.searchParams;
    expect(params.get("asOfDate")).toBe("2026-11-30");
    expect(params.get("warehouseId")).toBe(WH.id);
    expect(params.get("unknownOnly")).toBe("true");
    expect(params.has("page")).toBe(false);
    cleanup();

    open("/stock/valuation?asOfDate=2999-01-01", "COST_VIEW");
    expect(await screen.findByRole("button", { name: "내보내기(CSV)" })).toBeDisabled();
  });

  it("제품 하나로 열면 그 제품만 부르고 전체로 돌아갈 수 있다", async () => {
    const user = userEvent.setup();
    open(`/stock/valuation?productId=${UPS}`, "COST_VIEW");
    await user.click(await screen.findByRole("button", { name: "모든 제품 보기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("productId")).toBeNull());
    expect(urls[0]!.searchParams.get("productId")).toBe(UPS);
  });

  it("U4-21 기준일의 달이 마감됐는지 보이고 오늘·지난달 말로 바로 바꾼다", async () => {
    closedPeriods = ["2026-11"];
    const user = userEvent.setup();
    const router = open("/stock/valuation?asOfDate=2026-11-30", "COST_VIEW");
    expect(await screen.findByText("2026-11 마감")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "기준일 오늘" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("asOfDate")).toBeNull());
    expect(router.state.location.search).not.toContain("asOfDate");
    expect(await screen.findByText(`${today().slice(0, 7)} 열림`)).toBeInTheDocument();

    const lastMonthEnd = daysBefore(`${today().slice(0, 8)}01`, 1);
    await user.click(screen.getByRole("button", { name: "기준일 지난달 말" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("asOfDate")).toBe(lastMonthEnd));
    expect(screen.getByLabelText("기준일")).toHaveValue(lastMonthEnd);
  });

  it("U4-14 보는 중에 COST_VIEW가 빠져 조회가 403이면 다시 묻지 않고 바로 권한 없음 화면을 보인다", async () => {
    const user = userEvent.setup();
    open("/stock/valuation", "COST_VIEW");
    expect(await screen.findByText("2026-12-10 평가액 합계 12,500,000원")).toBeInTheDocument();
    server.use(
      http.get("*/api/v1/cost/stock-valuation", ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json(
          { status: 403, code: "FORBIDDEN", message: "권한이 없습니다", data: null },
          { status: 403 },
        );
      }),
    );
    me = { ...ME, permissions: ["STOCK_OPERATE"] };
    const valuationReads = () => urls.filter((u) => u.pathname.endsWith("/stock-valuation"));
    const before = valuationReads().length;

    await user.click(screen.getByRole("button", { name: "기준일 지난달 말" }));
    // 재시도(1·2·4초)를 기다리지 않고 바로 내 정보를 다시 읽어 권한 없음 화면과 바뀐 메뉴를 보인다.
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "재고 평가액" })).not.toBeInTheDocument();
    expect(valuationReads()).toHaveLength(before + 1);
  });

  it("U4-21 단가 모름 수량에서 초기 단가·이 제품의 발주 문서로 간다", async () => {
    const user = userEvent.setup();
    open("/stock/valuation", "COST_VIEW");
    const table = await screen.findByRole("table", { name: "재고 평가액" });
    await within(table).findByRole("link", { name: "0456" });
    // 단가를 다 아는 제품은 누를 것이 없다.
    expect(within(table).queryByRole("button", { name: /0123 단가 모름/ })).toBeNull();

    await user.click(
      within(table).getByRole("button", { name: "0456 단가 모름 3개 단가 넣을 곳" }),
    );
    expect(await screen.findByRole("menuitem", { name: "초기 단가" })).toHaveAttribute(
      "href",
      "/admin/opening/costs?keyword=0456&missing=true",
    );
    expect(screen.getByRole("menuitem", { name: "발주 없이 입고 단가" })).toHaveAttribute(
      "href",
      "/stock/valuation/unplanned-receipt-costs?keyword=0456&missing=true",
    );
    await user.click(screen.getByRole("menuitem", { name: "이 제품의 발주 문서" }));
    const product = await screen.findByRole("combobox", { name: "제품" });
    await waitFor(() => expect(product).toHaveValue("0456 케이블"));
    await waitFor(() => {
      const last = urls.at(-1)!;
      expect(last.pathname).toContain("/project/trade-document");
      expect(last.searchParams.get("productId")).toBe(CABLE);
      expect(last.searchParams.getAll("tradeType")).toEqual(["PURCHASE"]);
    });
  });
});
