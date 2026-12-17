import { expect, test } from "@playwright/test";
import { login } from "./login";

// S-26·S-27 스모크: 등록(담당자 함께) → 수정 → 담당자 추가 → 사용 중지 → 삭제.
// 사업자등록번호는 지운 거래처와도 겹칠 수 없어 매번 새로 만든다.
test("S-27 거래처 등록부터 삭제까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-10);
  const name = `E2E 거래처 ${tag}`;
  const bizNo = `${tag.slice(0, 3)}-${tag.slice(3, 5)}-${tag.slice(5)}`;

  await login(page);
  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "기준 정보", exact: true })
    .click();
  await page.getByRole("tab", { name: "거래처" }).click();
  await page.getByRole("link", { name: "거래처 등록" }).click();

  const form = page.getByRole("form", { name: "거래처 등록" });
  await form.getByLabel("거래처명").fill(name);
  await form.getByLabel("사업자등록번호").fill(bizNo);
  await form.getByRole("checkbox", { name: "공급사" }).check();
  await form.getByRole("button", { name: "담당자 추가" }).click();
  let dialog = page.getByRole("form", { name: "담당자 추가" });
  await dialog.getByLabel("이름").fill("김담당");
  await dialog.getByLabel("이메일").fill("kim@vertiv.co.kr");
  await dialog.getByRole("switch", { name: "주 담당자" }).check();
  await dialog.getByRole("button", { name: "저장" }).click();
  await form.getByRole("button", { name: "등록" }).click();

  // 상세: 서버가 번호를 숫자로 저장하고 화면은 하이픈을 넣어 보여 준다.
  const info = page.getByRole("form", { name: "거래처 정보" });
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(info.getByLabel("사업자등록번호")).toHaveValue(bizNo);
  await expect(page.getByRole("table", { name: "담당자" })).toContainText("주 담당자");

  await info.getByLabel("대표 번호").fill("02-123-4567");
  await info.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText(`${name} 거래처를 저장했습니다`)).toBeVisible();

  await page.getByRole("button", { name: "담당자 추가" }).click();
  dialog = page.getByRole("form", { name: "담당자 추가" });
  await dialog.getByLabel("이름").fill("이담당");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("table", { name: "담당자" })).toContainText("이담당");

  await page.getByRole("button", { name: `${name} 사용 중지` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "사용 중지" }).click();
  await expect(page.getByRole("button", { name: `${name} 다시 사용` })).toBeVisible();

  // 목록에서 번호로 찾힌다(하이픈 없이 검색해도).
  await page.goto(`/partners?keyword=${tag}`);
  await expect(page.getByRole("table", { name: "거래처 목록" })).toContainText(bizNo);
  await page.getByRole("link", { name }).click();

  await page.getByRole("button", { name: `${name} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/partners$/);
  await page.goto(`/partners?keyword=${tag}`);
  await expect(page.getByText("조건에 맞는 거래처가 없습니다.")).toBeVisible();
});
