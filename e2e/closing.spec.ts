import { expect, test } from "@playwright/test";
import { login } from "./login";

// ⑬ 스모크: S-95에서 정합성 점검을 돌리고, S-82에서 마감할 차례인 달이 있으면 마감했다가 바로 해제한다
// (마감이 남으면 다른 스모크의 지난 날짜 처리가 막힌다). 점검 결과·실사가 막으면 그 안내가 보여야 한다.
test("S-95 정합성 점검, S-82 월 마감·해제", async ({ page }) => {
  await login(page);

  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "관리", exact: true })
    .click();
  await page.getByRole("tab", { name: "정합성 점검" }).click();
  await expect(page.getByRole("table", { name: "정합성 점검 결과" })).toBeVisible();
  await page.getByRole("button", { name: "지금 실행" }).click();
  await expect(page.getByText(/점검을 마쳤습니다/)).toBeVisible();

  await page.getByRole("tab", { name: "월 마감" }).click();
  const table = page.getByRole("table", { name: "월 마감 목록" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();

  const close = table.getByRole("button", { name: /마감$/ });
  if ((await close.count()) === 0) return;
  const period = ((await close.first().getAttribute("aria-label")) ?? "").split(" ")[0]!;
  await close.first().click();
  const dialog = page.getByRole("dialog", { name: `${period} 마감` });
  await dialog.getByRole("button", { name: "마감" }).click();
  await expect(dialog.or(page.getByRole("button", { name: `${period} 마감 해제` }))).toBeVisible();
  if (await dialog.isVisible()) {
    await expect(dialog.getByRole("alert")).toContainText("마감할 수 없습니다");
    return;
  }

  await page.getByRole("button", { name: `${period} 마감 해제` }).click();
  const reopen = page.getByRole("dialog", { name: `${period} 마감 해제` });
  await reopen.getByRole("textbox", { name: "해제 사유" }).fill("E2E 스모크 되돌리기");
  await reopen.getByRole("button", { name: "해제" }).click();
  await expect(reopen).toBeHidden();
  await expect(table.getByRole("button", { name: `${period} 마감` })).toBeVisible();
});
