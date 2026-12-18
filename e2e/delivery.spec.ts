import { expect, test } from "@playwright/test";
import { call, headerStatus, pick, entryLine } from "./helpers";
import { login } from "./login";

// ⑯-1 스모크: 직납 경로 발주·매출서를 API로 확정하고, S-34 매출서에서 S-61 현장 직납으로 UPS 1대를
// 시리얼과 함께 기록한다. S-62 납품 현황에서 회차를 찾아 상세에서 직납 취소한다. 납품은 지울 수 없어 남는다.
test("S-61 현장 직납 → S-62 납품 현황·직납 취소", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const serial = `E2E-DS-${tag}`;
  const purchaseNo = `E2E-DPO-${tag}`;
  const salesNo = `E2E-DSO-${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2D${tag}`,
    name: `E2E 직납 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2DU${tag}`,
    productName: `E2E 직납 UPS ${tag}`,
    serialManaged: true,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 직납 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 직납 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 직납 ${tag}`,
    customerId: customer.id,
  });
  for (const [tradeType, partnerId, documentNo] of [
    ["PURCHASE", supplier.id, purchaseNo],
    ["SALES", customer.id, salesNo],
  ] as const) {
    const doc = await call(page, "POST", "/api/v1/project/trade-document", {
      tradeType,
      projectId: project.id,
      partnerId,
      documentNo,
      documentDate: today,
      lines: [{ productId: ups.id, quantity: 1, route: "DIRECT" }],
    });
    await call(page, "POST", `/api/v1/project/trade-document/${doc.id}/confirm`, {
      version: doc.version,
    });
    if (tradeType === "SALES") await page.goto(`/trade-documents/${doc.id}`);
  }

  // S-34 → S-61: 발주 문서를 고르면 품목이 하나라 바로 골린다.
  await page.getByRole("link", { name: `매출서 ${salesNo} 현장 직납` }).click();
  const form = page.getByRole("form", { name: "현장 직납" });
  await form.getByLabel("납품 장소").fill("E2E 현장");
  const line = entryLine(form, "1번 품목");
  await pick(page, line, "발주 문서", purchaseNo);
  await expect(line.getByText(`${purchaseNo} 1번 품목 · 발주 잔량 1`)).toBeVisible();
  await line.getByLabel("받은 수량").fill("1");
  await line.getByRole("textbox", { name: /시리얼/ }).fill(serial);
  await form.getByRole("button", { name: "직납 기록" }).click();
  await expect(page.getByText(/직납 DL-\d{8}-\d{6}을\(를\) 기록했습니다/)).toBeVisible();
  const deliveryNo = (await page.getByText(/직납 DL-/).textContent())!.match(/DL-\d{8}-\d{6}/)![0];

  // S-34 처리 기록에 이 회차가 보인다. S-62는 이 매출서 조건으로 열어 회차를 찾는다.
  await page.getByRole("link", { name: "매출서 보기" }).click();
  await expect(page.getByRole("table", { name: "납품 회차" })).toContainText(deliveryNo);
  const salesId = new URL(page.url()).pathname.split("/").pop();
  await page.goto(`/deliveries?salesDocumentId=${salesId}`);
  await expect(page.getByRole("table", { name: "품목별 납품 진행" })).toContainText(
    `E2E 직납 UPS ${tag}`,
  );
  const list = page.getByRole("table", { name: "납품 회차 목록" });
  await list.getByRole("link", { name: deliveryNo }).click();
  await expect(page.getByRole("table", { name: "납품 품목" })).toContainText(serial);
  await expect(page.getByRole("table", { name: "납품 품목" })).toContainText(purchaseNo);

  // 직납 취소: 장비는 입고 취소가 되고 매출 잔량이 돌아온다.
  await page.getByRole("button", { name: `납품 ${deliveryNo} 직납 취소` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /취소 사유/ }).fill("E2E 취소");
  await dialog.getByRole("button", { name: "직납 취소" }).click();
  await expect(dialog).toBeHidden();
  await expect(headerStatus(page)).toHaveText("취소");
  await expect(page.getByRole("button", { name: /직납 취소/ })).toBeHidden();

  await page.goto(`/equipment?serialNo=${serial}`);
  await expect(page.getByRole("row", { name: new RegExp(serial) })).toContainText("입고 취소");
});
