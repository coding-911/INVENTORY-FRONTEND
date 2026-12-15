import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { daysBefore, today } from "./work";

// 고른 칸을 다시 열면 검색하지 않은 목록이 모두 보이고, 같은 것을 또 골라도 그에 딸린 값이 남는다.
// 장비 고르기가 있는 폼은 equipmentForms.test.tsx에서 본다.

const PARTNER = { id: "partner-1", partnerName: "버티브" };
const projects = ["P-1", "P-2"].map((projectCode) => ({
  id: projectCode,
  projectCode,
  projectName: "현장",
  status: "ACTIVE",
}));
const products = ["C-1", "C-2"].map((itemCode) => ({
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
const documents = ["D-1", "D-2"].map((documentNo) => ({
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

const answers: Record<string, unknown> = {
  "/user/me": {
    id: "user-1",
    loginId: "kim",
    name: "김창고",
    role: { id: "role-1", code: "ADMIN", name: "관리" },
    permissions: ["STOCK_OPERATE", "STOCK_ADJUST", "RECORD_CORRECT"],
    mustChangePassword: false,
  },
  "/project/P-1": { ...projects[0], documents: [{ ...documents[0], tradeType: "SALES" }] },
  "/product/C-1": products[0],
  "/inventory/cutover": { cutoverDate: daysBefore(today(), 1), locked: false, version: 1 },
  "/allocation/available": {
    productId: "C-1",
    availableQuantity: 5,
    owners: [
      { ownerType: "OWN", stockQuantity: 3, allocatedQuantity: 0, availableQuantity: 3 },
      {
        ownerType: "THIRD_PARTY",
        ownerPartner: PARTNER,
        stockQuantity: 2,
        allocatedQuantity: 0,
        availableQuantity: 2,
      },
    ],
  },
  "/loan/loan-1": {
    id: "loan-1",
    loanNo: "LN-1",
    direction: "IN",
    partner: PARTNER,
    settlementMethod: "RETURN_ORIGINAL",
    status: "OPEN",
    lines: [
      { id: "ll", lineNo: 1, product: products[0], quantity: 5, movedQuantity: 5 },
      { id: "l2", lineNo: 2, product: products[1], quantity: 5, movedQuantity: 5 },
    ],
    version: 1,
  },
  ...Object.fromEntries(documents.map((d) => [`/project/trade-document/${d.id}`, d])),
  ...Object.fromEntries(loans.map((l) => [`/loan/${l.id}`, l])),
};

/** 검색어가 있으면 코드·번호에 든 것만 준다. */
const search = (url: URL, param: string, items: unknown[], codeOf: (item: never) => string) => {
  const keyword = url.searchParams.get(param);
  return page(items.filter((item) => !keyword || codeOf(item as never).includes(keyword)));
};

const server = setupServer(
  http.get("*/api/v1/*", ({ request }) => {
    const url = new URL(request.url);
    const path = url.pathname.replace("/api/v1", "");
    if (path in answers) return ok(answers[path]);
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

type UI = ReturnType<typeof userEvent.setup>;

async function choose(ui: UI, label: string, option: RegExp) {
  await ui.click(await screen.findByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

/** 검색해서 고른다. 고른 값은 검색하지 않은 목록의 같은 항목과 다른 객체다. */
async function searchAndChoose(ui: UI, label: string, typed: string, option: RegExp) {
  await ui.type(await screen.findByRole("combobox", { name: label }), typed);
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await ui.click(screen.getByRole("option", { name: option }));
}

it.each<{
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
}>([
  {
    name: "S-51 배정하기의 제품 → 소유",
    path: "/allocations/new?productId=C-1",
    label: "제품",
    option: /^C-1/,
    fill: async (ui) => ui.click(await screen.findByRole("radio", { name: "타사(버티브) 고르기" })),
    expectKept: () =>
      expect(screen.getByRole("radio", { name: "타사(버티브) 고르기" })).toBeChecked(),
  },
  {
    name: "S-84 초기 재고의 위치 → 상태",
    path: "/admin/opening",
    label: "위치",
    typed: "A-01",
    option: /^A-01/,
    fill: (ui) => choose(ui, "상태", /^불량$/),
    expectKept: () =>
      expect(screen.getByRole("combobox", { name: "상태" })).toHaveTextContent("불량"),
  },
  {
    name: "S-85 기준일 전 납품의 프로젝트 → 매출 문서",
    path: "/admin/pre-cutover-delivery",
    label: "프로젝트",
    typed: "P-1",
    option: /^P-1/,
    fill: (ui) => choose(ui, "매출 문서 (선택)", /D-1/),
    expectKept: () =>
      expect(screen.getByRole("combobox", { name: "매출 문서 (선택)" })).toHaveTextContent("D-1"),
  },
  {
    name: "S-61 직납의 발주 문서 → 발주 품목",
    path: "/stock/direct-delivery?documentId=sales",
    label: "발주 문서",
    typed: "D-1",
    option: /D-1/,
    fill: (ui) => choose(ui, "발주 품목", /^2번/),
    expectKept: () =>
      expect(screen.getByRole("combobox", { name: "발주 품목" })).toHaveTextContent("2번"),
  },
  {
    name: "S-61 차입 직납의 차입 문서 → 대차 품목",
    path: "/stock/direct-delivery?documentId=sales",
    label: "차입 문서",
    typed: "LN-7",
    option: /LN-7/,
    before: async (ui) => ui.click(await screen.findByRole("radio", { name: "차입" })),
    fill: (ui) => choose(ui, "대차 품목", /^2\./),
    expectKept: () =>
      expect(screen.getByRole("combobox", { name: "대차 품목" })).toHaveTextContent("2."),
  },
  {
    name: "S-72 정산 방식의 매출 문서",
    path: "/stock/loans/loan-1/settlement-method",
    label: "매출 문서",
    typed: "D-1",
    option: /^D-1/,
    before: async (ui) => ui.click(await screen.findByRole("radio", { name: /^현물/ })),
    expectKept: () =>
      expect(screen.getByRole("combobox", { name: "매출 문서" })).toHaveValue("D-1 · 2026-12-01"),
  },
])("$name: 다시 열면 목록이 모두 보이고, 같은 것을 또 골라도 남는다", async (c) => {
  answers["/project/trade-document/sales"] = {
    ...documents[0],
    id: "sales",
    tradeType: "SALES",
    lines: [documents[0]!.lines[0]],
  };
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [c.path] })} />
    </QueryClientProvider>,
  );
  const ui = userEvent.setup();
  await c.before?.(ui);
  if (c.typed) await searchAndChoose(ui, c.label, c.typed, c.option);
  await c.fill?.(ui);
  c.expectKept();

  // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
  await new Promise((resolve) => setTimeout(resolve, 400));
  await ui.click(screen.getByRole("combobox", { name: c.label }));
  const list = await screen.findByRole("listbox");
  await waitFor(() => expect(within(list).getAllByRole("option").length).toBeGreaterThanOrEqual(2));
  await ui.click(within(list).getByRole("option", { name: c.option }));
  c.expectKept();
});
