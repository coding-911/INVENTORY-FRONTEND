import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { BundlePicker } from "../product/BundlePicker";
import type { Bundle } from "../product/bundles";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";

// 고른 값의 이름은 검색어가 아니다: 고른 칸을 다시 열면 다른 항목도 보인다(위치·제품·프로젝트·구성 묶음·거래처 고르기).

const page = (items: unknown[]) =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { items, page: 1, size: 20, totalCount: items.length },
  });
const LOCATIONS = ["LA", "LB"].map((locationCode) => ({
  id: locationCode,
  locationCode,
  locationName: "선반",
  locationType: "INTERNAL",
  warehouse: { id: "w1", warehouseName: "본사 창고" },
  isActive: true,
}));
const PRODUCTS = [
  { id: "p1", itemCode: "P-1", productName: "UPS", isActive: true },
  { id: "p2", itemCode: "P-2", productName: "케이블", isActive: false },
];
const PROJECTS = ["PJ-1", "PJ-2"].map((projectCode) => ({
  id: projectCode,
  projectCode,
  projectName: "현장",
}));
const BUNDLES = ["BD-1", "BD-2"].map((bundleCode) => ({
  id: bundleCode,
  bundleCode,
  bundleName: "세트",
  components: [{ product: { id: "p1", itemCode: "P-1", productName: "UPS" }, quantityPerSet: 1 }],
}));
const PARTNERS = ["버티브", "한빛전자"].map((partnerName) => ({ id: partnerName, partnerName }));
const search = (request: Request) => new URL(request.url).searchParams.get("keyword") ?? "";

const server = setupServer(
  // 서버처럼 코드·이름으로만 찾는다. 화면에 보이는 "코드 이름 (창고)" 전체로는 맞는 것이 없다.
  http.get("*/api/v1/warehouse/location", ({ request }) =>
    page(
      LOCATIONS.filter((l) =>
        [l.locationCode, l.locationName].some((v) => v.includes(search(request))),
      ),
    ),
  ),
  http.get("*/api/v1/product", ({ request }) =>
    page(
      PRODUCTS.filter((p) => [p.itemCode, p.productName].some((v) => v.includes(search(request)))),
    ),
  ),
  http.get("*/api/v1/project", ({ request }) =>
    page(PROJECTS.filter((p) => p.projectCode.includes(search(request)))),
  ),
  http.get("*/api/v1/product/bundle", ({ request }) =>
    page(BUNDLES.filter((b) => b.bundleCode.includes(search(request)))),
  ),
  http.get("*/api/v1/partner", ({ request }) =>
    page(PARTNERS.filter((p) => p.partnerName.includes(search(request)))),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function Harness() {
  const [client] = useState(createQueryClient);
  const [location, setLocation] = useState<Location | null>(null);
  const [product, setProduct] = useState<ProductChoice | null>(null);
  const [project, setProject] = useState<ProjectChoice | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [partner, setPartner] = useState<PartnerChoice | null>(null);
  return (
    <QueryClientProvider client={client}>
      <LocationPicker label="위치" value={location} onChange={setLocation} />
      <ProductPicker value={product} onChange={setProduct} includeInactive />
      <ProjectPicker value={project} onChange={setProject} />
      <BundlePicker value={bundle} onChange={setBundle} />
      <PartnerPicker label="거래처" value={partner} onChange={setPartner} />
    </QueryClientProvider>
  );
}

describe("목록을 읽지 못한 칸", () => {
  it("맞는 것이 없다고 하지 않고 못 불러왔다고 알리며, 다시 열면 다시 읽는다", async () => {
    let failing = true;
    server.use(
      http.get("*/api/v1/product", () =>
        failing
          ? HttpResponse.json({ status: 500, code: "INTERNAL_ERROR" }, { status: 500 })
          : page(PRODUCTS),
      ),
    );
    const client = createQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    render(
      <QueryClientProvider client={client}>
        <ProductPicker value={null} onChange={() => undefined} />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "제품" });
    await ui.click(box);
    expect(await screen.findByText(/목록을 불러오지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByText("맞는 제품이 없습니다")).not.toBeInTheDocument();

    failing = false;
    await ui.keyboard("{Escape}");
    await ui.click(box);
    expect(await screen.findByRole("option", { name: "P-1 UPS" })).toBeInTheDocument();
  });
});

describe("고를 것이 없을 때 안내(MS5)", () => {
  function renderProduct(permissions: string[]) {
    server.use(
      http.get("*/api/v1/user/me", () =>
        HttpResponse.json({ status: 200, code: "OK", message: "", data: { permissions } }),
      ),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <ProductPicker value={null} onChange={() => undefined} />
      </QueryClientProvider>,
    );
    return { ui: userEvent.setup(), box: screen.getByRole("combobox", { name: "제품" }) };
  }

  it("검색어 없이 0건이면 등록 권한이 있을 때 등록 화면을 새 탭 링크로 준다", async () => {
    server.use(http.get("*/api/v1/product", () => page([])));
    const { ui, box } = renderProduct(["PRODUCT_MANAGE"]);
    await ui.click(box);
    const link = await screen.findByRole("link", { name: "제품 등록(새 탭)" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText(/등록된 제품이 없습니다/)).toBeInTheDocument();
  });

  it("등록 권한이 없으면 관리자에게 요청하라고 한다", async () => {
    server.use(http.get("*/api/v1/product", () => page([])));
    const { ui, box } = renderProduct([]);
    await ui.click(box);
    expect(await screen.findByText(/관리자에게 요청하세요/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("검색어로 사용 중인 것은 없고 사용 중지된 것이 맞으면 그 수를 알린다", async () => {
    server.use(
      http.get("*/api/v1/product", ({ request }) =>
        new URL(request.url).searchParams.get("isActive") === "false"
          ? page([PRODUCTS[1]])
          : page([]),
      ),
    );
    const { ui, box } = renderProduct([]);
    await ui.type(box, "케이블");
    expect(
      await screen.findByText("맞는 제품이 없습니다. 사용 중지된 제품 1건이 있습니다"),
    ).toBeInTheDocument();
  });
});

describe("고른 칸 다시 열기", () => {
  it.each([
    ["위치", "LB", "LB 선반 (본사 창고)", "LA 선반 (본사 창고)"],
    ["제품", "P-2", "P-2 케이블 (사용 중지)", "P-1 UPS"],
    ["프로젝트", "PJ-2", "PJ-2 현장", "PJ-1 현장"],
    // 목록에는 구성품도 함께 보인다.
    ["구성 묶음", "BD-2", "BD-2 세트", "BD-1 세트 · UPS ×1", "BD-2 세트 · UPS ×1"],
    ["거래처", "한빛", "한빛전자", "버티브"],
  ])("%s 칸을 다시 열면 고른 것과 다른 것이 모두 보인다", async (label, typed, ...names) => {
    const [own, other, ownOption = own] = names as [string, string, string?];
    render(<Harness />);
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: label });
    await ui.type(box, typed);
    await ui.click(await screen.findByRole("option", { name: ownOption }));
    expect(box).toHaveValue(own);
    await ui.tab();
    // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
    await new Promise((r) => setTimeout(r, 400));
    await ui.click(box);
    expect(await screen.findByRole("option", { name: other })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: ownOption })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
