import { expect, type Page } from "@playwright/test";

/** 로컬 백엔드의 기본 관리자(admin / 1234)로 로그인한다. */
export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("아이디").fill("admin");
  await page.getByLabel("비밀번호").fill("1234");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("navigation", { name: "주 메뉴" })).toBeVisible();
}
