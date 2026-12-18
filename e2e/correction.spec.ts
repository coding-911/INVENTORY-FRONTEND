import { expect, test } from "@playwright/test";
import { call, detail, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑩-2 스모크: UPS 2대(시리얼 A·B)를 발주 입고(API)하고, S-49에서 정정해 위치를 바꾸고 B를 C로 고친다.
// 같은 시리얼 A는 원래 장비를 이어 쓰고, 빠진 B만 입고 취소된다. 재고 원장은 지울 수 없어 데이터가 남는다.
test("S-49 발주 입고 정정", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const kept = `E2E-CRA-${tag}`;
  const dropped = `E2E-CRB-${tag}`;
  const added = `E2E-CRC-${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2K${tag}`,
    name: `E2E 정정 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2KU${tag}`,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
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
    projectName: `E2E 정정 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-KW${tag}`,
    warehouseName: `E2E 정정 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-K1${tag}`,
    locationName: "E2E 처음 선반",
    locationType: "INTERNAL",
  });
  await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-K2${tag}`,
    locationName: "E2E 바른 선반",
    locationType: "INTERNAL",
  });
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: `E2E-KPO-${tag}`,
    documentDate: today,
    lines: [{ productId: ups.id, quantity: 2, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [upsLine] = purchase.lines as [Line];
  const receipt = await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      {
        tradeLineId: upsLine.id,
        locationId: shelf.id,
        quantity: 2,
        stockCondition: "AVAILABLE",
        serials: [{ serialNo: kept }, { serialNo: dropped }],
      },
    ],
  });

  // S-49 → 정정: 원래 값(수량 2, 시리얼 A·B)으로 채워진 입고 화면에서 위치와 시리얼 B를 고친다.
  await page.goto(`/stock/transactions/${receipt.id}`);
  await page.getByRole("link", { name: "정정" }).click();
  const form = page.getByRole("form", { name: "발주 입고 정정" });
  const item = form.getByRole("rowgroup", { name: "1번 품목" });
  await expect(item.getByLabel("받은 수량")).toHaveValue("2");
  await expect(item.getByLabel("시리얼 (한 줄에 하나)")).toHaveValue(`${kept}\n${dropped}`);
  await form.getByLabel(/정정 사유/).fill("E2E 위치·시리얼 잘못 넣음");
  await pick(page, form, "모든 품목 위치", `E2E-K2${tag}`);
  await item.getByLabel("시리얼 (한 줄에 하나)").fill(`${kept}\n${added}`);
  await form.getByRole("button", { name: "정정" }).click();

  // 새 입고 처리는 원래 처리를 가리키고 사유를 보인다.
  await expect(detail(page, "유형")).toHaveText("입고");
  await expect(detail(page, "사유")).toContainText("E2E 위치·시리얼 잘못 넣음");
  await expect(page.getByRole("link", { name: "원래 처리 보기" })).toBeVisible();

  // A는 같은 장비로 바른 선반에, B는 입고 취소, C는 새 장비.
  await page.goto(`/equipment?serialNo=${tag}`);
  await expect(page.getByRole("row", { name: new RegExp(kept) })).toContainText(`E2E-K2${tag}`);
  await expect(page.getByRole("row", { name: new RegExp(dropped) })).toContainText("입고 취소");
  await expect(page.getByRole("row", { name: new RegExp(added) })).toContainText(`E2E-K2${tag}`);
  await expect(page.getByRole("row", { name: new RegExp(kept) })).toHaveCount(1);
});
