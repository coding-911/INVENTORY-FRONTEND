import { expect, test } from "@playwright/test";
import { call, detail, headerStatus, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑱-3a 스모크: 전환 차입(API)으로 3개를 받고, S-72 정산에서 발주서를 골라 창고에 있는 2개를 소유 전환하고 나머지 1개는
// 재고 없이 수량만 전환해 정산 완료가 되는지 본다. 정산 취소로 수량 전환을, 처리 이력에서 소유 전환·받기를 되돌린 뒤 문서를
// 지운다. 원장·거래 문서는 남는다(코드는 매번 새로).
test("S-72-settle 매입 전환 → 정산 기록·정산 취소 → 처리 취소", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const cable = `E2ES${tag}`;
  const shelfCode = `E2E-S${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2S${tag}`,
    name: `E2E 대차 정산 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: cable,
    productName: `E2E 정산 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 정산 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 정산 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 대차 정산 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-SW${tag}`,
    warehouseName: `E2E 정산 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: shelfCode,
    locationName: "E2E 정산 선반",
    locationType: "INTERNAL",
  });
  const loan = await call(page, "POST", "/api/v1/loan", {
    direction: "IN",
    partnerId: supplier.id,
    settlementMethod: "CONVERT",
    lines: [{ productId: product.id, quantity: 3 }],
  });
  const [loanLine] = loan.lines as [Line];
  const receipt = await call(page, "POST", `/api/v1/loan/${loan.id}/receive`, {
    businessDate: today,
    locationId: shelf.id,
    lines: [{ loanLineId: loanLine.id, stockCondition: "AVAILABLE", quantity: 3 }],
  });
  const documentNo = `E2E-SPO-${tag}`;
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 3, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const title = `차입 ${loan.loanNo as string}`;
  const settle = async (quantity: string, location?: string, document?: string) => {
    await page.goto(`/stock/loans/${loan.id}`);
    await page.getByRole("link", { name: `${title} 정산`, exact: true }).click();
    const form = page.getByRole("form", { name: "대차 정산" });
    if (document) await pick(page, form, "발주서", document);
    const row = form.getByRole("group", { name: "1번 품목" });
    if (location) await pick(page, row, "있는 위치", location);
    await expect(row.getByRole("combobox", { name: "거래 품목" })).toContainText("1번");
    await row.getByLabel("정산 수량").fill(quantity);
    await form.getByRole("button", { name: "정산" }).click();
    await expect(page).toHaveURL(new RegExp(`/stock/loans/${loan.id}$`));
  };

  // 창고의 2개는 소유 전환(처리 묶음), 남은 1개는 재고 없이 수량만 전환하면 완료.
  await settle("2", shelfCode, documentNo);
  await settle("1");
  await expect(headerStatus(page)).toHaveText("완료");
  const records = page.getByRole("table", { name: "정산 기록" });
  await expect(records.getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("link", { name: documentNo }).first()).toBeVisible();

  // 이 대차의 처리 이력: 받기와 소유 전환.
  await page.getByRole("link", { name: "이 대차의 처리 이력 보기" }).click();
  await expect(page.getByText(`출처: ${loan.loanNo as string}`)).toBeVisible();
  await expect(page.getByRole("table", { name: "처리 묶음 목록" }).getByRole("row")).toHaveCount(3);

  // 재고 없이 한 정산은 정산 취소로 되돌린다 → 다시 진행 중.
  await page.goto(`/stock/loans/${loan.id}`);
  await records.getByRole("button", { name: /정산 취소$/ }).click();
  const cancel = page.getByRole("dialog");
  await cancel.getByLabel(/사유/).fill("E2E 정리");
  await cancel.getByRole("button", { name: "정산 취소" }).click();
  await expect(headerStatus(page)).toHaveText("진행 중");
  await expect(records).toContainText("취소");

  // 소유 전환은 그 처리를 열어 묶음 전체를 취소한다.
  // 처리 칸의 링크가 거래 문서 링크보다 앞에 있다.
  await records.getByRole("row").filter({ hasText: "확정" }).getByRole("link").first().click();
  await page.getByRole("button", { name: "처리 취소" }).click();
  let dialog = page.getByRole("dialog", { name: "처리 취소" });
  await expect(dialog).toContainText("대차 정산은 묶음 전체만 취소합니다");
  await dialog.getByLabel(/취소 사유/).fill("E2E 정리");
  await dialog.getByRole("button", { name: "처리 취소" }).click();
  await expect(detail(page, "유형")).toHaveText("처리 취소");

  await page.goto(`/stock/transactions/${receipt.id}`);
  await page.getByRole("button", { name: "처리 취소" }).click();
  dialog = page.getByRole("dialog", { name: "처리 취소" });
  await dialog.getByLabel(/취소 사유/).fill("E2E 정리");
  await dialog.getByRole("button", { name: "처리 취소" }).click();
  await expect(detail(page, "유형")).toHaveText("처리 취소");

  await page.goto(`/stock/loans/${loan.id}`);
  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/stock\/loans$/);
});
