import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ㉒ 스모크: 단가를 넣은 발주 품목을 입고하면 창고 재고 평가액(S-86)에 그 단가로 잡히고, 입고를 취소하면 빠진다.
// 재고 허브의 "금액" 탭으로 연다. 코드·이름은 매번 새로 만든다.
test("S-86 창고 재고 평가액", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const code = `E2V${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code,
    name: `E2E 평가 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: code,
    productName: `E2E 평가 UPS ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 평가 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 평가 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 평가 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-VW${tag}`,
    warehouseName: `E2E 평가 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-V${tag}`,
    locationName: "E2E 평가 선반",
    locationType: "INTERNAL",
  });
  const po = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: `PO-V${tag}`,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 2, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${po.id}/confirm`, {
    version: po.version,
  });
  const [line] = po.lines as [Line];
  await call(page, "PATCH", `/api/v1/cost/trade-document/${po.id}/line-price`, {
    lines: [{ tradeLineId: line.id, unitPrice: "1500" }],
  });
  const receipt = await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: po.id,
    lines: [
      { tradeLineId: line.id, locationId: shelf.id, quantity: 2, stockCondition: "AVAILABLE" },
    ],
  });

  // 재고 허브 "금액" 탭 → 검색어로 이 제품만.
  await page.goto("/stock");
  await page.getByRole("tab", { name: "금액" }).click();
  await expect(page.getByRole("heading", { name: "재고 평가액" })).toBeVisible();
  await page.getByLabel("Item Code·제품명").fill(code);
  await page.getByRole("button", { name: "검색" }).click();
  const table = page.getByRole("table", { name: "재고 평가액" });
  const row = table.getByRole("row", { name: new RegExp(code) });
  await expect(row).toContainText("2");
  await expect(row).toContainText("1,500");
  await expect(row).toContainText("3,000");
  await expect(page.getByText(/평가액 합계 3,000원/)).toBeVisible();

  // 창고로 좁혀도 이 창고의 재고라 같다.
  await page.getByRole("combobox", { name: "창고" }).fill(`E2E-VW${tag}`);
  await page.getByRole("option", { name: `E2E 평가 창고 ${tag}` }).click();
  await expect(page).toHaveURL(/warehouseId=/);
  await expect(row).toContainText("3,000");

  // 입고를 취소하면 없던 것으로 보아 빠진다.
  await call(page, "POST", `/api/v1/inventory/stock-transaction/${receipt.id}/reversal`, {
    reason: "E2E 평가 정리",
  });
  await page.reload();
  await expect(table).toContainText("조건에 맞는 자사 재고가 없습니다.");
});
