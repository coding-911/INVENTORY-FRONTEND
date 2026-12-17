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

// S-10 홈 작업대와 재고 요약.
const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김홈",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
let me: Record<string, unknown> = ME;
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 5, totalCount });

const doc = (id: string, tradeType: string, documentNo: string, documentDate: string) => ({
  id,
  tradeType,
  documentNo,
  documentDate,
  status: "CONFIRMED",
  partner: { id: "p1", partnerName: "버티브" },
  project: { id: "pj1", projectCode: "P-1", projectName: "UPS 교체" },
});

let urls: URL[] = [];
const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    if (url.searchParams.getAll("tradeType").includes("PURCHASE"))
      return page(
        [
          doc("d-pre", "PRE_ORDER", "PRE-1", "2026-12-01"),
          doc("d-po", "PURCHASE", "PO-2", "2026-12-03"),
        ],
        15,
      );
    return page([doc("d-so", "SALES", "SO-1", "2026-12-02")]);
  }),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    urls.push(new URL(request.url));
    return page([
      {
        product: { id: "pr1", itemCode: "UPS-10", productName: "UPS 10kVA" },
        warehouse: { id: "w1", warehouseName: "본사" },
        location: { id: "l1", locationCode: "A-01" },
        ownerType: "OWN",
        quantity: 2,
      },
    ]);
  }),
  http.get("*/api/v1/inventory/stock-count", ({ request }) => {
    urls.push(new URL(request.url));
    return page([]);
  }),
  http.get("*/api/v1/admin/integrity-check", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ checkCode: "C3", checkName: "음수 재고", targetLabel: "UPS-10 A-01" }]);
  }),
  http.get("*/api/v1/admin/review", () =>
    page([
      {
        id: "r1",
        requestType: "UNPLANNED_RECEIPT",
        summary: "발주 없이 입고 3개",
        requestedBy: { id: "u2", name: "최재고" },
        requestedAt: "2026-12-07T09:00:00+09:00",
        status: "PENDING",
      },
    ]),
  ),
  http.get("*/api/v1/dashboard/home", () =>
    ok({
      projectCounts: { purchase: 12, sales: 9, preOrder: 0 },
      categories: [
        {
          category: { id: "c-ups", code: "UPS", name: "UPS" },
          warehouseQuantity: 40,
          availableQuantity: 7,
        },
        {
          category: { id: "c-bat", code: "BAT", name: "배터리" },
          warehouseQuantity: 0,
          availableQuantity: 0,
        },
      ],
    }),
  ),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
});
afterAll(() => server.close());

function open(queryClient = createQueryClient()) {
  const router = createMemoryRouter(routes, { initialEntries: ["/"] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const card = (name: string) => screen.findByRole("region", { name });

describe("S-10 홈 작업대", () => {
  it("재고·점검 권한이면 할 일 칸이 모두 보이고, 줄은 그 건이 골라진 처리 화면으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE", "AUDIT_VIEW", "APPROVE");
    open();

    // 입고 대기 = 발주서 + 선발주를 한 번에, 오래된 것부터.
    const receipt = await card("입고 대기");
    expect(await within(receipt).findByLabelText("15건")).toBeInTheDocument();
    const receiptLinks = within(receipt).getAllByRole("link");
    expect(receiptLinks[0]).toHaveTextContent("선발주 PRE-1");
    expect(receiptLinks[0]).toHaveAttribute("href", "/stock/receipt?documentId=d-pre");
    expect(receiptLinks[1]).toHaveAttribute("href", "/stock/receipt?documentId=d-po");
    expect(within(receipt).getByRole("link", { name: "입고 대기 모두 보기" })).toHaveAttribute(
      "href",
      "/stock/receipt",
    );

    const issue = await card("출고 대기");
    expect(await within(issue).findByRole("link", { name: /매출서 SO-1/ })).toHaveAttribute(
      "href",
      "/stock/issue?documentId=d-so",
    );
    expect(within(issue).getByRole("link", { name: "출고 대기 모두 보기" })).toHaveAttribute(
      "href",
      "/stock/issue",
    );
    const sent = urls.filter((u) => u.pathname.endsWith("trade-document"));
    expect(sent.map((u) => u.searchParams.getAll("tradeType"))).toEqual(
      expect.arrayContaining([["PURCHASE", "PRE_ORDER"], ["SALES"]]),
    );
    expect(sent).toHaveLength(2);
    for (const u of sent) {
      expect(u.searchParams.getAll("status")).toEqual(["CONFIRMED"]);
      expect(u.searchParams.get("hasRemaining")).toBe("true");
      expect(u.searchParams.get("route")).toBe("WAREHOUSE");
      expect(u.searchParams.get("sort")).toBe("documentDate,asc");
    }

    expect(
      await within(await card("검수 대기")).findByText("UPS-10 UPS 10kVA"),
    ).toBeInTheDocument();
    const stock = urls.find((u) => u.pathname.endsWith("inventory/stock"))!;
    expect(stock.searchParams.getAll("stockCondition")).toEqual(["INSPECTION"]);

    // 내 실사: 내가 담당인 준비·진행 중 실사.
    expect(
      await within(await card("내 실사")).findByText("맡은 실사가 없습니다"),
    ).toBeInTheDocument();
    const counts = urls.find((u) => u.pathname.endsWith("stock-count"))!;
    expect(counts.searchParams.get("assigneeId")).toBe(ME.id);
    expect(counts.searchParams.getAll("status")).toEqual(["PREPARED", "IN_PROGRESS"]);

    expect(
      await within(await card("승인·확인 대기")).findByRole("link", { name: /발주 없이 입고 3개/ }),
    ).toHaveAttribute("href", "/admin/review/r1");
    expect(await within(await card("정합성 문제")).findByText("C3 음수 재고")).toBeInTheDocument();
    expect(
      urls.find((u) => u.pathname.endsWith("integrity-check"))!.searchParams.get("openOnly"),
    ).toBe("true");
  });

  it("권한이 없으면 승인 기다리는 내 요청만 보고, 다른 목록은 부르지 않는다", async () => {
    open();
    expect(await card("승인 기다리는 내 요청")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getAllByRole("region").map((r) => r.getAttribute("aria-labelledby")),
      ).toHaveLength(3),
    );
    expect(screen.queryByRole("region", { name: "입고 대기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "정합성 문제" })).not.toBeInTheDocument();
    expect(urls).toEqual([]);
  });

  it("작업대 아래에 진행 중 프로젝트 수와 품목군별 창고 재고를 보이고, 누르면 같은 기준의 목록으로 간다", async () => {
    open();

    const projects = await card("진행 중 프로젝트");
    expect(await within(projects).findByLabelText("발주서 프로젝트 12개")).toBeInTheDocument();
    expect(within(projects).getByLabelText("매출서 프로젝트 9개")).toBeInTheDocument();
    expect(within(projects).getByLabelText("선발주 프로젝트 0개")).toBeInTheDocument();
    // 누르면 같은 기준의 프로젝트 목록으로 간다.
    expect(within(projects).getByRole("link", { name: "매출서 프로젝트 보기" })).toHaveAttribute(
      "href",
      "/projects?tradeType=SALES&status=ACTIVE&includeStock=false",
    );

    const categories = await card("품목군별 창고 재고");
    const ups = await within(categories).findByRole("link", { name: "UPS 재고 보기" });
    expect(ups).toHaveAttribute("href", "/stock?categoryId=c-ups&internalOnly=true");
    expect(within(ups).getByLabelText("UPS 창고 재고 40개")).toBeInTheDocument();
    expect(within(ups).getByText("배정 가능 7")).toBeInTheDocument();
    // 재고가 없는 품목군도 카드가 있다.
    expect(within(categories).getByLabelText("배터리 창고 재고 0개")).toBeInTheDocument();
  });

  const down = () =>
    HttpResponse.json(
      { status: 500, code: "INTERNAL_ERROR", message: "서버 오류가 발생했습니다", data: null },
      { status: 500 },
    );

  it("집계를 못 읽으면 오류를 보이고 작업대는 그대로 쓰며, 다시 시도하면 읽는다", async () => {
    server.use(http.get("*/api/v1/dashboard/home", down));
    const ui = userEvent.setup();
    open();
    const alert = await screen.findByRole("alert");
    expect(await card("승인 기다리는 내 요청")).toBeInTheDocument();
    server.resetHandlers();
    await ui.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByLabelText("발주서 프로젝트 12개")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("할 일 칸을 못 읽으면 그 칸에 오류와 다시 시도를 보이고, 누르면 읽는다", async () => {
    me = withPermissions("APPROVE");
    server.use(http.get("*/api/v1/admin/review", down));
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const ui = userEvent.setup();
    open(queryClient);
    const reviews = await card("승인·확인 대기");
    const retry = await within(reviews).findByRole("button", { name: "다시 시도" });
    expect(within(reviews).queryByText("기다리는 요청이 없습니다")).not.toBeInTheDocument();
    server.resetHandlers();
    await ui.click(retry);
    expect(
      await within(reviews).findByRole("link", { name: /발주 없이 입고 3개/ }),
    ).toBeInTheDocument();
    expect(within(reviews).queryByRole("alert")).not.toBeInTheDocument();
  });
});
