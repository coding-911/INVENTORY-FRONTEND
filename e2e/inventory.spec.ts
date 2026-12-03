import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

/** 화면 밖 준비 데이터(품목군·제품·창고·위치)는 API로 만든다. 로그인한 세션과 CSRF 토큰을 쓴다. */
async function post(page: Page, path: string, body: unknown): Promise<{ id: string }> {
  return page.evaluate(
    async ({ path, body }) => {
      const token = decodeURIComponent(
        document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? "",
      );
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(json)}`);
      return json.data;
    },
    { path, body },
  );
}

async function pick(page: Page, scope: ReturnType<Page["getByRole"]>, label: string, text: string) {
  await scope.getByRole("combobox", { name: label }).fill(text);
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .click();
}

// S-84 → S-43 → S-48·S-49 → S-45·S-46 → S-40 스모크. 기준일이 없으면 정하고, 시리얼 제품 2대를
// 초기 재고로 넣은 뒤 1대를 다른 위치로 옮긴다. 재고 원장은 지울 수 없어 만든 데이터가 남는다
// (코드는 매번 새로 만든다).
test("S-84 초기 재고부터 S-43 위치 옮기기·처리 이력·장비까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const itemCode = `E2E${tag}`;
  const serial = `E2E-SN-${tag}`;

  await login(page);
  const category = await post(page, "/api/v1/product/category", {
    code: `E2E${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  await post(page, "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
  });
  const warehouse = await post(page, "/api/v1/warehouse", {
    warehouseCode: `E2E-W${tag}`,
    warehouseName: `E2E 창고 ${tag}`,
  });
  for (const code of ["A", "B"]) {
    await post(page, "/api/v1/warehouse/location", {
      warehouseId: warehouse.id,
      locationCode: `E2E-${code}${tag}`,
      locationName: `E2E 선반 ${code}`,
      locationType: "INTERNAL",
    });
  }

  await page.getByRole("link", { name: "초기 재고" }).click();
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

  // S-49: 넣은 2대(시리얼 1대 + 미확인 1대)
  let lines = page.getByRole("table", { name: "원장 줄" });
  await expect(lines).toContainText(serial);
  await expect(lines).toContainText("미확인");

  await page.getByRole("link", { name: "재고", exact: true }).click();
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
  await expect(page.getByText("유형: 이동")).toBeVisible();

  // S-46: 옮긴 장비는 B 위치에 있고 이력이 두 줄이다. 처리 이력은 이 장비 조건으로 연다.
  await lines.getByRole("link", { name: serial }).first().click();
  await expect(page.getByText(`현재 위치: E2E-B${tag}`)).toBeVisible();
  await expect(page.getByRole("table", { name: "장비 이력" }).getByRole("row")).toHaveCount(3);
  await page.getByRole("link", { name: "처리 이력 보기" }).click();
  await expect(page.getByRole("table", { name: "처리 줄 목록" }).getByRole("row")).toHaveCount(4);

  // S-45: 시리얼 일부로 찾는다.
  await page.getByRole("link", { name: "장비", exact: true }).click();
  await page.getByRole("textbox", { name: "시리얼" }).fill(tag);
  await page.getByRole("button", { name: "검색" }).click();
  await expect(page.getByRole("table", { name: "장비 목록" })).toContainText(serial);

  // S-40: A에 1대, B에 1대
  await page.goto(`/stock?keyword=${itemCode}`);
  const stock = page.getByRole("table", { name: "재고 목록" });
  await expect(stock.getByRole("row").filter({ hasText: `E2E-A${tag}` })).toContainText("1");
  await expect(stock.getByRole("row").filter({ hasText: `E2E-B${tag}` })).toContainText("1");
});
