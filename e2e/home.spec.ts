import { expect, test } from "@playwright/test";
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
