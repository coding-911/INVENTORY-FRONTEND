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
import { foldByLocation, locationViewPath, narrowsQuantities } from "./stockRows";

// S-40 재고 목록의 제품별 보기와 펼친 행 (U5-9).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const WH = {
  id: "0195f0b2-0000-7000-8000-0000000000f1",
  warehouseCode: "HQ",
  warehouseName: "본사 창고",
};
const WH2 = {
  id: "0195f0b2-0000-7000-8000-0000000000f2",
  warehouseCode: "BUSAN",
  warehouseName: "부산 창고",
};
const A01 = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
};
const B01 = {
  ...A01,
  id: "0195f0b2-0000-7000-8000-0000000000c2",
  locationCode: "B-01",
  locationName: "2층 선반",
};
const REP = {
  id: "0195f0b2-0000-7000-8000-0000000000c3",
  locationCode: "R-01",
  locationName: "한빛 수리",
  locationType: "REPAIR",
};
const HANBIT = { id: "0195f0b2-0000-7000-8000-0000000000d9", partnerName: "한빛" };

const BY_PRODUCT = {
  product: UPS,
  quantity: 9,
  conditionQuantities: { AVAILABLE: 6, DEFECTIVE: 2, IN_REPAIR: 1 },
  allocatedQuantity: 4,
  allocatableQuantity: 2,
};
const BY_WAREHOUSE = [
  {
    warehouse: WH,
    address: "서울",
    isActive: true,
    quantity: 1250,
    conditionQuantities: { AVAILABLE: 1240, INSPECTION: 3, DEFECTIVE: 7, IN_REPAIR: 0 },
  },
  {
    warehouse: WH2,
    isActive: false,
    quantity: 0,
    conditionQuantities: { AVAILABLE: 0, INSPECTION: 0, DEFECTIVE: 0, IN_REPAIR: 0 },
  },
];
const line = (
  location: typeof A01,
  stockCondition: string,
  quantity: number,
  owner: { ownerType: string; ownerPartner?: typeof HANBIT } = { ownerType: "OWN" },
) => ({
  product: UPS,
  location,
  warehouse: location.locationType === "INTERNAL" ? WH : null,
  stockCondition,
  quantity,
  ...owner,
});
const LINES = [
  line(B01, "AVAILABLE", 1),
  line(A01, "AVAILABLE", 4),
  line(A01, "DEFECTIVE", 2),
  line(A01, "AVAILABLE", 1, { ownerType: "THIRD_PARTY", ownerPartner: HANBIT }),
  line(REP, "IN_REPAIR", 1),
];

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 50, totalCount });

let urls: URL[] = [];
let warehouseUrls: URL[] = [];
let serialManaged = true;
let expandTotal: number | undefined;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/product/category", () => page([])),
  http.get("*/api/v1/warehouse", () => page([WH, WH2])),
  http.get("*/api/v1/warehouse/:id", () => ok(WH)),
  http.get("*/api/v1/product/:id", () => ok({ ...UPS, serialManaged, isActive: true, version: 1 })),
  http.get("*/api/v1/inventory/stock/warehouse", ({ request }) => {
    warehouseUrls.push(new URL(request.url));
    return page(BY_WAREHOUSE);
  }),
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return url.searchParams.get("groupBy") === "NONE"
      ? page(LINES, expandTotal)
      : page([BY_PRODUCT]);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls = [];
  warehouseUrls = [];
  serialManaged = true;
  expandTotal = undefined;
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

const stockUrls = (groupBy: string) =>
  urls.filter((u) => u.searchParams.get("groupBy") === groupBy);

describe("S-40 재고 제품별 보기 (U5-9)", () => {
  it("보기는 제품별·창고별·위치별 셋이고, 옛 재고 줄 주소도 제품별로 연다", async () => {
    open("/stock?groupBy=NONE");
    await screen.findByRole("table", { name: "재고 목록" });
    const views = screen.getByRole("group", { name: "보기" });
    expect(
      within(views)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["제품별", "창고별", "위치별"]);
    expect(screen.getByRole("button", { name: "제품별" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(stockUrls("PRODUCT")).toHaveLength(1));
    expect(stockUrls("NONE")).toHaveLength(0);
  });

  it("펼치기 전에는 위치를 읽지 않고, 펼치면 같은 필터로 이 제품을 위치별로 접어 보인다", async () => {
    open("/stock?warehouseId=" + WH.id + "&keyword=UPS");
    const table = await screen.findByRole("table", { name: "재고 목록" });
    expect(await within(table).findByRole("cell", { name: "9" })).toBeInTheDocument();
    expect(stockUrls("NONE")).toHaveLength(0);

    const ui = userEvent.setup();
    const toggle = within(table).getByRole("button", { name: "01230850 위치별 수량" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await ui.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    const inner = await screen.findByRole("table", { name: "01230850 위치별 수량" });
    const sent = stockUrls("NONE").at(-1)!.searchParams;
    expect(sent.get("productId")).toBe(UPS.id);
    expect(sent.get("warehouseId")).toBe(WH.id);
    expect(sent.get("keyword")).toBe("UPS");
    expect(sent.get("size")).toBe("200");

    // 위치·소유마다 한 줄. 창고 있는 위치가 앞, 같은 위치면 자사가 먼저다.
    const rows = within(inner).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([
      "본사 창고 · 1층 선반 A-01",
      "본사 창고 · 1층 선반 A-01타사 한빛",
      "본사 창고 · 2층 선반 B-01",
      "한빛 수리 R-01",
    ]);
    // 상태별 수량: 정상 4, 검수 대기 0, 불량 2, 수리 중 0.
    expect(
      within(rows[0]!)
        .getAllByRole("cell")
        .slice(1, 5)
        .map((c) => c.textContent),
    ).toEqual(["4", "0", "2", "0"]);
    // 위치에는 배정이 없다.
    expect(within(inner).queryByRole("columnheader", { name: /배정/ })).not.toBeInTheDocument();
    // 시리얼 제품은 그 위치의 장비 목록으로 간다.
    expect(
      within(rows[0]!).getByRole("link", { name: "본사 창고 · 1층 선반 01230850 장비 보기" }),
    ).toHaveAttribute("href", `/equipment?productId=${UPS.id}&locationId=${A01.id}`);

    // 필터가 걸려 배정·배정 가능은 다른 기준이라고 알린다.
    expect(screen.getByText("배정·배정 가능은 필터와 상관없이 제품 전체 값입니다.")).toBeVisible();

    await ui.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("수량 제품은 장비 보기가 없고, 200줄을 넘으면 위치별 보기로 보낸다", async () => {
    serialManaged = false;
    expandTotal = 250;
    open("/stock?stockCondition=AVAILABLE");
    const table = await screen.findByRole("table", { name: "재고 목록" });
    const ui = userEvent.setup();
    // 줄의 빈 곳을 눌러도 펼친다.
    await ui.click(await within(table).findByRole("cell", { name: "9" }));
    const inner = await screen.findByRole("table", { name: "01230850 위치별 수량" });
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "위치별 보기에서 모두 보기" })).toBeInTheDocument(),
    );
    expect(within(inner).queryByRole("link", { name: /장비 보기/ })).not.toBeInTheDocument();
    const more = new URL(
      screen.getByRole("link", { name: "위치별 보기에서 모두 보기" }).getAttribute("href")!,
      "http://x",
    );
    expect(more.pathname).toBe("/stock");
    expect(more.searchParams.get("groupBy")).toBe("LOCATION");
    expect(more.searchParams.get("productId")).toBe(UPS.id);
    expect(more.searchParams.getAll("stockCondition")).toEqual(["AVAILABLE"]);
  });

  it("검색어·품목군 필터만 있으면 배정 안내를 보이지 않는다", async () => {
    open("/stock?keyword=UPS");
    await screen.findByRole("table", { name: "재고 목록" });
    expect(
      screen.queryByText("배정·배정 가능은 필터와 상관없이 제품 전체 값입니다."),
    ).not.toBeInTheDocument();
  });

  it("검수 대기 열에 뜻이 있다", async () => {
    open("/stock");
    const table = await screen.findByRole("table", { name: "재고 목록" });
    await userEvent.setup().hover(within(table).getByText("검수 대기"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/검수 판정 전인 재고/);
  });

  it("노트북 폭에서도 보이게 배정·배정 가능을 제품 바로 뒤에 두고 제품명은 200px까지 보인다", async () => {
    open("/stock");
    const table = await screen.findByRole("table", { name: "재고 목록" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual([
      "동작",
      "Item Code",
      "제품명",
      "배정",
      "배정 가능",
      "정상",
      "검수 대기",
      "불량",
      "수리 중",
      "합계",
    ]);
    const name = await within(table).findByRole("cell", { name: "UPS 3kVA" });
    expect(name).toHaveStyle({ maxWidth: "200px" });
    // 줄의 값도 머리와 같은 차례다: 배정 4, 배정 가능 2, 정상 6, 검수 대기 0, 불량 2, 수리 중 1, 합계 9.
    const cells = within(name.closest("tr")!).getAllByRole("cell");
    expect(cells.slice(3).map((c) => c.textContent)).toEqual(["4", "2", "6", "0", "2", "1", "9"]);
  });
});

describe("S-40 재고 창고별 보기", () => {
  it("창고 목록을 보이고, 창고를 누르면 그 창고의 재고를 보인다", async () => {
    const router = open("/stock?keyword=UPS");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "창고별" }));

    const warehouses = await screen.findByRole("table", { name: "창고 목록" });
    expect(await within(warehouses).findByText("부산 창고")).toBeInTheDocument();
    // 제품을 찾던 검색어를 창고 필터로 쓰지 않고, 재고는 창고를 고른 뒤에 읽는다.
    expect(warehouseUrls.at(-1)!.searchParams.get("keyword")).toBeNull();
    expect(screen.queryByRole("table", { name: "재고 목록" })).not.toBeInTheDocument();

    urls = [];
    await ui.click(within(warehouses).getByText("본사 창고"));
    expect(await screen.findByRole("heading", { name: "HQ 본사 창고" })).toBeInTheDocument();
    const stock = await screen.findByRole("table", { name: "재고 목록" });
    expect(await within(stock).findByRole("link", { name: "01230850" })).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?groupBy=WAREHOUSE&warehouseId=${WH.id}`);
    expect(stockUrls("PRODUCT").at(-1)!.searchParams.get("warehouseId")).toBe(WH.id);

    // 배정은 제품 전체 값이라 창고 안에서는 보이지 않는다. 창고는 이미 골랐으므로 창고 필터도 없다.
    expect(within(stock).queryByRole("columnheader", { name: /배정/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("창고")).not.toBeInTheDocument();
  });

  it("창고마다 상태별 수량과 합계를 보이고, 재고가 없는 창고도 0으로 보인다", async () => {
    open("/stock?groupBy=WAREHOUSE");
    const table = await screen.findByRole("table", { name: "창고 목록" });
    await within(table).findByText("부산 창고");
    const cells = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole("cell")
          .map((c) => c.textContent),
      );
    expect(cells).toEqual([
      ["HQ", "본사 창고", "사용", "서울", "1,240", "3", "7", "0", "1,250"],
      ["BUSAN", "부산 창고", "사용 중지", "—", "0", "0", "0", "0", "0"],
    ]);

    await userEvent.setup().click(within(table).getByRole("button", { name: "합계" }));
    await waitFor(() =>
      expect(warehouseUrls.at(-1)!.searchParams.get("sort")).toMatch(/^quantity,/),
    );
  });

  it("창고 안에서 조건을 지워도 그 창고에 남고, 창고별을 다시 누르면 창고 목록으로 간다", async () => {
    const router = open(`/stock?groupBy=WAREHOUSE&warehouseId=${WH.id}&includeZero=true`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "조건 지우기" }));
    expect(router.state.location.search).toBe(`?groupBy=WAREHOUSE&warehouseId=${WH.id}`);
    expect(screen.queryByRole("button", { name: "조건 지우기" })).not.toBeInTheDocument();

    expect(screen.getByRole("link", { name: "← 창고 목록" })).toHaveAttribute(
      "href",
      "/stock?groupBy=WAREHOUSE",
    );
    await ui.click(screen.getByRole("button", { name: "창고별" }));
    expect(await screen.findByRole("table", { name: "창고 목록" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?groupBy=WAREHOUSE");
  });

  it("창고 안에서 위치별로 바꾸면 그 창고의 위치를 보인다", async () => {
    open(`/stock?groupBy=WAREHOUSE&warehouseId=${WH.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "위치별" }));
    await waitFor(() => expect(stockUrls("LOCATION")).toHaveLength(1));
    expect(stockUrls("LOCATION")[0]!.searchParams.get("warehouseId")).toBe(WH.id);
  });
});

describe("S-40 재고 한 제품 조건", () => {
  const NOTICE = "한 제품(01230850 UPS 3kVA)만 보고 있습니다.";
  const lastStock = () => urls.filter((u) => u.pathname.endsWith("/inventory/stock")).at(-1)!;

  it("제품 상세에서 연 조건을 보이고, 조건 빼기로 푼다", async () => {
    const router = open(`/stock?productId=${UPS.id}`);
    const notice = await screen.findByText(NOTICE);
    expect(notice.closest(".MuiAlert-root")).toBeVisible();
    expect(lastStock().searchParams.get("productId")).toBe(UPS.id);

    await userEvent.setup().click(screen.getByRole("button", { name: "조건 빼기" }));
    expect(router.state.location.search).toBe("");
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    await waitFor(() => expect(lastStock().searchParams.has("productId")).toBe(false));
  });

  it("검색어를 바꿔 검색하면 숨은 제품 조건을 뺀다", async () => {
    const router = open(`/stock?productId=${UPS.id}&keyword=UPS`);
    await screen.findByText(NOTICE);
    const ui = userEvent.setup();
    const keyword = screen.getByRole("textbox", { name: "Item Code·제품명" });
    await ui.clear(keyword);
    await ui.type(keyword, "RU5S60944");
    await ui.click(screen.getByRole("button", { name: "검색" }));

    const search = new URLSearchParams(router.state.location.search);
    expect(search.get("keyword")).toBe("RU5S60944");
    expect(search.has("productId")).toBe(false);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    await waitFor(() => expect(lastStock().searchParams.get("keyword")).toBe("RU5S60944"));
    expect(lastStock().searchParams.has("productId")).toBe(false);
  });

  it("검색어를 바꾸고 정렬 머리를 눌러도 숨은 제품 조건을 뺀다", async () => {
    const router = open(`/stock?productId=${UPS.id}&keyword=UPS`);
    await screen.findByText(NOTICE);
    const ui = userEvent.setup();
    const keyword = screen.getByRole("textbox", { name: "Item Code·제품명" });
    await ui.clear(keyword);
    await ui.type(keyword, "RU5S60944");
    await ui.click(screen.getByRole("button", { name: /^Item Code/ }));

    const search = new URLSearchParams(router.state.location.search);
    expect(search.get("keyword")).toBe("RU5S60944");
    expect(search.get("sort")).toBe("itemCode,desc");
    expect(search.has("productId")).toBe(false);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it("검색어를 그대로 두고 정렬 머리를 누르면 제품 조건은 남는다", async () => {
    const router = open(`/stock?productId=${UPS.id}&keyword=UPS`);
    await screen.findByText(NOTICE);
    await userEvent.setup().click(screen.getByRole("button", { name: /^Item Code/ }));
    const search = new URLSearchParams(router.state.location.search);
    expect(search.get("sort")).toBe("itemCode,desc");
    expect(search.get("productId")).toBe(UPS.id);
    expect(screen.getByText(NOTICE)).toBeVisible();
  });

  it("검색어를 그대로 두고 다른 필터를 바꾸면 제품 조건은 남는다", async () => {
    const router = open(`/stock?productId=${UPS.id}&keyword=UPS`);
    await screen.findByText(NOTICE);
    await userEvent.setup().click(screen.getByRole("checkbox", { name: "0개도 보기" }));
    const search = new URLSearchParams(router.state.location.search);
    expect(search.get("includeZero")).toBe("true");
    expect(search.get("productId")).toBe(UPS.id);
    expect(screen.getByText(NOTICE)).toBeVisible();
  });

  it("위치별 보기로 바꿔도 제품 조건을 알린다", async () => {
    const router = open(`/stock?productId=${UPS.id}`);
    await screen.findByText(NOTICE);
    await userEvent.setup().click(screen.getByRole("button", { name: "위치별" }));
    expect(new URLSearchParams(router.state.location.search).get("groupBy")).toBe("LOCATION");
    expect(screen.getByText(NOTICE)).toBeVisible();
    await waitFor(() => expect(lastStock().searchParams.get("groupBy")).toBe("LOCATION"));
    expect(lastStock().searchParams.get("productId")).toBe(UPS.id);
  });
});

describe("stockRows", () => {
  it("같은 위치·소유의 상태를 한 줄에 모은다", () => {
    const rows = foldByLocation(LINES as never);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.quantities).toEqual({ AVAILABLE: 4, DEFECTIVE: 2 });
    expect(rows[1]!.ownerPartner?.partnerName).toBe("한빛");
  });

  it("위치별 보기 주소는 필터를 두고 정렬·쪽을 뺀다", () => {
    const path = locationViewPath(
      new URLSearchParams("keyword=UPS&sort=itemCode,desc&page=3"),
      "p1",
    );
    const search = new URLSearchParams(path.split("?")[1]);
    expect(search.get("keyword")).toBe("UPS");
    expect(search.get("groupBy")).toBe("LOCATION");
    expect(search.get("productId")).toBe("p1");
    expect(search.has("sort")).toBe(false);
    expect(search.has("page")).toBe(false);
  });

  it("수량을 줄이는 필터만 안내 대상이다", () => {
    expect(narrowsQuantities({ keyword: "UPS", categoryId: "c" })).toBe(false);
    expect(narrowsQuantities({ stockCondition: [] })).toBe(false);
    expect(narrowsQuantities({ stockCondition: ["AVAILABLE"] })).toBe(true);
    expect(narrowsQuantities({ internalOnly: true })).toBe(true);
    expect(narrowsQuantities({ locationId: "l" })).toBe(true);
  });
});
