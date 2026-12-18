import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, emptyWarrantyHandler } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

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
};
const E1 = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  product: PRODUCT,
  status: "IN_STOCK",
  currentLocation: LOCATION,
  ownerType: "OWN",
  lastEventDate: "2026-12-01",
};
const E2 = { ...E1, id: "0195f0b2-0000-7000-8000-00000000e002", serialNo: null };

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let urls: URL[] = [];
const ALLOCATION = {
  id: "0195f0b2-0000-7000-8000-00000000a001",
  target: {
    type: "PROJECT",
    project: {
      id: "0195f0b2-0000-7000-8000-0000000000d1",
      projectCode: "P-1",
      projectName: "서울",
    },
  },
  equipment: { id: E1.id },
};

const server = setupServer(
  ...layoutHandlers,
  emptyWarrantyHandler,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/equipment", ({ request }) => {
    urls.push(new URL(request.url));
    return page([E1, E2]);
  }),
  http.get("*/api/v1/equipment/:id", () =>
    ok({
      ...E1,
      events: [
        {
          id: "0195f0b2-0000-7000-8000-0000000002a1",
          eventType: "OPENING",
          businessDate: "2026-11-30",
          toStatus: "IN_STOCK",
          toLocation: LOCATION,
          createdBy: { id: ME.id, name: "박창고" },
          createdAt: "2026-11-30T01:00:00Z",
        },
        {
          id: "0195f0b2-0000-7000-8000-0000000002a2",
          eventType: "TRANSFER",
          businessDate: "2026-12-01",
          fromStatus: "IN_STOCK",
          toStatus: "IN_STOCK",
          fromLocation: { ...LOCATION, locationCode: "B-01" },
          toLocation: LOCATION,
          createdBy: { id: ME.id, name: "박창고" },
          createdAt: "2026-12-01T01:00:00Z",
        },
        {
          id: "0195f0b2-0000-7000-8000-0000000002a3",
          eventType: "DIRECT_DELIVERY",
          businessDate: "2026-12-02",
          toStatus: "DELIVERED",
          source: { type: "DELIVERY", id: "0195f0b2-0000-7000-8000-0000000005d1" },
          createdBy: { id: ME.id, name: "박창고" },
          createdAt: "2026-12-02T01:00:00Z",
        },
      ],
    }),
  ),
  http.get("*/api/v1/allocation", ({ request }) => {
    urls.push(new URL(request.url));
    return page([ALLOCATION]);
  }),
  // 장비 목록 필터의 고르기 칸(제품·위치·납품처·프로젝트).
  http.get("*/api/v1/product", () => page([])),
  http.get("*/api/v1/warehouse/location", () => page([])),
  http.get("*/api/v1/partner", () => page([])),
  http.get("*/api/v1/project", () => page([])),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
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

describe("S-45 장비 목록", () => {
  it("권한이 없어도 보고, 미확인 시리얼은 미확인 칩과 장비 보기 링크로 보인다", async () => {
    open("/equipment");
    const table = await screen.findByRole("table", { name: "장비 목록" });
    expect(await within(table).findByRole("link", { name: "SN-001" })).toBeInTheDocument();
    const unknown = within(table).getAllByRole("row")[2]!;
    expect(within(unknown).getByText("미확인")).toBeInTheDocument();
    expect(within(unknown).getByRole("link", { name: "장비 보기" })).toHaveAttribute(
      "href",
      `/equipment/${E2.id}`,
    );
    expect(within(table).getAllByText("정상 재고")).toHaveLength(2);
  });

  it("시리얼은 3자부터 찾는다. 2자면 알려 주고 보내지 않는다", async () => {
    const router = open("/equipment");
    await screen.findByRole("table", { name: "장비 목록" });
    await waitFor(() => expect(urls).toHaveLength(1));
    const ui = userEvent.setup();
    const serial = screen.getByLabelText("시리얼");
    await ui.type(serial, "SN{Enter}");
    expect(await screen.findByText("3자 이상 넣어 주세요")).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect(urls).toHaveLength(1);

    await ui.type(serial, "-0{Enter}");
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("serialNo")).toBe("SN-0"));
    expect(screen.queryByText("3자 이상 넣어 주세요")).not.toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get("serialNo")).toBe("SN-0");

    // 조건 지우기는 시리얼 칸도 비운다.
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(serial).toHaveValue("");
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("serialNo")).toBeNull());
  });

  it("2자를 친 채 다른 칸을 바꾸면 그 조건만 걸고, 시리얼 칸에는 글자를 두고 알린다", async () => {
    open("/equipment");
    await screen.findByRole("table", { name: "장비 목록" });
    const ui = userEvent.setup();
    const serial = screen.getByLabelText("시리얼");
    await ui.type(serial, "SN");
    expect(screen.queryByText("3자 이상 넣어 주세요")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("combobox", { name: "시리얼 확인" }));
    await ui.click(await screen.findByRole("option", { name: "확인됨" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("serialStatus")).toBe("CONFIRMED"));
    expect(urls.at(-1)!.searchParams.get("serialNo")).toBeNull();
    expect(serial).toHaveValue("SN");
    expect(screen.getByText("3자 이상 넣어 주세요")).toBeInTheDocument();
  });
});

describe("S-46 장비 상세", () => {
  it("장비 정보와 이력을 보이고, 처리 이력은 이 장비 조건으로 연다", async () => {
    const router = open(`/equipment/${E1.id}`);
    expect(await screen.findByRole("heading", { name: "SN-001" })).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("장비 정보")).getByText("A-01 1층 선반"),
    ).toBeInTheDocument();
    const history = screen.getByRole("table", { name: "장비 이력" });
    expect(within(history).getByText("초기 재고")).toBeInTheDocument();
    expect(within(history).getByText("B-01 → A-01")).toBeInTheDocument();
    // 납품으로 생긴 이력은 그 납품 회차로 간다.
    expect(within(history).getByRole("link", { name: "현장 직납" })).toHaveAttribute(
      "href",
      "/deliveries/0195f0b2-0000-7000-8000-0000000005d1",
    );
    // 활성 배정이 있으면 배정된 프로젝트와 그 배정으로 가는 링크를 보인다.
    expect(await screen.findByRole("link", { name: "P-1 서울" })).toHaveAttribute(
      "href",
      `/allocations/${ALLOCATION.id}`,
    );
    const allocation = urls.find((u) => u.pathname.endsWith("/allocation"))!.searchParams;
    expect(allocation.get("equipmentId")).toBe(E1.id);
    expect(allocation.getAll("status")).toEqual(["ACTIVE"]);

    server.use(
      http.get("*/api/v1/inventory/stock-transaction/line", () => page([])),
      http.get("*/api/v1/inventory/stock-transaction", () => page([])),
    );
    await userEvent.setup().click(screen.getByRole("link", { name: "처리 이력 보기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stock/transactions"));
    expect(router.state.location.search).toBe(`?view=line&equipmentId=${E1.id}`);
    expect(await screen.findByRole("button", { name: "장비 조건 적용 중" })).toBeInTheDocument();
  });
});
