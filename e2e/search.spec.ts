import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// 어디서든 검색 스모크: Ctrl+K → 새로 만든 제품의 Item Code를 치고 바로 Enter(스캐너처럼) → 제품 상세 → 이름 일부로 찾아
// "모두 보기" → 같은 조건의 거래처 목록. 코드·이름은 매번 새로 만든다.
test("어디서든 검색으로 상세와 목록 열기", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const itemCode = `E2S${tag}`;
  const partnerName = `E2E 검색 업체 ${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2S${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E UPS ${tag}`,
    serialManaged: false,
  });
  for (const no of [1, 2, 3, 4]) {
    await call(page, "POST", "/api/v1/partner", {
      partnerName: `${partnerName}-${no}`,
      roles: ["SUPPLIER"],
    });
  }

  const search = page.getByRole("combobox", { name: "어디서든 검색" });
  await page.keyboard.press("Control+K");
  await expect(search).toBeFocused();
  await page.keyboard.type(itemCode.toLowerCase());
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/products/${product.id}$`));
  await expect(search).toHaveValue("");

  await search.fill(partnerName);
  await expect(page.getByRole("option", { name: partnerName })).toHaveCount(3);
  await page.getByRole("option", { name: "거래처에서 4건 모두 보기" }).click();
  await expect(page).toHaveURL(/\/partners\?keyword=/);
  const table = page.getByRole("table", { name: "거래처 목록" });
  await expect(table.getByRole("link", { name: partnerName })).toHaveCount(4);
});
