import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// S-10 스모크: 관리자 홈의 내 할 일에 칸 여덟 개가 승인부터 수와 함께 보이고, 입고 대기 줄을 누르면 그 문서가 골라진
// 입고 화면이 열린다. 주의는 있는 것만 보이거나 없다고 한다. 홈은 오래된 것부터 보여 주므로 만든 데이터가 아니라 있는 데이터로 본다.
test("S-10 홈 작업대에서 입고 화면으로", async ({ page }) => {
  await login(page);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("region", { name: "내 할 일" }).getByRole("heading", { level: 3 }),
  ).toHaveText([
    "승인·확인 대기",
    "입고 대기",
    "출고 대기",
    "검수 대기",
    "내 실사",
    "확정할 문서",
    "잔량 남은 매출 문서",
    "단가 빠진 문서",
  ]);
  const attention = main.getByRole("region", { name: "주의" });
  await expect(
    attention.getByRole("link").or(attention.getByText("지금 챙길 것이 없습니다")).first(),
  ).toBeVisible();

  const receipt = main.getByRole("region", { name: "입고 대기" });
  await expect(receipt.getByLabel(/^[\d,]+건$/)).toBeVisible();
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

// 최근 본 것: 프로젝트 상세를 열면 홈에 남고, 누르면 다시 열린다.
test("S-10 최근 본 것", async ({ page }) => {
  await login(page);
  const recent = page.getByRole("main").getByRole("region", { name: "최근 본 것" });
  await expect(recent.getByRole("link")).toHaveCount(0);
  const project = await page.evaluate(
    async () => (await (await fetch("/api/v1/project?page=1&size=1")).json()).data.items[0],
  );
  await page.goto(`/projects/${project.id}`);
  await expect(
    page.getByRole("heading", { name: project.projectName, level: 1, exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "INVENFOLD", exact: true }).click();
  await recent.getByRole("link").click();
  await expect(page).toHaveURL(`/projects/${project.id}`);
});

// ㉕ 스모크: 홈의 현황을 펼치면 홈 화면 집계가 API 숫자 그대로 보이고, 새 품목군은 재고가 없어도 줄이 있으며 누르면 S-40이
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
  await main.getByRole("button", { name: "현황 펼치기" }).click();
  const projects = main.getByRole("region", { name: "진행 중 프로젝트" });
  for (const [label, count] of [
    ["발주서", home.projectCounts.purchase],
    ["매출서", home.projectCounts.sales],
    ["선발주", home.projectCounts.preOrder],
  ]) {
    await expect(
      projects.getByLabel(`${label} 프로젝트 ${count.toLocaleString("ko-KR")}개`),
    ).toBeVisible();
  }

  const name = `E2E 홈 품목군 ${tag}`;
  const row = main
    .getByRole("table", { name: "품목군별 창고 재고" })
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
  await expect(row.getByRole("cell")).toHaveText([name, "0", "0"]);
  await row.getByRole("link").click();
  await expect(page).toHaveURL(`/stock?categoryId=${category.id}&internalOnly=true`);
  await expect(page.getByRole("checkbox", { name: "자사 창고만" })).toBeChecked();
  await expect(page.getByRole("heading", { name: "재고", level: 1 })).toBeVisible();

  await call(page, "DELETE", `/api/v1/product/category/${category.id}`);

  // 펼친 것은 기억한다. 발주서 칸을 누르면 같은 기준의 프로젝트 목록이 열리고 건수가 같다.
  await page.goto("/");
  await page.getByRole("link", { name: "발주서 프로젝트 보기" }).click();
  await expect(page).toHaveURL("/projects?tradeType=PURCHASE&status=ACTIVE&includeStock=false");
  await expect(
    page.getByText(`총 ${home.projectCounts.purchase.toLocaleString("ko-KR")}건`),
  ).toBeVisible();
});
