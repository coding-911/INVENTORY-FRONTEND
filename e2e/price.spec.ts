import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// ⑳ 단가 기초 스모크: 확정 발주서(S-34)에 품목 단가를 넣고 → 사유와 함께 고치고 → 비운다. 그다음 초기 단가
// 화면(S-84-cost)이 열리는지 본다. 끝나면 발주서는 지우고 프로젝트는 완료한다. 코드·이름은 매번 새로 만든다.
test("S-34 품목 단가 넣기·고치기·비우기, S-84-cost 초기 단가", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2C${tag}`,
    name: `E2E 단가 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2C${tag}`,
    productName: `E2E 단가 UPS ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 단가 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 단가 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 단가 ${tag}`,
    customerId: customer.id,
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const po = await call(page, "POST", "/api/v1/project/trade-document", {
    projectId: project.id,
    tradeType: "PURCHASE",
    partnerId: supplier.id,
    documentNo: `PO-${tag}`,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 3, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${po.id}/confirm`, {
    version: po.version,
  });

  await page.goto(`/trade-documents/${po.id}`);
  const title = `발주서 PO-${tag}`;
  // 단가는 품목 표의 "금액" 보기에 있다(U5-6).
  await page.getByRole("button", { name: "금액", exact: true }).click();
  await expect(page).toHaveURL(/[?&]view=amount/);
  const prices = page.getByRole("table", { name: "품목 단가" });
  await expect(prices).toContainText("단가 없음");

  // 넣기: 원화, 사유 없이.
  await page.getByRole("button", { name: `${title} 1번 단가 넣기` }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "단가", exact: true }).fill("1000.5");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(prices).toContainText("3,002"); // 1000.5 × 3 = 3001.5 → 원 단위 반올림
  await expect(page.getByText("합계 3,002원")).toBeVisible();

  // 고치기: 확정 문서라 사유가 필요하다.
  await page.getByRole("button", { name: `${title} 1번 단가 고치기` }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "단가", exact: true }).fill("1200");
  await dialog.getByRole("textbox", { name: "사유" }).fill("E2E 정정");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(prices).toContainText("3,600");

  // 비우기.
  await page.getByRole("button", { name: `${title} 1번 단가 고치기` }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "사유" }).fill("E2E 비우기");
  await dialog.getByRole("button", { name: "비우기" }).click();
  await expect(dialog).toBeHidden();
  await expect(prices).toContainText("단가 없음");

  // 초기 단가는 S-84 옆의 탭이다.
  await page.goto("/admin/opening");
  await page.getByRole("tab", { name: "초기 단가" }).click();
  await expect(page.getByRole("heading", { name: "초기 단가" })).toBeVisible();
  await expect(page.getByRole("table", { name: "초기 단가" })).toBeVisible();

  // 정리: 처리가 없는 확정 발주서는 지우고 프로젝트는 완료한다.
  const latest = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/trade-document/${po.id}`,
  );
  await call(page, "DELETE", `/api/v1/project/trade-document/${po.id}`, {
    version: latest.version,
  });
  const latestProject = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/${project.id}`,
  );
  await call(page, "PATCH", `/api/v1/project/${project.id}`, {
    version: latestProject.version,
    status: "COMPLETED",
  });
});
