import { expect, test } from "@playwright/test";
import { call, detail, headerStatus } from "./helpers";
import { login } from "./login";

// ⑫ 스모크: S-80 실사 준비(위치 × 전체) → S-81 시작·수량 입력·제출(승인자 = 나) → S-90 승인 → S-81 완료·실사
// 조정. 재고 원장은 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다).
test("S-80·S-81 실사 차이를 승인해 조정한다", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const itemCode = `E2EC${tag}`;
  const locationCode = `E2E-C${tag}`;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

  await login(page);
  const me = await call(page, "GET", "/api/v1/user/me");
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2C${tag}`,
    name: `E2E 실사 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E 실사 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 실사 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-CW${tag}`,
    warehouseName: `E2E 실사 창고 ${tag}`,
  });
  const location = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode,
    locationName: "E2E 실사 선반",
    locationType: "INTERNAL",
  });
  // 장부 3개(검수 대기)를 만든다.
  await call(page, "POST", "/api/v1/inventory/unplanned-receipt", {
    businessDate: today,
    counterpartyPartnerId: supplier.id,
    reasonCode: "SAMPLE",
    reason: `E2E 실사 준비 ${tag}`,
    reviewerId: me.id,
    lines: [{ productId: product.id, locationId: location.id, quantity: 3, serials: [] }],
  });

  // S-80: 이 위치 × 모든 제품으로 준비한다. 담당자는 처음에 나다.
  await page.goto("/stock/count");
  await page.getByRole("button", { name: "실사 준비" }).click();
  const dialog = page.getByRole("dialog", { name: "실사 준비" });
  await dialog.getByRole("combobox", { name: "위치", exact: true }).fill(locationCode);
  await page
    .getByRole("option", { name: new RegExp(locationCode) })
    .first()
    .click();
  await dialog.getByRole("button", { name: "준비" }).click();

  // S-81: 시작하면 장부 3개가 적힌다. 2개만 셌다.
  await expect(page).toHaveURL(/\/stock\/count\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "실사 시작" }).click();
  await page
    .getByRole("dialog", { name: "실사 시작" })
    .getByRole("button", { name: "시작" })
    .click();
  const quantity = page.getByLabel(`${itemCode} ${locationCode} 실물 수량`);
  await quantity.fill("2");
  // 저장은 표 아래에 붙은 막대에 있다.
  await page
    .getByRole("region", { name: "수량 저장" })
    .getByRole("button", { name: "입력한 수량 저장 (1)" })
    .click();
  await expect(page.getByRole("button", { name: "차이 1" })).toBeVisible();

  await page.getByRole("button", { name: "제출" }).click();
  const submit = page.getByRole("dialog", { name: "실사 제출" });
  await submit.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)$/ }).click();
  await submit.getByRole("button", { name: "제출" }).click();
  await expect(page.getByText("차이 승인을 기다리고 있습니다.", { exact: false })).toBeVisible();

  // S-90: 승인하면 기준일로 실사 조정(−1)이 기록된다.
  await page.getByRole("link", { name: "요청 보기" }).click();
  await page.getByRole("button", { name: "승인" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "승인" }).click();
  await expect(headerStatus(page)).toHaveText("승인");
  await page.getByRole("link", { name: "대상 보기" }).click();
  await expect(headerStatus(page)).toHaveText("완료");
  await page.getByRole("link", { name: "처리 보기" }).click();
  await expect(detail(page, "유형")).toHaveText("재고 조정");
});
