import { expect, test } from "@playwright/test";
import { login, openMenu } from "./login";

// S-25 스모크: 창고 등록 → 위치 등록 → 위치 고치기 → 위치가 있어 창고 삭제 막힘 → 위치 삭제 →
// 창고 사용 중지 → 창고 삭제. 코드는 지운 것과도 겹칠 수 없어 매번 새로 만든다.
test("S-25 창고·위치 등록부터 삭제까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-10);
  const warehouseCode = `E2E-W${tag}`;
  const locationCode = `E2E-L${tag}`;

  await login(page);
  await openMenu(page, "기준 정보", "창고·위치");

  await page.getByRole("button", { name: "창고 등록" }).click();
  let form = page.getByRole("form", { name: "창고 등록" });
  await form.getByLabel("창고 코드").fill(warehouseCode);
  await form.getByLabel("창고 이름").fill(`E2E 창고 ${tag}`);
  await page.getByRole("button", { name: "등록", exact: true }).click();
  await page.getByLabel("창고 코드·이름").fill(warehouseCode);
  await page.getByRole("button", { name: "검색" }).click();
  const warehouses = page.getByRole("table", { name: "창고 목록" });
  await expect(warehouses).toContainText(`E2E 창고 ${tag}`);

  await page.getByRole("link", { name: `${warehouseCode} 위치 보기` }).click();
  await page.getByRole("button", { name: "위치 등록" }).click();
  form = page.getByRole("form", { name: "위치 등록" });
  await form.getByLabel("위치 코드").fill(locationCode);
  await form.getByLabel("위치 이름").fill("E2E 선반");
  await form.getByRole("combobox", { name: "창고" }).fill(warehouseCode);
  await page.getByRole("option", { name: new RegExp(warehouseCode) }).click();
  await form.getByLabel("구역").fill("A");
  await form.getByLabel("랙").fill("01");
  await page.getByRole("button", { name: "등록", exact: true }).click();
  const locations = page.getByRole("table", { name: "위치 목록" });
  await expect(locations).toContainText("A-01");

  await page.getByRole("button", { name: `${locationCode} 고치기` }).click();
  form = page.getByRole("form", { name: `${locationCode} 고치기` });
  await form.getByLabel("위치 이름").fill("E2E 선반 2");
  await page.getByRole("button", { name: "저장" }).click();
  await expect(locations).toContainText("E2E 선반 2");

  // 위치가 있는 창고는 지울 수 없다.
  await page.getByRole("button", { name: "창고", exact: true }).click();
  await page.getByLabel("창고 코드·이름").fill(warehouseCode);
  await page.getByRole("button", { name: "검색" }).click();
  await page.getByRole("button", { name: `${warehouseCode} 더 보기` }).click();
  const blocked = page.getByRole("menuitem", { name: /^삭제/ });
  await expect(blocked).toBeDisabled();
  await expect(blocked).toContainText("위치가 있어 지울 수 없습니다");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: `${warehouseCode} 위치 보기` }).click();
  await page.getByRole("button", { name: `${locationCode} 더 보기` }).click();
  await page.getByRole("menuitem", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page.getByText("조건에 맞는 위치가 없습니다.")).toBeVisible();

  await page.getByRole("button", { name: "창고", exact: true }).click();
  await page.getByLabel("창고 코드·이름").fill(warehouseCode);
  await page.getByRole("button", { name: "검색" }).click();
  await page.getByRole("button", { name: `${warehouseCode} 더 보기` }).click();
  await page.getByRole("menuitem", { name: "사용 중지" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "사용 중지" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByRole("button", { name: `${warehouseCode} 더 보기` }).click();
  await expect(page.getByRole("menuitem", { name: "다시 사용" })).toBeVisible();
  await page.getByRole("menuitem", { name: "삭제" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByText("조건에 맞는 창고가 없습니다.")).toBeVisible();
});
