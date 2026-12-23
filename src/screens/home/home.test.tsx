import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { daysBefore, today } from "../common/work";
import { lateDays, readFirstStepsShown } from "./home";

// S-10 홈: 내 할 일 → 주의 → 최근 본 것 → 현황.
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

/** 오늘에서 n일 앞선 날의 오전 9시(서울). */
const ago = (n: number) => `${daysBefore(today(), n)}T09:00:00+09:00`;

let urls: URL[] = [];
let overdueLoans = 0;
let expiring = 0;
let months: object[] = [];
const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    if (url.searchParams.getAll("status").includes("DRAFT"))
      return page(
        [
          { ...doc("d-old", "SALES", "SO-9", "2026-11-01"), status: "DRAFT", createdAt: ago(8) },
          { ...doc("d-new", "PURCHASE", "PO-9", "2026-01-01"), status: "DRAFT", createdAt: ago(7) },
        ],
        12,
      );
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
        summary: "발주 외 입고 · 한빛 · 3개",
        requestedBy: { id: "u2", name: "최재고" },
        requestedAt: ago(10),
        status: "PENDING",
      },
    ]),
  ),
  http.get("*/api/v1/loan", ({ request }) => {
    urls.push(new URL(request.url));
    return page([], overdueLoans);
  }),
  http.get("*/api/v1/equipment/warranty", ({ request }) => {
    urls.push(new URL(request.url));
    return page([], expiring);
  }),
  http.get("*/api/v1/inventory/period-closing", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ cutoverDate: "2026-10-01", items: months, page: 1, size: 200, totalCount: 3 });
  }),
  http.get("*/api/v1/dashboard/home", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({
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
    });
  }),
  ...layoutHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
  overdueLoans = 0;
  expiring = 0;
  months = [];
  localStorage.clear();
  sessionStorage.clear();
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
const sent = (path: string) => urls.filter((u) => u.pathname.endsWith(path));
const headings = (region: HTMLElement) =>
  within(region)
    .getAllByRole("heading", { level: 3 })
    .map((h) => h.textContent);
const down = () =>
  HttpResponse.json(
    { status: 500, code: "INTERNAL_ERROR", message: "서버 오류가 발생했습니다", data: null },
    { status: 500 },
  );
/** 실패를 바로 보려고 저절로 다시 읽지 않게 한다. */
function noRetry() {
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  return queryClient;
}

describe("S-10 홈", () => {
  it("내 할 일 → 주의 → 최근 본 것 → 현황 순서다", async () => {
    open();
    await card("내 할 일");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "내 할 일",
      "주의",
      "최근 본 것",
      "현황",
    ]);
  });
});

describe("처음 시작(MS2)", () => {
  function setup(cutover: object) {
    server.use(
      http.get("*/api/v1/warehouse", () => page([{}])),
      // 자사 위치는 있고 수리처·대여처 위치는 아직 없다.
      http.get("*/api/v1/warehouse/location", ({ request }) =>
        new URL(request.url).searchParams.getAll("locationType").includes("INTERNAL")
          ? page([{}])
          : page([]),
      ),
      http.get("*/api/v1/partner", () => page([{}])),
      http.get("*/api/v1/product", () => page([])),
      http.get("*/api/v1/inventory/cutover", () => ok(cutover)),
    );
  }

  it("기준 정보 관리자에게 설정 순서와 끝난 것·남은 것을 보이고, 누르면 그 화면으로 간다", async () => {
    me = withPermissions("MASTER_MANAGE");
    setup({ cutoverDate: "2026-10-01", locked: false });
    open();
    const list = await screen.findByRole("list", { name: "처음 시작 순서" });
    await waitFor(() => expect(within(list).getAllByText("남음")).toHaveLength(3));
    const state = (name: RegExp) =>
      within(within(list).getByRole("link", { name })).queryByText(/완료|남음/)?.textContent;
    expect(state(/1\. 창고와 자사 위치/)).toBe("완료");
    expect(state(/2\. 거래처/)).toBe("완료");
    expect(state(/3\. 수리처·대여처 위치/)).toBe("남음");
    expect(state(/4\. 제품/)).toBe("남음");
    expect(state(/5\. 기준일 정하기/)).toBe("완료");
    expect(state(/6\. 초기 재고 넣기/)).toBe("남음");
    expect(screen.getByText("위에서부터 차례로 설정합니다. 남은 일 3개")).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: /4\. 제품/ })).toHaveAttribute(
      "href",
      "/products",
    );
  });

  it("마감한 달이 있으면 보이지 않고, 권한이 없으면 묻지도 않는다", async () => {
    me = withPermissions("MASTER_MANAGE");
    months = [{ periodMonth: "2026-10", status: "CLOSED" }];
    setup({ cutoverDate: "2026-10-01", locked: true });
    open();
    await card("내 할 일");
    await waitFor(() => expect(sent("/inventory/period-closing").length).toBeGreaterThan(0));
    expect(screen.queryByRole("heading", { name: "처음 시작" })).not.toBeInTheDocument();
    cleanup();
    me = ME;
    urls = [];
    open();
    await card("내 할 일");
    expect(screen.queryByRole("heading", { name: "처음 시작" })).not.toBeInTheDocument();
    expect(sent("/inventory/period-closing")).toHaveLength(0);
  });

  it("지난번에 보였는지 기억해 자리를 비워 두고, 달을 마감하면 잊는다", async () => {
    me = withPermissions("MASTER_MANAGE");
    setup({ cutoverDate: "2026-10-01", locked: true });
    open();
    await screen.findByRole("heading", { name: "처음 시작" });
    await waitFor(() => expect(readFirstStepsShown(String(me.id))).toBe(true));
    cleanup();
    months = [{ periodMonth: "2026-10", status: "CLOSED" }];
    open();
    await waitFor(() => expect(readFirstStepsShown(String(me.id))).toBe(false));
    expect(screen.queryByRole("heading", { name: "처음 시작" })).not.toBeInTheDocument();
  });
});

describe("내 할 일", () => {
  it("할 일 칸이 권한대로 승인부터 보이고, 줄은 그 건이 골라진 처리 화면으로 간다", async () => {
    me = withPermissions("STOCK_OPERATE", "DOCUMENT_MANAGE", "APPROVE");
    open();

    expect(headings(await card("내 할 일"))).toEqual([
      "승인·확인 대기",
      "입고 대기",
      "출고 대기",
      "검수 대기",
      "내 실사",
      "확정할 문서",
      "잔량 남은 매출 문서",
    ]);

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
    const waiting = sent("trade-document").filter((u) => u.searchParams.has("route"));
    expect(waiting.map((u) => u.searchParams.getAll("tradeType"))).toEqual(
      expect.arrayContaining([["PURCHASE", "PRE_ORDER"], ["SALES"]]),
    );
    expect(waiting).toHaveLength(2);
    for (const u of waiting) {
      expect(u.searchParams.getAll("status")).toEqual(["CONFIRMED"]);
      expect(u.searchParams.get("hasRemaining")).toBe("true");
      expect(u.searchParams.get("route")).toBe("WAREHOUSE");
      expect(u.searchParams.get("sort")).toBe("documentDate,asc");
    }

    expect(
      await within(await card("검수 대기")).findByText("UPS-10 UPS 10kVA"),
    ).toBeInTheDocument();
    // 누른 재고만 보이게 제품과 창고로 찾은 검수 판정 목록으로 간다.
    expect(
      within(await card("검수 대기")).getByRole("link", { name: /UPS-10 UPS 10kVA/ }),
    ).toHaveAttribute("href", "/stock/inspection?keyword=UPS-10&warehouseId=w1");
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
      await within(await card("승인·확인 대기")).findByRole("link", {
        name: /^발주 없이 입고 · 한빛 · 3개/,
      }),
    ).toHaveAttribute("href", "/admin/review/r1");
    expect(
      within(await card("승인·확인 대기")).getByRole("link", { name: "승인·확인 대기 모두 보기" }),
    ).toHaveAttribute("href", "/admin/review?sort=requestedAt,asc");
    // 입고·출고 문서의 날짜는 기한이 아니라 며칠 지났는지 보이지 않는다.
    expect(within(receipt).queryByText(/일 지남/)).not.toBeInTheDocument();
    expect(within(issue).queryByText(/일 지남/)).not.toBeInTheDocument();
  });

  it("문서 담당의 칸: 잔량 남은 매출 문서는 경로와 상관없이, 단가 빠진 문서는 단가를 넣을 수 있는 사람에게만", async () => {
    me = withPermissions("DOCUMENT_MANAGE", "COST_VIEW", "COST_EDIT");
    open();
    const sales = await card("잔량 남은 매출 문서");
    expect(await within(sales).findByRole("link", { name: /매출서 SO-1/ })).toHaveAttribute(
      "href",
      "/trade-documents/d-so",
    );
    expect(
      within(sales).getByRole("link", { name: "잔량 남은 매출 문서 모두 보기" }),
    ).toHaveAttribute(
      "href",
      "/trade-documents?tradeType=SALES&status=CONFIRMED&hasRemaining=true&sort=documentDate,asc",
    );
    const open1 = sent("trade-document").find(
      (u) => u.searchParams.get("hasRemaining") === "true" && !u.searchParams.has("route"),
    );
    expect(open1!.searchParams.getAll("tradeType")).toEqual(["SALES"]);
    expect(open1!.searchParams.getAll("status")).toEqual(["CONFIRMED"]);

    const missing = await card("단가 빠진 문서");
    expect(within(missing).getByRole("link", { name: "단가 빠진 문서 모두 보기" })).toHaveAttribute(
      "href",
      "/trade-documents?priceMissing=true&sort=documentDate,asc",
    );
    expect(sent("trade-document").some((u) => u.searchParams.get("priceMissing") === "true")).toBe(
      true,
    );
  });

  it("단가 빠진 문서 칸은 금액 권한이 없으면 보이지 않고 묻지도 않는다", async () => {
    me = withPermissions("DOCUMENT_MANAGE");
    open();
    await card("확정할 문서");
    expect(screen.queryByRole("heading", { name: "단가 빠진 문서" })).not.toBeInTheDocument();
    expect(sent("trade-document").some((u) => u.searchParams.has("priceMissing"))).toBe(false);
  });

  it("확정할 문서: 작성 중인 문서를 오래된 것부터 보이고, 7일 넘게 기다린 것은 며칠 지났는지 보인다", async () => {
    me = withPermissions("DOCUMENT_MANAGE");
    open();
    const drafts = await card("확정할 문서");
    const old = await within(drafts).findByRole("link", { name: /매출서 SO-9/ });
    expect(old).toHaveAttribute("href", "/trade-documents/d-old");
    expect(old).toHaveTextContent("8일 지남");
    expect(within(drafts).getByRole("link", { name: /발주서 PO-9/ })).not.toHaveTextContent("지남");
    expect(within(drafts).getByLabelText("12건")).toBeInTheDocument();
    expect(within(drafts).getByRole("link", { name: "확정할 문서 모두 보기" })).toHaveAttribute(
      "href",
      "/trade-documents?status=DRAFT&sort=createdAt,asc",
    );
    const [query] = sent("trade-document");
    expect(query!.searchParams.getAll("status")).toEqual(["DRAFT"]);
    expect(query!.searchParams.get("sort")).toBe("createdAt,asc");
    // 승인 권한이 없으면 내가 낸 요청은 맨 뒤다. 재고 칸은 없다.
    expect(headings(await card("내 할 일"))).toEqual([
      "확정할 문서",
      "잔량 남은 매출 문서",
      "승인 기다리는 내 요청",
    ]);
    expect(
      await within(await card("승인 기다리는 내 요청")).findByText("10일 지남"),
    ).toBeInTheDocument();
  });

  it("며칠 지났는지는 서울 날짜로 세고 7일까지는 보이지 않는다", () => {
    expect(lateDays(daysBefore(today(), 7))).toBeUndefined();
    expect(lateDays(daysBefore(today(), 8))).toBe(8);
    // 서울 자정 직후는 UTC로는 전날이다.
    expect(lateDays(`${daysBefore(today(), 8)}T00:30:00+09:00`)).toBe(8);
    expect(lateDays(undefined)).toBeUndefined();
  });

  it("권한이 없으면 승인 기다리는 내 요청만 보고, 다른 할 일·정합성·마감은 부르지 않는다", async () => {
    open();
    expect(headings(await card("내 할 일"))).toEqual(["승인 기다리는 내 요청"]);
    expect(await within(await card("주의")).findByText("지금 챙길 것이 없습니다")).toBeVisible();
    for (const path of ["trade-document", "inventory/stock", "stock-count"])
      expect(sent(path)).toEqual([]);
    for (const path of ["integrity-check", "period-closing"]) expect(sent(path)).toEqual([]);
  });

  it("할 일 칸을 못 읽으면 그 칸에 오류와 다시 시도를 보이고, 누르면 읽는다", async () => {
    me = withPermissions("APPROVE");
    server.use(http.get("*/api/v1/admin/review", down));
    const ui = userEvent.setup();
    open(noRetry());
    const reviews = await card("승인·확인 대기");
    const retry = await within(reviews).findByRole("button", { name: "다시 시도" });
    expect(within(reviews).queryByText("기다리는 요청이 없습니다")).not.toBeInTheDocument();
    server.resetHandlers();
    await ui.click(retry);
    expect(
      await within(reviews).findByRole("link", { name: /^발주 없이 입고 · 한빛 · 3개/ }),
    ).toBeInTheDocument();
    expect(within(reviews).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("주의", () => {
  it("있는 것만 수와 함께 보이고, 누르면 같은 조건의 목록으로 간다", async () => {
    me = withPermissions("AUDIT_VIEW", "CLOSING");
    overdueLoans = 2;
    expiring = 1234;
    months = [
      { period: "2026-12", status: "OPEN", closable: false },
      { period: "2026-11", status: "OPEN", closable: true },
      { period: "2026-10", status: "CLOSED", closable: false },
    ];
    open();
    const panel = await card("주의");
    const line = async (name: RegExp) => {
      const link = await within(panel).findByRole("link", { name });
      return [link.textContent, link.getAttribute("href")];
    };
    expect(await line(/대차/)).toEqual(["기한 지난 대차2건", "/stock/loans?overdue=true"]);
    expect(await line(/보증/)).toEqual([
      "30일 안에 끝나는 보증1,234건",
      "/warranty?expiringWithinDays=30",
    ]);
    expect(await line(/정합성/)).toEqual(["해결 안 된 정합성 문제1건", "/admin/integrity"]);
    // 끝나지 않은 이번 달은 마감하라고 하지 않는다.
    expect(await line(/마감/)).toEqual(["마감할 차례인 달2026-11", "/admin/closing"]);
    expect(sent("/loan")[0]!.searchParams.get("overdue")).toBe("true");
    expect(sent("/warranty")[0]!.searchParams.get("expiringWithinDays")).toBe("30");
    expect(sent("integrity-check")[0]!.searchParams.get("openOnly")).toBe("true");
    expect(within(panel).queryByText("지금 챙길 것이 없습니다")).not.toBeInTheDocument();
  });

  it("0인 줄은 보이지 않고, 마감할 차례인 달이 없으면 마감도 보이지 않는다", async () => {
    me = withPermissions("CLOSING");
    overdueLoans = 1;
    months = [{ period: "2026-12", status: "OPEN", closable: false }];
    open();
    const panel = await card("주의");
    expect(await within(panel).findByRole("link", { name: /기한 지난 대차/ })).toBeVisible();
    await waitFor(() =>
      expect(within(panel).queryByText("확인하는 중입니다")).not.toBeInTheDocument(),
    );
    expect(within(panel).getAllByRole("link")).toHaveLength(1);
  });

  it("읽는 중이거나 못 읽었으면 없다고 하지 않고, 다시 시도하면 읽는다", async () => {
    let answer = () => {};
    const waiting = new Promise<void>((done) => (answer = done));
    server.use(
      http.get("*/api/v1/loan", down),
      http.get("*/api/v1/equipment/warranty", async () => {
        await waiting;
        return page([], 0);
      }),
    );
    const ui = userEvent.setup();
    open(noRetry());
    const panel = await card("주의");
    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("확인하지 못했습니다: 기한 지난 대차");
    expect(within(panel).getByText("확인하는 중입니다")).toBeInTheDocument();
    expect(within(panel).queryByText("지금 챙길 것이 없습니다")).not.toBeInTheDocument();
    answer();
    await waitFor(() =>
      expect(within(panel).queryByText("확인하는 중입니다")).not.toBeInTheDocument(),
    );
    expect(within(panel).queryByText("지금 챙길 것이 없습니다")).not.toBeInTheDocument();
    server.resetHandlers();
    await ui.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await within(panel).findByText("지금 챙길 것이 없습니다")).toBeInTheDocument();
    expect(within(panel).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("최근 본 것", () => {
  it("내가 본 상세를 새것부터 여덟 개까지 종류와 제목으로 보인다", async () => {
    localStorage.setItem(
      `recent.${ME.id}`,
      JSON.stringify(
        Array.from({ length: 10 }, (_, n) => ({
          path: `/projects/p${n}`,
          kind: "프로젝트",
          title: `공사 ${n}`,
        })),
      ),
    );
    localStorage.setItem(
      "recent.other",
      JSON.stringify([{ path: "/x", kind: "장비", title: "남" }]),
    );
    open();
    const links = within(await card("최근 본 것")).getAllByRole("link");
    expect(links).toHaveLength(8);
    expect(links[0]).toHaveTextContent("프로젝트공사 0");
    expect(links[0]).toHaveAttribute("href", "/projects/p0");
  });

  it("본 것이 없으면 한 줄로 알린다", async () => {
    open();
    expect(
      within(await card("최근 본 것")).getByText("프로젝트·문서·장비 상세를 열면 여기에 남습니다"),
    ).toBeInTheDocument();
  });
});

describe("현황", () => {
  it("할 일이 있는 사람에게는 접혀 있고 읽지 않는다. 펼친 것은 사람마다 기억한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const ui = userEvent.setup();
    open();
    const toggle = await screen.findByRole("button", { name: "현황 펼치기" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "진행 중 프로젝트" })).not.toBeInTheDocument();
    expect(await within(await card("입고 대기")).findByLabelText("15건")).toBeInTheDocument();
    expect(sent("dashboard/home")).toEqual([]);

    await ui.click(toggle);
    expect(await screen.findByLabelText("발주서 프로젝트 12개")).toBeInTheDocument();
    cleanup();
    open();
    expect(await screen.findByRole("button", { name: "현황 접기" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    cleanup();
    me = { ...withPermissions("STOCK_OPERATE"), id: "0195f0b2-0000-7000-8000-000000000002" };
    open();
    expect(await screen.findByRole("button", { name: "현황 펼치기" })).toBeInTheDocument();
  });

  it("할 일이 없는 사람에게는 펼쳐 있고, 접으면 접힌 채로 남는다", async () => {
    me = withPermissions("COST_VIEW");
    const ui = userEvent.setup();
    open();
    await ui.click(await screen.findByRole("button", { name: "현황 접기" }));
    expect(screen.queryByRole("region", { name: "진행 중 프로젝트" })).not.toBeInTheDocument();
    cleanup();
    open();
    expect(await screen.findByRole("button", { name: "현황 펼치기" })).toBeInTheDocument();
  });

  it("진행 중 프로젝트 수와 품목군별 창고 재고를 보이고, 누르면 같은 기준의 목록으로 간다", async () => {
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
    const table = await within(categories).findByRole("table", { name: "품목군별 창고 재고" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) => [...row.children].map((c) => c.textContent)),
    ).toEqual([
      ["품목군", "창고 재고", "배정 가능"],
      ["UPS", "40", "7"],
      // 재고가 없는 품목군도 줄이 있다.
      ["배터리", "0", "0"],
    ]);
    expect(within(table).getByRole("link", { name: "UPS" })).toHaveAttribute(
      "href",
      "/stock?categoryId=c-ups&internalOnly=true",
    );
  });

  it("집계를 못 읽으면 오류를 보이고 할 일은 그대로 쓰며, 다시 시도하면 읽는다", async () => {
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
});
