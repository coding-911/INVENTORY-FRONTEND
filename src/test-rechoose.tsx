import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createQueryClient } from "./queryClient";
import { routes } from "./router";

// 고른 칸을 다시 열면 검색하지 않은 목록이 모두 보이고, 같은 것을 또 골라도 그에 딸린 값이 남는다.
// 장비 고르기가 있는 폼은 test-equipmentForms.tsx로 본다. 화면 문구는 여기 두지 않고 사례로 받는다.

export const PARTNER = { id: "partner-1", partnerName: "버티브" };
const projects = ["P-1", "P-2"].map((projectCode) => ({
  id: projectCode,
  projectCode,
  projectName: "현장",
  status: "ACTIVE",
}));
/** 제품 C-1, C-2. */
export const products = ["C-1", "C-2"].map((itemCode) => ({
  id: itemCode,
  itemCode,
  productName: "케이블",
  serialManaged: false,
  isActive: true,
}));
const locations = ["A-01", "B-01"].map((locationCode) => ({
  id: locationCode,
  locationCode,
  locationName: "선반",
  locationType: "INTERNAL",
  isActive: true,
}));
/** 품목이 둘인 거래 문서 D-1, D-2. */
export const documents = ["D-1", "D-2"].map((documentNo) => ({
  id: documentNo,
  documentNo,
  documentDate: "2026-12-01",
  tradeType: "PURCHASE",
  status: "CONFIRMED",
  partner: PARTNER,
  lines: [1, 2].map((lineNo) => ({
    id: `${documentNo}-${lineNo}`,
    lineNo,
    product: products[0],
    route: "DIRECT",
    quantity: 5,
    fulfilledQuantity: 0,
    remainingQuantity: 5,
  })),
}));

/** 남은 품목이 둘인 차입 문서. */
const loans = ["LN-7", "LN-8"].map((loanNo) => ({
  id: loanNo,
  loanNo,
  direction: "IN",
  partner: PARTNER,
  settlementMethod: "IN_KIND",
  status: "OPEN",
  lines: [1, 2].map((lineNo) => ({
    id: `${loanNo}-${lineNo}`,
    lineNo,
    product: products[0],
    quantity: 5,
    movedQuantity: 0,
  })),
}));

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

const COMMON: Record<string, unknown> = {
  "/user/me": {
    id: "user-1",
    loginId: "kim",
    name: "김창고",
    role: { id: "role-1", code: "ADMIN", name: "관리" },
    permissions: ["STOCK_OPERATE", "STOCK_ADJUST", "RECORD_CORRECT"],
    mustChangePassword: false,
  },
  "/product/C-1": products[0],
  ...Object.fromEntries(documents.map((d) => [`/project/trade-document/${d.id}`, d])),
  ...Object.fromEntries(loans.map((l) => [`/loan/${l.id}`, l])),
};

/** 검색어가 있으면 코드·번호에 든 것만 준다. */
const search = (url: URL, param: string, items: unknown[], codeOf: (item: never) => string) => {
  const keyword = url.searchParams.get(param);
  return page(items.filter((item) => !keyword || codeOf(item as never).includes(keyword)));
};

type UI = ReturnType<typeof userEvent.setup>;

export async function choose(ui: UI, label: string, option: RegExp) {
  await ui.click(await screen.findByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

/** 검색해서 고른다. 고른 값은 검색하지 않은 목록의 같은 항목과 다른 객체다. */
async function searchAndChoose(ui: UI, label: string, typed: string, option: RegExp) {
  await ui.type(await screen.findByRole("combobox", { name: label }), typed);
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await ui.click(screen.getByRole("option", { name: option }));
}

interface Case {
  name: string;
  path: string;
  /** 고를 칸과 고를 것. 목록에는 늘 둘이 있다. */
  label: string;
  /** 처음 고를 때의 검색어. 주소로 이미 골라져 있으면 비운다. */
  typed?: string;
  option: RegExp;
  before?: (ui: UI) => Promise<void>;
  /** 고른 것에 딸린 값을 넣는다. */
  fill?: (ui: UI) => Promise<void>;
  expectKept: () => void;
}

/** answers는 이 화면들만 부르는 조회의 응답(주소 → data). 어디에도 없는 조회는 빈 목록이다. */
export function rechoose(cases: Case[], answers: Record<string, unknown>) {
  const all = { ...COMMON, ...answers };
  const server = setupServer(
    http.get("*/api/v1/*", ({ request }) => {
      const url = new URL(request.url);
      const path = url.pathname.replace("/api/v1", "");
      if (path in all) return ok(all[path]);
      switch (path) {
        case "/project":
          return search(url, "keyword", projects, (p: { projectCode: string }) => p.projectCode);
        case "/product":
          return search(url, "keyword", products, (p: { itemCode: string }) => p.itemCode);
        case "/warehouse/location":
          return search(url, "keyword", locations, (l: { locationCode: string }) => l.locationCode);
        case "/project/trade-document":
          return search(url, "documentNo", documents, (d: { documentNo: string }) => d.documentNo);
        case "/loan":
          return search(url, "loanNo", loans, (l: { loanNo: string }) => l.loanNo);
        case "/equipment":
          return page([
            {
              id: "equipment-1",
              serialNo: "SN-1",
              product: products[1],
              currentLocation: locations[0],
            },
          ]);
        default:
          return page([]);
      }
    }),
  );

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterAll(() => server.close());

  it.each(cases)("$name: 다시 열면 목록이 모두 보이고, 같은 것을 또 골라도 남는다", async (c) => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [c.path] })} />
      </QueryClientProvider>,
    );
    // 파일의 첫 화면은 그리는 데 오래 걸릴 수 있다.
    await screen.findByRole("main", {}, { timeout: 5000 });
    const ui = userEvent.setup();
    await c.before?.(ui);
    await screen.findByRole("combobox", { name: c.label });
    if (c.typed) await searchAndChoose(ui, c.label, c.typed, c.option);
    await c.fill?.(ui);
    c.expectKept();

    // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await ui.click(screen.getByRole("combobox", { name: c.label }));
    const list = await screen.findByRole("listbox");
    await waitFor(() =>
      expect(within(list).getAllByRole("option").length).toBeGreaterThanOrEqual(2),
    );
    await ui.click(within(list).getByRole("option", { name: c.option }));
    c.expectKept();
  });
}
