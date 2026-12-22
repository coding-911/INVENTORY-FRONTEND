import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// ㉑ 스모크: 프로젝트(S-31)의 부대비용(S-36)을 넣고 → 사유와 함께 고치고 → 지운다. 빌려준 대차(S-72)에 대여료를 넣고,
// 금액 변경 이력(S-87)에서 그 기록을 본다. 끝나면 대차는 지우고 프로젝트는 완료한다. 이름은 매번 새로 만든다.
test("S-36 부대비용, S-72 대여료, S-87 금액 변경 이력", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2X${tag}`,
    name: `E2E 비용 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2X${tag}`,
    productName: `E2E 비용 UPS ${tag}`,
    serialManaged: false,
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 비용 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const name = `E2E 비용 ${tag}`;
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: name,
    customerId: customer.id,
  });

  // S-36: 운송비 넣기 → 고치기 → 삭제.
  await page.goto(`/projects/${project.id}`);
  const costs = page.getByRole("table", { name: "부대비용" });
  await expect(costs).toContainText("넣은 부대비용이 없습니다.");
  await page.getByRole("button", { name: `${name} 부대비용 넣기` }).click();
  let dialog = page.getByRole("dialog", { name: "부대비용 넣기" });
  await dialog.getByLabel("비용 발생일").fill(today);
  await dialog.getByRole("textbox", { name: "금액" }).fill("150000");
  await dialog.getByRole("textbox", { name: "메모" }).fill("E2E 운송");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(costs).toContainText("150,000");
  await expect(page.getByText("합계 150,000원 · 1건")).toBeVisible();

  await page.getByRole("button", { name: `${today} 운송 부대비용 고치기` }).click();
  dialog = page.getByRole("dialog", { name: "부대비용 고치기" });
  await dialog.getByRole("textbox", { name: "금액" }).fill("180000");
  await dialog.getByRole("textbox", { name: "사유" }).fill("E2E 정정");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("합계 180,000원 · 1건")).toBeVisible();

  await page.getByRole("button", { name: `${today} 운송 부대비용 삭제` }).click();
  dialog = page.getByRole("dialog", { name: "부대비용 삭제" });
  await dialog.getByLabel(/사유/).fill("E2E 정리");
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(dialog).toBeHidden();
  await expect(costs).toContainText("넣은 부대비용이 없습니다.");

  // S-87: 이 프로젝트의 금액 변경 이력에 고친 기록과 사유가 남는다.
  await page.getByRole("link", { name: `${name} 금액 변경 이력` }).click();
  const history = page.getByRole("table", { name: "금액 변경 이력" });
  await expect(
    history.getByRole("row", { name: /금액 150,000 KRW 180,000 KRW E2E 정정/ }),
  ).toBeVisible();

  // S-72: 빌려준 대차에 대여료를 넣는다.
  const me = await call(page, "GET", "/api/v1/user/me");
  const loan = await call(page, "POST", "/api/v1/loan", {
    direction: "OUT",
    reviewerId: me.id,
    partnerId: customer.id,
    projectId: project.id,
    settlementMethod: "RETURN_ORIGINAL",
    dueDate: today,
    lines: [{ productId: product.id, quantity: 1 }],
  });
  const title = `대여 ${loan.loanNo}`;
  await page.goto(`/stock/loans/${loan.id}`);
  const fee = page.getByRole("region", { name: "대여료" });
  await expect(fee).toContainText("넣은 대여료가 없습니다.");
  await page.getByRole("button", { name: `${title} 대여료 넣기` }).click();
  dialog = page.getByRole("dialog", { name: "대여료 넣기" });
  await dialog.getByRole("textbox", { name: "대여료" }).fill("50000");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(fee).toContainText("50,000 KRW");
  await expect(fee).toContainText("정산 전");

  // 정리: 처리가 없는 대차는 지우고 프로젝트는 완료한다.
  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/stock\/loans$/);
  const latest = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/${project.id}`,
  );
  await call(page, "PATCH", `/api/v1/project/${project.id}`, {
    version: latest.version,
    status: "COMPLETED",
  });
});
