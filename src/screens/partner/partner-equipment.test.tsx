import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { EQUIPMENT, ok, page, PROJECT, UPS } from "../../test-fixtures";
import { layoutHandlers } from "../../test-handlers";

// U5-15 거래처 상세의 "납품한 장비"와 S-62 고객사 링크.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const CUSTOMER = {
  id: "partner-9",
  partnerName: "가나병원",
  businessRegNo: "1234567890",
  roles: ["CUSTOMER"],
  isActive: true,
  contacts: [],
  version: 0,
};

let partner: Record<string, unknown> = CUSTOMER;
let equipment: { items: unknown[]; totalCount: number } = { items: [], totalCount: 0 };
let urls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/partner/:id", () => ok(partner)),
  http.get("*/api/v1/project", () => page([])),
  http.get("*/api/v1/project/trade-document", () => page([])),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({ ...equipment, page: 1, size: 10 });
  }),
  http.get("*/api/v1/delivery/:id", () =>
    ok({
      id: "delivery-1",
      deliveryNo: "DL-1",
      route: "WAREHOUSE",
      status: "POSTED",
      project: PROJECT,
      customer: { id: CUSTOMER.id, partnerName: CUSTOMER.partnerName },
      deliveryDate: "2026-12-01",
      returns: [],
      lines: [],
      version: 0,
    }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  partner = CUSTOMER;
  equipment = { items: [], totalCount: 0 };
  urls = [];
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

describe("S-27 거래처 상세의 납품한 장비", () => {
  it("이 납품처의 장비를 최근 처리한 것부터 10대 보이고, 더 있으면 장비 목록으로 넘긴다", async () => {
    equipment = {
      items: [
        {
          ...EQUIPMENT,
          lastEventDate: "2026-12-01",
          warranty: { status: "CONFIRMED", endDate: "2099-01-01" },
        },
        {
          ...EQUIPMENT,
          id: "equipment-2",
          serialNo: null,
          status: "INSPECTION",
          warranty: { status: "CONFIRMED", endDate: "2099-01-01" },
        },
      ],
      totalCount: 12,
    };
    open(`/partners/${CUSTOMER.id}`);
    const table = await screen.findByRole("table", { name: "납품한 장비" });
    const query = urls[0]!.searchParams;
    expect(query.get("deliveredPartnerId")).toBe(CUSTOMER.id);
    expect(query.get("size")).toBe("10");
    expect(query.get("sort")).toBe("lastEventDate,desc");

    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]!).getByRole("link", { name: "SN-1" })).toHaveAttribute(
      "href",
      "/equipment/equipment-1",
    );
    expect(within(rows[1]!).getByText(`${UPS.itemCode} ${UPS.productName}`)).toBeInTheDocument();
    expect(within(rows[1]!).getByText("보증 중")).toBeInTheDocument();
    expect(within(rows[2]!).getByRole("link", { name: "시리얼 미확인 장비" })).toBeInTheDocument();
    // 고객에게 없는 장비는 보증 중 대신 회색으로(미확인·만료는 그대로).
    expect(within(rows[2]!).getByText("고객에게 없음")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "모두 보기 (12)" })).toHaveAttribute(
      "href",
      `/equipment?deliveredPartnerId=${CUSTOMER.id}`,
    );
  });

  it("교체로 보증을 넘긴 장비는 이어받음이고, 다시 납품해 고객에게 있으면 제 보증이다(보증 목록과 같다)", async () => {
    const warranty = { status: "CONFIRMED", endDate: "2099-01-01" };
    equipment = {
      items: [
        {
          ...EQUIPMENT,
          serialNo: "SN-OLD1",
          status: "INSPECTION",
          replacedByEquipmentId: "equipment-9",
          replacedBySerialNo: "SN-NEW",
          warranty,
        },
        {
          ...EQUIPMENT,
          id: "equipment-2",
          serialNo: "SN-OLD2",
          status: "DELIVERED",
          replacedByEquipmentId: "equipment-9",
          replacedBySerialNo: "SN-NEW",
          warranty,
        },
      ],
      totalCount: 2,
    };
    open(`/partners/${CUSTOMER.id}`);
    const table = await screen.findByRole("table", { name: "납품한 장비" });
    const rows = within(table).getAllByRole("row");
    const warrantyCell = (row: HTMLElement) => within(row).getAllByRole("cell")[4]!;
    expect(within(rows[1]!).getByRole("link", { name: "SN-OLD1" })).toBeInTheDocument();
    expect(within(warrantyCell(rows[1]!)).getByText("SN-NEW가 이어받음")).toBeInTheDocument();
    expect(within(rows[2]!).getByRole("link", { name: "SN-OLD2" })).toBeInTheDocument();
    expect(within(warrantyCell(rows[2]!)).getByText("보증 중")).toBeInTheDocument();
    expect(within(table).queryByText("고객에게 없음")).not.toBeInTheDocument();
  });

  it("납품한 장비 표와 수정 폼은 같은 폭을 쓴다", async () => {
    equipment = { items: [EQUIPMENT], totalCount: 1 };
    open(`/partners/${CUSTOMER.id}`);
    const table = await screen.findByRole("table", { name: "납품한 장비" });
    const caps = (el: HTMLElement) => {
      const found: string[] = [];
      for (let node: HTMLElement | null = el; node; node = node.parentElement) {
        const { maxWidth } = getComputedStyle(node);
        if (maxWidth.endsWith("px")) found.push(maxWidth);
      }
      return found;
    };
    expect(caps(screen.getByLabelText("거래처 정보"))).toEqual(["1200px"]);
    expect(caps(table)).toEqual(["1200px"]);
  });

  it("고객사는 납품한 장비가 없다고 알린다", async () => {
    open(`/partners/${CUSTOMER.id}`);
    expect(await screen.findByText("이 거래처에 납품한 장비가 없습니다.")).toBeInTheDocument();
  });

  it("고객사가 아닌 거래처는 장비가 없으면 칸을 두지 않는다", async () => {
    partner = { ...CUSTOMER, roles: ["SUPPLIER"] };
    open(`/partners/${CUSTOMER.id}`);
    await screen.findByLabelText("거래처 정보");
    await waitFor(() => expect(urls).toHaveLength(1));
    // 응답을 그린 뒤에도 칸이 없다.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("heading", { name: "납품한 장비" })).not.toBeInTheDocument();
  });
});

describe("S-62 납품 회차 상세", () => {
  it("고객사를 거래처 상세로 잇는다", async () => {
    open("/deliveries/delivery-1");
    const info = await screen.findByLabelText("납품 정보");
    expect(within(info).getByRole("link", { name: "가나병원" })).toHaveAttribute(
      "href",
      `/partners/${CUSTOMER.id}`,
    );
  });
});
