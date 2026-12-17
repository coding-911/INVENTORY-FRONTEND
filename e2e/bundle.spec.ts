import { expect, test } from "@playwright/test";
import { call, pick } from "./helpers";
import { login } from "./login";

// ⑯-2 스모크: S-24에서 구성 묶음을 등록하고 고친 뒤 지운다. 세트 출고는 bundle-issue.spec.ts.
test("S-23·S-24 구성 묶음 등록·수정·삭제", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2B${tag}`,
    name: `E2E 묶음 품목군 ${tag}`,
  });
  const cable = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2EB${tag}`,
    productName: `E2E 묶음 케이블 ${tag}`,
    serialManaged: false,
  });

  await page.goto("/bundles");
  await page.getByRole("link", { name: "구성 묶음 등록" }).click();
  const form = page.getByRole("form", { name: "구성 묶음 등록" });
  await form.getByLabel("묶음 코드").fill(`E2E-B${tag}`);
  await form.getByLabel("묶음명").fill(`E2E 묶음 ${tag}`);
  await form.getByRole("button", { name: "구성품 추가" }).click();
  await pick(page, form.getByRole("group", { name: "구성품 1" }), "제품", `E2EB${tag}`);
  await form.getByRole("group", { name: "구성품 1" }).getByLabel("세트당 수량").fill("2");
  await form.getByRole("button", { name: "등록" }).click();
  await expect(page).toHaveURL(/\/bundles\/[0-9a-f-]{36}$/);

  const edit = page.getByRole("form", { name: "구성 묶음 정보" });
  await edit.getByRole("group", { name: "구성품 1" }).getByLabel("세트당 수량").fill("3");
  await edit.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText(`E2E-B${tag} 구성 묶음을 저장했습니다`)).toBeVisible();

  await page.goto(`/bundles?productId=${cable.id}`);
  await expect(page.getByRole("table", { name: "구성 묶음 목록" })).toContainText(
    `E2E 묶음 케이블 ${tag} ×3`,
  );
  await page.getByRole("link", { name: `E2E-B${tag}` }).click();
  await page.getByRole("button", { name: `E2E-B${tag} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  // 지우면 보던 조건의 목록으로 돌아간다.
  await expect(page).toHaveURL(new RegExp(`/bundles\\?productId=${cable.id}$`));
});
