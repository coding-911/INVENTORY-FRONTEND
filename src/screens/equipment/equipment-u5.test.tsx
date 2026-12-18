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
import { daysBefore, today } from "../common/work";
import { transactionTypeLabel } from "../inventory/inventory";

// U5-13~17: 장비 상세의 보조 줄·링크·교체 안내·이력의 처리 링크, 시리얼 잠금·현장 수리 날짜·검수 판정, 장비·보증 목록의
// 조건, 고객에게 없는 장비의 보증 표시.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김재고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};

function plusDays(days: number): string {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PRODUCT = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const LOCATION = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "0195f0b2-0000-7000-8000-0000000000c9", warehouseName: "본사 창고" },
};
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000d2", partnerName: "가나병원" };
const LENDER = { id: "0195f0b2-0000-7000-8000-0000000000d3", partnerName: "빌린상사" };
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  projectCode: "P-1",
  projectName: "서울",
};
const SALES_DOC = "0195f0b2-0000-7000-8000-0000000000f1";
const ISSUE_TX = "0195f0b2-0000-7000-8000-0000000000f2";
const RETURN_TX = "0195f0b2-0000-7000-8000-0000000000f3";

const A = "0195f0b2-0000-7000-8000-00000000e001";
const B = "0195f0b2-0000-7000-8000-00000000e002";

const DELIVERED = {
  id: A,
  serialNo: "SN-A",
  serialStatus: "CONFIRMED",
  product: PRODUCT,
  status: "DELIVERED",
  ownerType: "OWN",
  deliveredPartner: CUSTOMER,
  project: PROJECT,
  lastEventDate: daysBefore(today(), 1),
  warranty: { status: "CONFIRMED", startDate: "2026-03-04", endDate: plusDays(400) },
  version: 0,
  events: [
    {
      id: "0195f0b2-0000-7000-8000-0000000002a1",
      eventType: "PRE_CUTOVER_DELIVERY",
      businessDate: "2026-01-02",
      toStatus: "DELIVERED",
      source: { type: "TRADE_DOCUMENT", id: SALES_DOC },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000002a2",
      eventType: "CUSTOMER_RETURN",
      businessDate: "2026-02-01",
      fromStatus: "DELIVERED",
      toStatus: "INSPECTION",
      toLocation: LOCATION,
      transaction: {
        id: RETURN_TX,
        transactionNo: "ST-0002",
        transactionType: "CUSTOMER_RETURN",
        reversed: true,
      },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000002a3",
      eventType: "REVERSAL",
      businessDate: "2026-02-02",
      fromStatus: "INSPECTION",
      toStatus: "DELIVERED",
      transaction: { id: ISSUE_TX, transactionNo: "ST-0003", transactionType: "REVERSAL" },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000002a4",
      eventType: "ISSUE",
      businessDate: "2026-03-04",
      toStatus: "DELIVERED",
      transaction: { id: ISSUE_TX, transactionNo: "ST-0004", transactionType: "ISSUE" },
    },
    {
      id: "0195f0b2-0000-7000-8000-0000000002a5",
      eventType: "FIELD_REPAIR",
      businessDate: "2026-04-01",
      note: "팬 교체",
      transaction: null,
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let equipment: Record<string, Record<string, unknown>> = {};
let warranty: Record<string, unknown> = { status: "UNKNOWN", changes: [] };
let urls: URL[] = [];
let repairs = 0;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/equipment/warranty", ({ request }) => {
    urls.push(new URL(request.url));
    return page([
      {
        equipment: { ...DELIVERED, status: "IN_STOCK" },
        status: "CONFIRMED",
        startDate: "2026-01-01",
        endDate: plusDays(10),
      },
      // 고객에게 없어도 미확인은 미확인이다(보증 필터와 맞게).
      {
        equipment: { ...DELIVERED, id: "eq-unknown", serialNo: "SN-U", status: "IN_STOCK" },
        status: "UNKNOWN",
      },
    ]);
  }),
  http.get("*/api/v1/equipment/:id/warranty", ({ params }) =>
    ok({ equipment: { id: params.id }, ...warranty }),
  ),
  http.get("*/api/v1/equipment/:id", ({ params }) => {
    const found = equipment[params.id as string];
    return found
      ? ok(found)
      : HttpResponse.json({ status: 404, code: "NOT_FOUND", message: "없음" }, { status: 404 });
  }),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([DELIVERED]);
  }),
  http.post("*/api/v1/equipment/:id/field-repair", () => {
    repairs++;
    return ok({ id: "0195f0b2-0000-7000-8000-0000000002a9" }, 201);
  }),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/product/:id", () => ok(PRODUCT)),
  http.get("*/api/v1/product", () => page([])),
  http.get("*/api/v1/warehouse/location/:id", () => ok(LOCATION)),
  http.get("*/api/v1/warehouse/location", () => page([])),
  http.get("*/api/v1/partner/:id", () => ok(CUSTOMER)),
  http.get("*/api/v1/partner", () => page([])),
  http.get("*/api/v1/project/:id", () => ok(PROJECT)),
  http.get("*/api/v1/project", () => page([])),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  equipment = {};
  warranty = { status: "UNKNOWN", changes: [] };
  urls = [];
  repairs = 0;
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

const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

describe("S-46 장비 상세 (U5-13·14)", () => {
  it("보조 줄에 제품·납품일·보증을 보이고, 납품처·프로젝트·제품을 상세로 잇는다", async () => {
    equipment = { [A]: DELIVERED };
    open(`/equipment/${A}`);
    const product = await screen.findByRole("link", { name: "01230850 UPS 3kVA" });
    expect(product).toHaveAttribute("href", `/products/${PRODUCT.id}`);
    expect(
      screen.getByText(`· 납품 2026-03-04 · 보증 중 ~${plusDays(400)}(400일 남음)`, {
        exact: false,
      }),
    ).toBeInTheDocument();

    const info = screen.getByLabelText("장비 정보");
    expect(within(info).getByRole("link", { name: "가나병원" })).toHaveAttribute(
      "href",
      `/partners/${CUSTOMER.id}`,
    );
    expect(within(info).getByRole("link", { name: "P-1 서울" })).toHaveAttribute(
      "href",
      `/projects/${PROJECT.id}`,
    );
    expect(within(info).getByText("납품일").nextSibling).toHaveTextContent("2026-03-04");
    // 상태 칩에 뜻이 있다.
    expect(
      screen.getAllByText("납품 완료")[0]!.closest(".MuiChip-root"),
    ).toHaveAccessibleDescription("고객에게 납품한 장비입니다.");
  });

  it("타사 소유 장비는 소유 업체를 잇는다", async () => {
    equipment = {
      [A]: {
        ...DELIVERED,
        status: "TEMP_INSTALLED",
        ownerType: "THIRD_PARTY",
        ownerPartner: LENDER,
      },
    };
    open(`/equipment/${A}`);
    const info = await screen.findByLabelText("장비 정보");
    expect(within(info).getByRole("link", { name: "빌린상사" })).toHaveAttribute(
      "href",
      `/partners/${LENDER.id}`,
    );
    expect(within(info).getByText(/타사\(/)).toBeInTheDocument();
  });

  it("이력은 처리 번호로 그 처리에 가고, 취소된 줄에는 취소됨을 붙이며, 기준일 전 납품은 매출 문서로 간다", async () => {
    equipment = { [A]: DELIVERED };
    open(`/equipment/${A}`);
    const history = await screen.findByRole("table", { name: "장비 이력" });
    const rows = within(history).getAllByRole("row");

    expect(within(rows[1]!).getByRole("link", { name: "기준일 전 납품 등록" })).toHaveAttribute(
      "href",
      `/trade-documents/${SALES_DOC}`,
    );
    const returned = within(rows[2]!).getByRole("link", {
      name: `${transactionTypeLabel("CUSTOMER_RETURN")} ST-0002`,
    });
    expect(returned).toHaveAttribute("href", `/stock/transactions/${RETURN_TX}`);
    expect(within(rows[2]!).getByText("취소됨")).toBeInTheDocument();
    expect(
      within(rows[3]!).getByRole("link", { name: `${transactionTypeLabel("REVERSAL")} ST-0003` }),
    ).toBeInTheDocument();
    expect(within(rows[3]!).queryByText("취소됨")).not.toBeInTheDocument();
    expect(
      within(rows[4]!).getByRole("link", { name: `${transactionTypeLabel("ISSUE")} ST-0004` }),
    ).toHaveAttribute("href", `/stock/transactions/${ISSUE_TX}`);
    // 원장 없는 현장 수리는 이름만.
    expect(within(rows[5]!).getByText("현장 수리")).toBeInTheDocument();
    expect(within(rows[5]!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("교체된 옛 장비는 새 장비를 알리고, 보증은 새 장비가 이어받았다고 보인다", async () => {
    equipment = {
      [A]: {
        ...DELIVERED,
        status: "INSPECTION",
        deliveredPartner: undefined,
        currentLocation: LOCATION,
        replacedByEquipmentId: B,
        replacedBySerialNo: "SN-B",
      },
      [B]: { ...DELIVERED, id: B, serialNo: "SN-B", replacesEquipmentId: A },
    };
    warranty = { status: "CONFIRMED", startDate: "2026-01-01", endDate: plusDays(10), version: 0 };
    open(`/equipment/${A}`);
    expect(
      await screen.findByText("이 장비를 교체했습니다. 지금 고객에게 있는 장비는 SN-B입니다."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SN-B 열기" })).toHaveAttribute(
      "href",
      `/equipment/${B}`,
    );
    const info = screen.getByLabelText("장비 정보");
    expect(within(info).getByText("이 장비를 대신한 장비")).toBeInTheDocument();
    expect(within(info).getByRole("link", { name: "SN-B" })).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "보증" });
    expect(await within(section).findByText("SN-B가 이어받음")).toBeInTheDocument();
    expect(within(section).queryByText("만료 임박")).not.toBeInTheDocument();
    expect(within(section).getByText(plusDays(10))).toBeInTheDocument();
  });

  it("교체로 회수한 장비를 다시 납품했으면 그때의 사실만 알리고 보증은 제 것으로 보인다(보증 목록과 같다)", async () => {
    const other = { id: "0195f0b2-0000-7000-8000-0000000000d4", partnerName: "다라의원" };
    equipment = {
      [A]: {
        ...DELIVERED,
        deliveredPartner: other,
        replacedByEquipmentId: B,
        replacedBySerialNo: "SN-B",
      },
      [B]: { ...DELIVERED, id: B, serialNo: "SN-B", replacesEquipmentId: A },
    };
    warranty = { status: "CONFIRMED", startDate: "2026-01-01", endDate: plusDays(400), version: 0 };
    let readNew = false;
    server.use(
      http.get(`*/api/v1/equipment/${B}`, () => {
        readNew = true;
        return ok(equipment[B]);
      }),
    );
    open(`/equipment/${A}`);
    expect(
      await screen.findByText("전에 교체로 회수한 장비입니다(그때 대신한 장비 SN-B)."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "SN-B 열기" })).toHaveAttribute(
      "href",
      `/equipment/${B}`,
    );
    // 새 장비를 읽은 뒤에도 '지금 고객에게 있는 장비는 SN-B'라고 말하지 않는다.
    await waitFor(() => expect(readNew).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/지금 고객에게 있는 장비는/)).not.toBeInTheDocument();
    expect(screen.queryByText(/이 장비를 교체했습니다/)).not.toBeInTheDocument();
    expect(
      screen.getByText(`· 보증 중 ~${plusDays(400)}(400일 남음)`, { exact: false }),
    ).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "보증" });
    expect(await within(section).findByText("보증 중")).toBeInTheDocument();
    expect(within(section).queryByText("SN-B가 이어받음")).not.toBeInTheDocument();
  });

  it("새 장비는 대신한 옛 장비를 잇는다", async () => {
    equipment = {
      [A]: { ...DELIVERED, status: "INSPECTION", replacedByEquipmentId: B },
      [B]: { ...DELIVERED, id: B, serialNo: "SN-B", replacesEquipmentId: A },
    };
    open(`/equipment/${B}`);
    expect(await screen.findByText("SN-A를 대신한 장비입니다.")).toBeInTheDocument();
    const info = screen.getByLabelText("장비 정보");
    expect(within(info).getByText("이 장비가 대신한 장비")).toBeInTheDocument();
    expect(within(info).getByRole("link", { name: "SN-A" })).toHaveAttribute(
      "href",
      `/equipment/${A}`,
    );
  });

  it("고객에게 없는 장비는 보증 날짜를 보이되 만료 임박을 알리지 않는다 (U5-17)", async () => {
    equipment = { [A]: { ...DELIVERED, status: "IN_STOCK", currentLocation: LOCATION } };
    warranty = { status: "CONFIRMED", startDate: "2026-01-01", endDate: plusDays(10), version: 0 };
    open(`/equipment/${A}`);
    const section = await screen.findByRole("region", { name: "보증" });
    expect(await within(section).findByText("고객에게 없음")).toBeInTheDocument();
    expect(within(section).queryByText("만료 임박")).not.toBeInTheDocument();
    expect(screen.getByText(/보증 ~\d{4}-\d{2}-\d{2} · 고객에게 없음/)).toBeInTheDocument();
  });
});

describe("S-46 장비 처리 (U5-16)", () => {
  async function openEdit() {
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "처리" }));
    await ui.click(await screen.findByRole("menuitem", { name: "시리얼·메모 수정" }));
    return screen.findByRole("dialog", { name: "시리얼·메모 수정" });
  }

  it("납품한 적 있는 장비의 확인된 시리얼은 기록 정정 권한이 없으면 잠근다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { [A]: DELIVERED };
    open(`/equipment/${A}`);
    const dialog = await openEdit();
    expect(within(dialog).getByRole("textbox", { name: "시리얼" })).toBeDisabled();
    expect(
      within(dialog).getByText("납품한 장비의 시리얼은 기록 정정 권한자가 고칩니다"),
    ).toBeInTheDocument();
    // 메모는 고친다.
    expect(within(dialog).getByRole("textbox", { name: "메모" })).toBeEnabled();
  });

  it("기록 정정 권한이 있거나 납품한 적이 없으면 시리얼을 고친다", async () => {
    me = withPermissions("STOCK_OPERATE", "RECORD_CORRECT");
    equipment = { [A]: DELIVERED };
    open(`/equipment/${A}`);
    expect(within(await openEdit()).getByRole("textbox", { name: "시리얼" })).toBeEnabled();
  });

  it("현장 수리 날짜는 마지막 처리일보다 앞설 수 없다", async () => {
    me = withPermissions("STOCK_OPERATE");
    const last = daysBefore(today(), 1);
    equipment = { [A]: { ...DELIVERED, lastEventDate: last } };
    open(`/equipment/${A}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    const date = within(dialog).getByLabelText("고친 날 *");
    expect(date).toHaveAttribute("min", last);
    await ui.clear(date);
    await ui.type(date, daysBefore(today(), 3));
    await ui.type(within(dialog).getByRole("textbox", { name: "고친 내용" }), "팬 교체");
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    expect(
      await within(dialog).findByText(`마지막 처리일(${last})보다 앞설 수 없습니다`),
    ).toBeInTheDocument();
    expect(repairs).toBe(0);
  });

  it("검수 대기 장비는 이 제품·위치로 검수 판정을 연다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = {
      [A]: { ...DELIVERED, status: "INSPECTION", currentLocation: LOCATION, events: [] },
    };
    open(`/equipment/${A}`);
    // 메뉴의 바로가기에도 "검수 판정"이 있어 머리의 채운 버튼을 찾는다.
    await screen.findByRole("heading", { name: "SN-A" });
    const inspect = (await screen.findAllByRole("link", { name: "검수 판정" })).find((link) =>
      link.classList.contains("MuiButton-contained"),
    )!;
    expect(inspect).toHaveAttribute(
      "href",
      `/stock/inspection?productId=${PRODUCT.id}&locationId=${LOCATION.id}`,
    );
  });
});

describe("S-45·S-47 목록 조건 (U5-15)", () => {
  it("장비 목록은 제품·위치·납품처·프로젝트 조건을 읽어 보내고 고르기 칸에 이름으로 보인다", async () => {
    open(
      `/equipment?productId=${PRODUCT.id}&locationId=${LOCATION.id}&deliveredPartnerId=${CUSTOMER.id}&projectId=${PROJECT.id}`,
    );
    await screen.findByRole("table", { name: "장비 목록" });
    await waitFor(() => expect(urls).toHaveLength(1));
    const sent = urls[0]!.searchParams;
    expect(sent.get("productId")).toBe(PRODUCT.id);
    expect(sent.get("locationId")).toBe(LOCATION.id);
    expect(sent.get("deliveredPartnerId")).toBe(CUSTOMER.id);
    expect(sent.get("projectId")).toBe(PROJECT.id);
    expect(await screen.findByDisplayValue("01230850 UPS 3kVA")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("A-01 1층 선반 (본사 창고)")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "납품처" })).toHaveValue("가나병원");
    expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue("P-1 서울");
  });

  it("보증 목록은 납품처로 찾고, 고객에게 없는 장비는 만료 임박 대신 회색이며 미확인은 그대로 보인다", async () => {
    me = withPermissions();
    open(`/warranty?deliveredPartnerId=${CUSTOMER.id}`);
    const table = await screen.findByRole("table", { name: "보증 목록" });
    await waitFor(() =>
      expect(urls.at(-1)!.searchParams.get("deliveredPartnerId")).toBe(CUSTOMER.id),
    );
    expect(await screen.findByDisplayValue("가나병원")).toBeInTheDocument();
    expect(await within(table).findByText("고객에게 없음")).toBeInTheDocument();
    expect(within(table).queryByText("만료 임박")).not.toBeInTheDocument();
    expect(within(table).getByText("미확인")).toBeInTheDocument();
  });
});
