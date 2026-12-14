import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// S-10 스모크: 관리자 홈에 할 일 칸 여섯 개가 수와 함께 보이고, 입고 대기 줄을 누르면 그 문서가 골라진
// 입고 화면이 열린다. 홈은 오래된 것부터 보여 주므로 만든 데이터가 아니라 있는 데이터로 본다.
test("S-10 홈 작업대에서 입고 화면으로", async ({ page }) => {
  await login(page);
  const main = page.getByRole("main");
  for (const name of [
    "입고 대기",
    "출고 대기",
    "검수 대기",
    "내 실사",
    "승인·확인 대기",
    "정합성 문제",
  ]) {
    await expect(main.getByRole("region", { name })).toBeVisible();
  }

  const receipt = main.getByRole("region", { name: "입고 대기" });
  await expect(receipt.getByLabel(/^\d+건$/)).toBeVisible();
  const rows = receipt.locator("a[href*='documentId=']");
  if ((await rows.count()) > 0) {
    const href = await rows.first().getAttribute("href");
    await rows.first().click();
    await expect(page).toHaveURL(href!);
    await expect(page.getByRole("heading", { name: "입고", level: 1 })).toBeVisible();
  } else {
    await receipt.getByRole("link", { name: "입고 대기 모두 보기" }).click();
    await expect(page).toHaveURL(/\/stock\/receipt$/);
    await expect(page.getByRole("table", { name: "입고할 문서" })).toBeVisible();
  }
});

// ㉕ 스모크: 홈 화면 집계가 API 숫자 그대로 보이고, 새 품목군은 재고가 없어도 카드가 있으며 누르면 S-40이
// 그 품목군 필터로 열린다. 만든 품목군은 제품이 없어 지운다. 프로젝트 수 칸은 같은 기준의 프로젝트 목록을 열고 건수가 같다.
test("S-10 진행 중 프로젝트 수·품목군별 창고 재고", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2H${tag}`,
    name: `E2E 홈 품목군 ${tag}`,
  });
  await page.reload();
  const home = await page.evaluate(
    async () => (await (await fetch("/api/v1/dashboard/home")).json()).data,
  );

  const main = page.getByRole("main");
  const projects = main.getByRole("region", { name: "진행 중 프로젝트" });
  await expect(projects.getByLabel(`매입 프로젝트 ${home.projectCounts.purchase}개`)).toBeVisible();
  await expect(projects.getByLabel(`매출 프로젝트 ${home.projectCounts.sales}개`)).toBeVisible();
  await expect(
    projects.getByLabel(`선발주 프로젝트 ${home.projectCounts.preOrder}개`),
  ).toBeVisible();

  const name = `E2E 홈 품목군 ${tag}`;
  const card = main
    .getByRole("region", { name: "품목군별 창고 재고" })
    .getByRole("link", { name: `${name} 재고 보기` });
  await expect(card.getByLabel(`${name} 창고 재고 0개`)).toBeVisible();
  await expect(card).toContainText("배정 가능 0");
  await card.click();
  await expect(page).toHaveURL(`/stock?categoryId=${category.id}&internalOnly=true`);
  await expect(page.getByRole("checkbox", { name: "자사 창고만" })).toBeChecked();
  await expect(page.getByRole("heading", { name: "재고", level: 1 })).toBeVisible();

  await call(page, "DELETE", `/api/v1/product/category/${category.id}`);

  // 매입 칸을 누르면 같은 기준의 프로젝트 목록이 열리고 건수가 같다.
  await page.goto("/");
  await page.getByRole("link", { name: "매입 프로젝트 보기" }).click();
  await expect(page).toHaveURL("/projects?tradeType=PURCHASE&status=ACTIVE&includeStock=false");
  await expect(
    page.getByText(`총 ${home.projectCounts.purchase.toLocaleString("ko-KR")}건`),
  ).toBeVisible();
});
