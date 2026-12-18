import { expect, test } from "@playwright/test";
import { call, detail, headerStatus, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑱-2 스모크: 현물 차입(API)을 만들고 S-72에서 받기로 2개를 받은 뒤, 상환 배정하기로 자사 재고 2개를 그 차입 상환에
// 배정한다. 끝나면 배정을 풀고 받기를 처리 취소한 뒤 문서를 지운다. 원장은 지울 수 없어 남는다(코드는 매번 새로).
test("S-72 차입 받기 → S-51 차입 상환 배정 → 처리 취소", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const cable = `E2EM${tag}`;
  const shelfCode = `E2E-M${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2M${tag}`,
    name: `E2E 대차 이동 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: cable,
    productName: `E2E 대차 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 대차 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 대차 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 대차 이동 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-MW${tag}`,
    warehouseName: `E2E 대차 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: shelfCode,
    locationName: "E2E 대차 선반",
    locationType: "INTERNAL",
  });
  // 상환에 쓸 자사 재고 2개.
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: `E2E-MPO-${tag}`,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 2, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [line] = purchase.lines as [Line];
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: line.id, locationId: shelf.id, quantity: 2, stockCondition: "AVAILABLE" },
    ],
  });
  const loan = await call(page, "POST", "/api/v1/loan", {
    direction: "IN",
    partnerId: supplier.id,
    settlementMethod: "IN_KIND",
    lines: [{ productId: product.id, quantity: 3 }],
  });
  const loanNo = loan.loanNo as string;
  const title = `차입 ${loanNo}`;

  // S-72 → 받기: 3개 중 2개를 받으면 처리 묶음으로 간다.
  await page.goto(`/stock/loans/${loan.id}`);
  await page.getByRole("link", { name: `${title} 받기` }).click();
  const form = page.getByRole("form", { name: "차입 받기" });
  await pick(page, form, "받는 위치", shelfCode);
  await form.getByRole("rowgroup", { name: "1번 품목" }).getByLabel("받은 수량").fill("2");
  await form.getByRole("button", { name: "받기" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  const receiveUrl = page.url();

  // 받은 수량이 문서에 보이고, 상환 배정하기로 그 차입을 미리 고른 배정 화면을 연다.
  await page.goto(`/stock/loans/${loan.id}`);
  await expect(page.getByRole("table", { name: "품목", exact: true })).toContainText("2");
  await page.getByRole("link", { name: `${title} 상환 배정하기` }).click();
  await expect(page.getByRole("radio", { name: "차입 상환" })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "차입 문서" })).toHaveValue(new RegExp(loanNo));
  await pick(page, page.locator("body"), "제품", cable);
  // 차입 상환은 자사 소유로만 갚는다. 빌려 온 재고(그 업체 소유)는 고를 수 없다.
  const owners = page.getByRole("table", { name: "소유별 배정 가능 수량" });
  await expect(owners.getByLabel("자사 고르기")).toBeChecked();
  await expect(owners.getByRole("row")).toHaveCount(2);
  await page.getByRole("textbox", { name: "수량", exact: true }).fill("2");
  await page.getByRole("button", { name: "배정" }).click();
  await expect(page).toHaveURL(/\/allocations\/[0-9a-f-]{36}$/);
  await expect(detail(page, "배정 대상")).toHaveText(`차입 상환 ${loanNo}`);

  // 배정을 풀고, 받기를 취소한 뒤 문서를 지운다.
  await page.getByRole("button", { name: /배정 해제/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "해제" }).click();
  await expect(headerStatus(page)).toHaveText("해제");

  await page.goto(receiveUrl);
  await page.getByRole("button", { name: "처리 취소" }).click();
  const dialog = page.getByRole("dialog", { name: "처리 취소" });
  await dialog.getByLabel(/취소 사유/).fill("E2E 정리");
  await dialog.getByRole("button", { name: "처리 취소" }).click();
  await expect(detail(page, "유형")).toHaveText("취소");

  await page.goto(`/stock/loans/${loan.id}`);
  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/stock\/loans$/);
});
