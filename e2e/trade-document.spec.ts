import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// ⑭ 거래 문서 보완 스모크: 발주서 → 매출서로 복사(S-34) → 매입·매출 비교(S-35) → 매출 삭제·되살리기(S-96)
// → 발주서 취소 → 다른 발주서 잔량 마감 → 거래처로 프로젝트 찾기(S-27). 끝나면 매출은 지우고 프로젝트는
// 완료한다(취소된·마감으로 완료된 문서만 남는다). 코드·이름은 매번 새로 만든다.
test("S-34 취소·잔량 마감·매출서로 복사, S-35 비교, S-96 되살리기", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const supplierName = `E2E 공급사 ${tag}`;
  const customerName = `E2E 고객사 ${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2T${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2T${tag}`,
    productName: `E2E UPS ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: supplierName,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: customerName,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 보완 ${tag}`,
    customerId: customer.id,
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  async function confirmedPurchase(documentNo: string, quantity: number) {
    const doc = await call(page, "POST", "/api/v1/project/trade-document", {
      projectId: project.id,
      tradeType: "PURCHASE",
      partnerId: supplier.id,
      documentNo,
      documentDate: today,
      lines: [{ productId: product.id, quantity, route: "WAREHOUSE" }],
    });
    await call(page, "POST", `/api/v1/project/trade-document/${doc.id}/confirm`, {
      version: doc.version,
    });
    return doc;
  }
  const po = await confirmedPurchase(`PO-${tag}`, 5);
  const po2 = await confirmedPurchase(`PO2-${tag}`, 3);

  // 발주서 → 매출서로 복사: 고객사가 먼저 들어가 있고, 새 매출서로 간다.
  await page.goto(`/trade-documents/${po.id}`);
  const poTitle = `발주서 PO-${tag}`;
  // 매출서로 복사·문서 취소·삭제는 화면 머리의 "더 보기"에 있다(U5-5).
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "매출서로 복사" }).click();
  const copy = page.getByRole("dialog");
  await expect(copy.getByRole("combobox", { name: "거래처" })).toHaveValue(customerName);
  await copy.getByLabel("문서번호").fill(`SO-${tag}`);
  await copy.getByRole("button", { name: "복사" }).click();
  const soTitle = `매출서 SO-${tag}`;
  await expect(page.getByRole("heading", { name: soTitle })).toBeVisible();
  await expect(page.getByRole("link", { name: poTitle, exact: true })).toBeVisible();
  const soUrl = page.url();

  // 매입·매출 비교: 매입 8(5 + 3), 매출 5라 3개가 남는다. 복사한 발주서만 고르면 맞다.
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "매입·매출 비교" }).click();
  const row = page
    .getByRole("table", { name: "매입·매출 비교" })
    .getByRole("row", { name: new RegExp(`E2T${tag}`) });
  await expect(row).toContainText("미판매 3");
  await expect(row).toContainText("수량 차이");
  await page.getByRole("combobox", { name: "발주서·선발주" }).fill(`PO-${tag}`);
  await page.getByRole("option", { name: new RegExp(`PO-${tag}`) }).click();
  await expect(row).toContainText("일치");

  // 매출 삭제 → S-96에서 되살리기.
  await page.goto(soUrl);
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  // 발주서에서 복사한 문서라 지우면 그 발주서로 돌아간다. 삭제된 문서는 목록에서 들어간다(B9).
  await expect(page.getByRole("heading", { name: poTitle })).toBeVisible();
  await page.goto("/trade-documents");
  await page.getByRole("main").getByRole("link", { name: "삭제된 문서" }).click();
  await page.getByRole("button", { name: `${soTitle} 되살리기` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "되살리기" }).click();
  await expect(page.getByRole("button", { name: `${soTitle} 되살리기` })).toHaveCount(0);

  // 처리가 없는 발주서는 사유와 함께 취소한다.
  await page.goto(`/trade-documents/${po.id}`);
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "문서 취소" }).click();
  const cancel = page.getByRole("dialog");
  await cancel.getByRole("textbox", { name: "사유" }).fill("E2E 취소");
  await cancel.getByRole("button", { name: "문서 취소" }).click();
  await expect(cancel).toBeHidden();
  await expect(page.locator(".MuiChip-label", { hasText: /^취소$/ })).toBeVisible();

  // 다른 발주서의 잔량을 마감한다.
  await page.goto(`/trade-documents/${po2.id}`);
  const po2Title = `발주서 PO2-${tag}`;
  await page.getByRole("button", { name: `${po2Title} 1번 품목 잔량 마감` }).click();
  const close = page.getByRole("dialog");
  await close.getByRole("textbox", { name: "사유" }).fill("E2E 마감");
  await close.getByRole("button", { name: "마감" }).click();
  await expect(close).toBeHidden();
  await expect(page.getByRole("table", { name: "품목", exact: true })).toContainText("E2E 마감");

  // 거래처 상세: 공급사도 문서로 연결된 프로젝트가 보인다.
  await page.goto(`/partners/${supplier.id}`);
  await expect(page.getByRole("table", { name: "연결된 프로젝트" })).toContainText(
    `E2E 보완 ${tag}`,
  );

  // 정리: 매출은 지우고 프로젝트는 완료한다.
  const so = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/trade-document/${soUrl.split("/").pop()}`,
  );
  await call(page, "DELETE", `/api/v1/project/trade-document/${so.id}`, { version: so.version });
  const latest = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/${project.id}`,
  );
  await call(page, "PATCH", `/api/v1/project/${project.id}`, {
    version: latest.version,
    status: "COMPLETED",
  });
});
