import { expect, test } from "@playwright/test";
import { call, detail } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑩-1 스모크: 발주 입고(API)로 케이블 3개·UPS 1대를 받고, S-49 처리 상세에서 그 입고를 취소한다.
// 재고 원장은 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다).
test("S-49 입고 처리 취소", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const serial = `E2E-RS-${tag}`;
  const poNo = `E2E-RPO-${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2R${tag}`,
    name: `E2E 취소 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2RU${tag}`,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
  });
  const cable = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2RC${tag}`,
    productName: `E2E 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 취소 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-RW${tag}`,
    warehouseName: `E2E 취소 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-R${tag}`,
    locationName: "E2E 취소 선반",
    locationType: "INTERNAL",
  });
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: poNo,
    documentDate: today,
    lines: [
      { productId: cable.id, quantity: 3, route: "WAREHOUSE" },
      { productId: ups.id, quantity: 1, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [cableLine, upsLine] = purchase.lines as [Line, Line];
  const receipt = await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: cableLine.id, locationId: shelf.id, quantity: 3, stockCondition: "AVAILABLE" },
      {
        tradeLineId: upsLine.id,
        locationId: shelf.id,
        quantity: 1,
        stockCondition: "AVAILABLE",
        serials: [{ serialNo: serial }],
      },
    ],
  });

  // S-49: 입고 묶음 전체를 취소하면 새 취소 처리로 간다.
  await page.goto(`/stock/transactions/${receipt.id}`);
  await page.getByRole("button", { name: "처리 취소" }).click();
  const dialog = page.getByRole("dialog", { name: "처리 취소" });
  await dialog.getByLabel(/취소 사유/).fill("E2E 잘못 입고");
  await dialog.getByRole("button", { name: "처리 취소" }).click();
  await expect(detail(page, "유형")).toHaveText("처리 취소");
  await expect(detail(page, "사유")).toContainText("E2E 잘못 입고");

  // 원래 처리의 줄은 취소됨으로 보이고, 버튼은 사라진다.
  await page.getByRole("link", { name: "취소한 원래 처리 보기" }).click();
  await expect(page.getByRole("link", { name: "1번 줄을 취소한 처리" })).toBeVisible();
  await expect(page.getByRole("button", { name: "처리 취소" })).toHaveCount(0);

  // 발주 잔량이 돌아오고, 장비는 입고 취소가 된다.
  await page.goto(`/trade-documents/${purchase.id}`);
  const lines = page.getByRole("table", { name: "품목", exact: true });
  await expect(lines.getByRole("row").nth(1)).toContainText("3");
  await page.goto(`/equipment?serialNo=${serial}`);
  await expect(page.getByRole("row", { name: new RegExp(serial) })).toContainText("입고 취소");
});
