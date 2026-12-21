import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import {
  approverHandler,
  APPROVERS,
  layoutHandlers,
  periodClosingHandler,
} from "../../test-handlers";
import { today } from "../common/work";

// S-42 발주 없이 입고, S-49 처리 상세의 거래처·관련 발주·사유 구분.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: true,
  isActive: true,
};
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "0195f0b2-0000-7000-8000-0000000000f1", warehouseName: "본사 창고" },
  isActive: true,
};
const VERTIV = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  partnerName: "버티브",
  roles: ["SUPPLIER"],
  isActive: true,
};
const PO = {
  id: "0195f0b2-0000-7000-8000-0000000003d1",
  tradeType: "PURCHASE",
  status: "COMPLETED",
  documentNo: "PO-001",
  documentDate: "2026-12-01",
  partner: { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "다른 공급사" },
  project: { id: "0195f0b2-0000-7000-8000-0000000000e9", projectCode: "P-1", projectName: "서울" },
};
const TX = "0195f0b2-0000-7000-8000-0000000000aa";
const TRANSACTION = {
  id: TX,
  transactionNo: "ST-20261201-000001",
  transactionType: "UNPLANNED_RECEIPT",
  businessDate: "2026-12-01",
  status: "POSTED",
  counterpartyPartner: { id: VERTIV.id, partnerName: "버티브" },
  referenceNo: "TS-9",
  reasonCode: "MIS_SHIPMENT",
  reason: "다른 모델 도착",
  source: { type: "TRADE_DOCUMENT", id: PO.id },
  lines: [],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];
let posts: { body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  periodClosingHandler,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/partner", () => page([VERTIV])),
  http.get("*/api/v1/product", () => page([UPS])),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    urls.push(new URL(request.url));
    return page([A01]);
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return page(url.searchParams.get("tradeType") === "PURCHASE" ? [PO] : []);
  }),
  http.get("*/api/v1/inventory/stock-transaction/:id", () => ok(TRANSACTION)),
  http.post("*/api/v1/inventory/unplanned-receipt", async ({ request }) => {
    posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
    return ok(
      { transaction: { id: TX }, reviewRequestId: "0195f0b2-0000-7000-8000-0000000009a1" },
      201,
    );
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
  posts = [];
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

describe("S-42 발주 없이 입고", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/stock/unplanned-receipt");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("거래처·사유 구분·사유·승인자가 없으면 보내지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/unplanned-receipt");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "입고" }));
    expect(await screen.findByText("거래처를 골라 주세요")).toBeInTheDocument();
    expect(screen.getByText("사유 구분을 골라 주세요")).toBeInTheDocument();
    expect(screen.getByText("사유를 넣어 주세요")).toBeInTheDocument();
    expect(screen.getByText("제품을 골라 주세요")).toBeInTheDocument();
    expect(screen.getByText("승인자를 골라 주세요")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "거래처" })).toHaveFocus());
    expect(posts).toHaveLength(0);
  });

  it("줄은 제품·위치·수량 표이고, 시리얼 칸은 줄 아래에 펼치며 줄을 더하고 뺀다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open("/stock/unplanned-receipt");
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "받을 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "위치", "수량"]);
    const first = within(table).getByRole("rowgroup", { name: "1번 줄" });
    expect(within(first).queryByLabelText("시리얼 (한 줄에 하나)")).not.toBeInTheDocument();
    await pick(ui, first, "제품", /UPS 3kVA/);
    expect(within(first).getByLabelText("시리얼 (한 줄에 하나)")).toBeInTheDocument();

    await ui.click(screen.getByRole("button", { name: "줄 추가" }));
    expect(within(table).getByRole("rowgroup", { name: "2번 줄" })).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "1번 줄 빼기" }));
    expect(within(table).queryByRole("rowgroup", { name: "2번 줄" })).not.toBeInTheDocument();
    expect(within(table).getByRole("combobox", { name: "제품" })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "1번 줄 빼기" })).not.toBeInTheDocument();
  });

  it("관련 발주(상태·거래처 상관없음)와 시리얼을 넣어 보내고 처리 상세에서 출처·사유를 본다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const router = open("/stock/unplanned-receipt");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "발주 없이 입고" });

    await pick(ui, form, "거래처", /버티브/);
    await ui.type(screen.getByLabelText("거래명세서 번호"), "TS-9");
    await pick(ui, form, "관련 발주 (선택, 문서번호로 찾기)", /PO-001/);
    await ui.click(screen.getByRole("combobox", { name: "사유 구분" }));
    await ui.click(await screen.findByRole("option", { name: "다른 물건이 옴(오배송)" }));
    await ui.type(screen.getByRole("textbox", { name: "사유" }), "다른 모델 도착");
    const line = screen.getByRole("rowgroup", { name: "1번 줄" });
    await pick(ui, line, "제품", /UPS 3kVA/);
    await pick(ui, line, "위치", /^A-01/);
    const quantity = within(line).getByRole("textbox", { name: "수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.type(within(line).getByLabelText("시리얼 (한 줄에 하나)"), "SN-9");
    await pick(ui, form, "승인자", /박승인/);
    // 바코드처럼 큰 수가 들어가면 수량만큼 시리얼 줄을 만들다 브라우저가 멈춘다.
    await ui.clear(quantity);
    await ui.type(quantity, "880123456");
    await ui.click(screen.getByRole("button", { name: "입고" }));
    await waitFor(() =>
      expect(quantity).toHaveAccessibleDescription(
        "시리얼 제품은 한 번에 10,000대까지 넣을 수 있습니다",
      ),
    );
    expect(posts).toHaveLength(0);
    await ui.clear(quantity);
    await ui.type(quantity, "2");
    await ui.click(screen.getByRole("button", { name: "입고" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/stock/transactions/${TX}`));
    // 처리 상세가 넘겨받은 알림을 그린다(주소의 상태는 옮긴 화면이 읽자마자 지운다).
    expect(await screen.findByText("발주 없이 입고를 처리했습니다")).toBeInTheDocument();
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[0]!.body).toEqual({
      businessDate: today(),
      counterpartyPartnerId: VERTIV.id,
      tradeDocumentId: PO.id,
      referenceNo: "TS-9",
      reasonCode: "MIS_SHIPMENT",
      reason: "다른 모델 도착",
      reviewerId: APPROVERS[1]!.id,
      lines: [{ productId: UPS.id, locationId: A01.id, quantity: 2, serials: ["SN-9", ""] }],
    });
    // 관련 발주는 상태·잔량 조건 없이 찾는다.
    const search = urls.find((u) => u.pathname === "/api/v1/project/trade-document")!;
    expect(search.searchParams.has("status")).toBe(false);
    expect(search.searchParams.has("hasRemaining")).toBe(false);
    expect(search.searchParams.getAll("tradeType")).toEqual(["PURCHASE", "PRE_ORDER"]);
    // 자사 창고 위치만 고른다.
    expect(
      urls
        .find((u) => u.pathname === "/api/v1/warehouse/location")!
        .searchParams.getAll("locationType"),
    ).toEqual(["INTERNAL"]);

    const info = await screen.findByLabelText("처리 정보");
    expect(within(info).getByText("버티브")).toBeInTheDocument();
    expect(within(info).getByText("TS-9")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "관련 발주 보기" })).toHaveAttribute(
      "href",
      `/trade-documents/${PO.id}`,
    );
    expect(within(info).getByText("다른 물건이 옴(오배송) — 다른 모델 도착")).toBeInTheDocument();
  });
});
