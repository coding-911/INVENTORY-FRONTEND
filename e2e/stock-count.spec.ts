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
  // 담당자(나)에게는 세는 동안 장부와 차이를 숨긴다(OP2). 그래서 승인자를 늘 골라 낸다.
  await expect(page.getByRole("button", { name: /^입력한 수량 저장/ })).toBeHidden();
  await expect(page.getByText(/세는 동안에는 장부 수량과 차이를 보이지 않습니다/)).toBeVisible();

  await page.getByRole("button", { name: "제출" }).click();
  const submit = page.getByRole("dialog", { name: "실사 제출" });
  await submit.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)$/ }).click();
  await submit.getByRole("button", { name: "제출" }).click();
  // 대기 안내는 고른 승인자를 함께 보인다. 방금 낸 요청으로 가는 길은 제출 안내의 "요청 보기" 하나다.
  await expect(
    page.getByText(
      /^차이 승인을 기다리고 있습니다 · 승인자 .+\. 반려되거나 요청을 거두면 진행 중으로 돌아가 다시 셉니다\.$/,
    ),
  ).toBeVisible();
  await expect(page.getByText("승인 요청을 보냈습니다.")).toBeVisible();

  // S-90: 승인하면 기준일로 실사 조정(−1)이 기록된다.
  await page.getByRole("link", { name: "요청 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/review\/[0-9a-f-]{36}/);
  const requestUrl = page.url();
  // 대기열 위 보기 전환("승인 N")과 헷갈리지 않게 요청 상세 안에서 누른다.
  const request = page.getByRole("region", { name: "요청 상세" });
  await request.getByRole("button", { name: "승인", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "승인", exact: true }).click();
  // 처리하면 대기열의 다음 건(없으면 목록)으로 넘어가므로 승인한 요청을 다시 연다.
  await expect(page).not.toHaveURL(requestUrl);
  await page.goto(requestUrl);
  await expect(request.locator(".MuiChip-label").first()).toHaveText("승인됨");
  await page.getByRole("link", { name: "대상 보기" }).click();
  await expect(headerStatus(page)).toHaveText("완료");
  await page.getByRole("link", { name: "처리 보기" }).click();
  await expect(detail(page, "유형")).toHaveText("재고 조정");
});
