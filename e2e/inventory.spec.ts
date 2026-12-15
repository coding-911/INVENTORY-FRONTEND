import { expect, test } from "@playwright/test";
import { call, detail, pick } from "./helpers";
import { login } from "./login";

// S-84 → S-43 → S-48·S-49 → S-45·S-46 → S-40 스모크. 기준일이 없으면 정하고, 시리얼 제품 2대를
// 초기 재고로 넣은 뒤 1대를 다른 위치로 옮긴다. 재고 원장은 지울 수 없어 만든 데이터가 남는다
// (코드는 매번 새로 만든다).
test("S-84 초기 재고부터 S-43 위치 옮기기·처리 이력·장비까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const itemCode = `E2E${tag}`;
  const serial = `E2E-SN-${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2E${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-W${tag}`,
    warehouseName: `E2E 창고 ${tag}`,
  });
  for (const code of ["A", "B"]) {
    await call(page, "POST", "/api/v1/warehouse/location", {
      warehouseId: warehouse.id,
      locationCode: `E2E-${code}${tag}`,
      locationName: `E2E 선반 ${code}`,
      locationType: "INTERNAL",
    });
  }

  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "관리", exact: true })
    .click();
  await page.getByRole("tab", { name: "초기 재고" }).click();
  const cutover = page.getByRole("region", { name: "기준일" });
  await expect(cutover).toContainText("기준일:");
  if ((await cutover.textContent())?.includes("정하지 않음")) {
    await cutover.getByRole("button", { name: "기준일 정하기" }).click();
    const dialog = page.getByRole("dialog", { name: "기준일 정하기" });
    await dialog.getByLabel("기준일").fill(new Date().toISOString().slice(0, 10));
    await dialog.getByRole("button", { name: "저장" }).click();
  }

  const opening = page.getByRole("form", { name: "초기 재고 넣기" });
  const line = opening.getByRole("group", { name: "1번 줄" });
  await pick(page, line, "제품", itemCode);
  await pick(page, line, "위치", `E2E-A${tag}`);
  await line.getByLabel("수량").fill("2");
  await line.getByLabel("시리얼 (한 줄에 하나)").fill(serial);
  await opening.getByRole("button", { name: "초기 재고 넣기" }).click();
  // 넣기 전에 줄 수·수량 합계를 확인하고, 넣은 뒤에는 화면에 남아 넣은 목록에 보인다(MS1).
  const confirm = page.getByRole("dialog", { name: "초기 재고 넣기" });
  await expect(confirm).toContainText("1줄, 수량 합계 2개를");
  await confirm.getByRole("button", { name: "넣기" }).click();
  const done = page.getByRole("alert").filter({ hasText: "초기 재고를 넣었습니다" });
  await expect(done).toBeVisible();
  await expect(page.getByRole("table", { name: "넣은 초기 재고" })).toContainText(itemCode);
  // 링크는 넣던 줄을 잃지 않게 새 탭으로 열린다. 여기서는 같은 탭에서 이어 본다.
  await page.goto((await done.getByRole("link").getAttribute("href"))!);

  // S-49: 넣은 2대(시리얼 1대 + 미확인 1대)
  let lines = page.getByRole("table", { name: "원장 줄" });
  await expect(lines).toContainText(serial);
  await expect(lines).toContainText("미확인");

  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "재고", exact: true })
    .click();
  await page.getByRole("link", { name: "위치 옮기기" }).click();
  const transfer = page.getByRole("group", { name: "1번 줄" });
  await pick(page, transfer, "제품", itemCode);
  await pick(page, transfer, "출발 위치", `E2E-A${tag}`);
  await pick(page, transfer, "도착 위치", `E2E-B${tag}`);
  await pick(page, transfer, "옮길 장비", serial);
  await page.getByRole("button", { name: "옮기기" }).click();

  lines = page.getByRole("table", { name: "원장 줄" });
  await expect(lines).toContainText("−1");
  await expect(lines).toContainText("+1");
  await expect(detail(page, "유형")).toHaveText("이동");

  // S-46: 옮긴 장비는 B 위치에 있고 이력이 두 줄이다. 처리 이력은 이 장비 조건으로 연다.
  await lines.getByRole("link", { name: serial }).first().click();
  await expect(detail(page, "현재 위치")).toContainText(`E2E-B${tag}`);
  await expect(page.getByRole("table", { name: "장비 이력" }).getByRole("row")).toHaveCount(3);
  await page.getByRole("link", { name: "처리 이력 보기" }).click();
  await expect(page.getByRole("table", { name: "처리 줄 목록" }).getByRole("row")).toHaveCount(4);

  // S-45: 시리얼 일부로 찾는다.
  await page
    .getByRole("list", { name: "메뉴", exact: true })
    .getByRole("link", { name: "재고", exact: true })
    .click();
  await page.getByRole("tab", { name: "장비" }).click();
  await page.getByRole("textbox", { name: "시리얼" }).fill(tag);
  await page.getByRole("button", { name: "검색" }).click();
  await expect(page.getByRole("table", { name: "장비 목록" })).toContainText(serial);

  // S-40: A에 1대, B에 1대
  await page.goto(`/stock?keyword=${itemCode}`);
  const stock = page.getByRole("table", { name: "재고 목록" });
  await expect(stock.getByRole("row").filter({ hasText: `E2E-A${tag}` })).toContainText("1");
  await expect(stock.getByRole("row").filter({ hasText: `E2E-B${tag}` })).toContainText("1");
});
