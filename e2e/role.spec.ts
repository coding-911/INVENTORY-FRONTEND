import { expect, test } from "@playwright/test";
import { login } from "./login";

// S-97 스모크: 역할 등록 → 권한 고치기 → 삭제. 역할 코드·이름은 지운 것과도 겹칠 수 없어
// 매번 새로 만든다.
test("S-97 역할 등록부터 삭제까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-10);
  const code = `E2E_${tag}`;
  const name = `E2E 역할 ${tag}`;

  await login(page);
  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "관리", exact: true })
    .click();
  await page.getByRole("tab", { name: "역할" }).click();

  await page.getByRole("button", { name: "역할 등록" }).click();
  let form = page.getByRole("form", { name: "역할 등록" });
  await form.getByLabel("역할 코드").fill(code);
  await form.getByLabel("역할 이름").fill(name);
  await form.getByRole("checkbox", { name: /^금액 보기/ }).check();
  await page.getByRole("button", { name: "등록", exact: true }).click();

  const row = page.getByRole("row").filter({ hasText: code });
  await expect(row).toContainText("금액 보기");

  await page.getByRole("button", { name: `${name} 고치기` }).click();
  form = page.getByRole("form", { name: `${name} 고치기` });
  await form.getByRole("checkbox", { name: /^금액 수정/ }).check();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(row).toContainText("금액 수정");

  await page.getByRole("button", { name: `${name} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("row").filter({ hasText: code })).toHaveCount(0);
});
