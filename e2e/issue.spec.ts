import { expect, test } from "@playwright/test";
import { call, detail, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑨ 스모크: 발주 입고(API)로 쓸 수 있는 재고를 넣고, S-34 매출서에서 S-60 창고 출고로 케이블 일부와
// UPS 1대를 내보낸다. 재고 원장·납품은 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다).
test("S-60 매출서에서 창고 출고", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const ups = `E2EU${tag}`;
  const location = `E2E-I${tag}`;
  const serial = `E2E-IS-${tag}`;
  const salesNo = `E2E-SO-${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2I${tag}`,
    name: `E2E 출고 품목군 ${tag}`,
  });
  const upsProduct = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: ups,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
  });
  const cableProduct = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2EC${tag}`,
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
    projectName: `E2E 출고 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-IW${tag}`,
    warehouseName: `E2E 출고 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: location,
    locationName: "E2E 출고 선반",
    locationType: "INTERNAL",
  });

  // 준비 재고: 발주서를 확정하고 케이블 5개·UPS 1대를 쓸 수 있는 상태로 받는다.
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: `E2E-PO-${tag}`,
    documentDate: today,
    lines: [
      { productId: cableProduct.id, quantity: 5, route: "WAREHOUSE" },
      { productId: upsProduct.id, quantity: 1, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [cableLine, upsLine] = purchase.lines as [Line, Line];
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      {
        tradeLineId: cableLine.id,
        locationId: shelf.id,
        quantity: 5,
        stockCondition: "AVAILABLE",
      },
      {
        tradeLineId: upsLine.id,
        locationId: shelf.id,
        quantity: 1,
        stockCondition: "AVAILABLE",
        serials: [{ serialNo: serial }],
      },
    ],
  });

  const sales = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "SALES",
    projectId: project.id,
    partnerId: customer.id,
    documentNo: salesNo,
    documentDate: today,
    lines: [
      { productId: cableProduct.id, quantity: 5, route: "WAREHOUSE" },
      { productId: upsProduct.id, quantity: 1, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${sales.id}/confirm`, {
    version: sales.version,
  });

  // S-34 → S-60: 케이블 2개와 UPS 1대를 내보낸다.
  await page.goto(`/trade-documents/${sales.id}`);
  await page.getByRole("link", { name: `매출서 ${salesNo} 출고` }).click();
  const issue = page.getByRole("form", { name: "창고 출고" });
  await issue.getByLabel("납품 장소").fill("E2E 현장");
  await pick(page, issue, "모든 품목 위치", location);
  await issue.getByRole("rowgroup", { name: "1번 품목" }).getByLabel("내보낼 수량").fill("2");
  await pick(page, issue.getByRole("rowgroup", { name: "2번 품목" }), "내보낼 장비", serial);
  await issue.getByRole("button", { name: "출고" }).click();
  await expect(page.getByText(/납품 DL-\d{8}-\d{6}을\(를\) 만들었습니다/)).toBeVisible();

  await page.getByRole("link", { name: "처리 보기" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(detail(page, "유형")).toHaveText("출고");

  // 케이블 잔량 3이 남아 다시 출고할 수 있고, UPS는 납품 상태가 된다.
  await page.goto(`/trade-documents/${sales.id}`);
  const lines = page.getByRole("table", { name: "품목", exact: true });
  await expect(lines.getByRole("row").nth(1)).toContainText("3");
  await expect(page.getByRole("link", { name: `매출서 ${salesNo} 출고` })).toBeVisible();
  await page.goto(`/equipment?serialNo=${serial}`);
  await expect(page.getByRole("row", { name: new RegExp(serial) })).toContainText("납품");
});
