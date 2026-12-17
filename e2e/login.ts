import { expect, type Page } from "@playwright/test";

/** 로컬 백엔드의 기본 관리자(admin / 1234)로 로그인한다. */
export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("아이디").fill("admin");
  await page.getByLabel("비밀번호").fill("1234");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("navigation", { name: "주 메뉴" })).toBeVisible();
}

/** 왼쪽 메뉴에서 목록 화면을 연다. 그룹이 접혀 있으면 먼저 펼친다. */
export async function openMenu(page: Page, group: string, label: string) {
  const menu = page.getByRole("list", { name: "메뉴", exact: true });
  const head = menu.getByRole("button", { name: group, exact: true });
  if ((await head.getAttribute("aria-expanded")) === "false") await head.click();
  await menu.getByRole("link", { name: label, exact: true }).click();
}
