import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

/** 화면 밖 준비 데이터는 API로 만든다. 로그인한 세션과 CSRF 토큰을 쓴다. */
async function call(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown> & { id: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = decodeURIComponent(
        document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? "",
      );
      const res = await fetch(path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-XSRF-TOKEN": token,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(json)}`);
      return json.data;
    },
    { method, path, body },
  );
}

async function pick(page: Page, scope: ReturnType<Page["getByRole"]>, label: string, text: string) {
  await scope.getByRole("combobox", { name: label }).fill(text);
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .click();
}

const dayBefore = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

// ⑧ 스모크: S-34 → S-41 발주 입고 → S-44 검수 판정 → S-46 메모 수정 → S-85 기준일 전 납품 장비.
// 재고 원장·장비는 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다).
test("S-41 발주 입고부터 S-44 검수 판정·S-46 메모·S-85 기준일 전 납품 장비까지", async ({
  page,
}) => {
  const tag = Date.now().toString().slice(-8);
  const ups = `E2EU${tag}`;
  const cable = `E2EC${tag}`;
  const location = `E2E-R${tag}`;
  const serial = `E2E-RS-${tag}`;
  const documentNo = `E2E-PO-${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2R${tag}`,
    name: `E2E 입고 품목군 ${tag}`,
  });
  const upsProduct = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: ups,
    productName: `E2E UPS ${tag}`,
    serialManaged: true,
  });
  const cableProduct = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: cable,
    productName: `E2E 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 입고 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-RW${tag}`,
    warehouseName: `E2E 입고 창고 ${tag}`,
  });
  await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: location,
    locationName: "E2E 입고 선반",
    locationType: "INTERNAL",
  });
  const document = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo,
    documentDate: new Date().toISOString().slice(0, 10),
    lines: [
      { productId: cableProduct.id, quantity: 5, route: "WAREHOUSE" },
      { productId: upsProduct.id, quantity: 1, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${document.id}/confirm`, {
    version: document.version,
  });

  // S-34 → S-41: 케이블 3개(부분 입고)와 UPS 1대를 검수 대기로 받는다.
  await page.goto(`/trade-documents/${document.id}`);
  await page.getByRole("link", { name: `발주서 ${documentNo} 입고` }).click();
  const receipt = page.getByRole("form", { name: "발주 입고" });
  await pick(page, receipt, "모든 품목 위치", location);
  await receipt.getByRole("group", { name: "1번 품목" }).getByLabel("받은 수량").fill("3");
  const upsLine = receipt.getByRole("group", { name: "2번 품목" });
  await upsLine.getByLabel("받은 수량").fill("1");
  await upsLine.getByLabel("시리얼 (한 줄에 하나)").fill(serial);
  await receipt.getByRole("button", { name: "입고" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(page.getByText("유형: 입고")).toBeVisible();

  await page.goto(`/trade-documents/${document.id}`);
  const lines = page.getByRole("table", { name: "품목" });
  await expect(lines.getByRole("row").nth(1)).toContainText("2"); // 케이블 잔량 2
  await expect(page.getByRole("link", { name: `발주서 ${documentNo} 입고` })).toBeVisible();

  // S-44: UPS를 정상으로 판정한다.
  await page.goto("/stock/inspection");
  await page.getByRole("button", { name: `${ups} ${location} 판정` }).click();
  const dialog = page.getByRole("dialog");
  await pick(page, dialog, "판정할 장비", serial);
  await dialog.getByRole("button", { name: "판정" }).click();
  await expect(page.getByRole("link", { name: "처리 보기" })).toBeVisible();

  // S-46: 메모를 넣는다.
  await page.goto(`/equipment?serialNo=${serial}`);
  await page.getByRole("link", { name: serial }).click();
  await page.getByRole("button", { name: "시리얼·메모 수정" }).click();
  const edit = page.getByRole("dialog", { name: "시리얼·메모 수정" });
  await edit.getByLabel("메모").fill("E2E 외관 확인");
  await edit.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("메모: E2E 외관 확인")).toBeVisible();
  await expect(page.getByRole("table", { name: "장비 이력" })).toContainText("메모 수정");

  // S-85: 기준일 하루 전 납품한 장비를 넣는다. 기준일이 없으면 오늘로 정한다.
  let cutover = await call(page, "GET", "/api/v1/inventory/cutover");
  if (!cutover.cutoverDate) {
    cutover = await call(page, "PATCH", "/api/v1/inventory/cutover", {
      cutoverDate: new Date().toISOString().slice(0, 10),
      version: cutover.version ?? 0,
    });
  }
  await page.getByRole("link", { name: "기준일 전 납품 장비" }).click();
  const form = page.getByRole("form", { name: "기준일 전 납품 장비 등록" });
  const item = form.getByRole("group", { name: "1번 줄" });
  await pick(page, item, "제품", ups);
  await item.getByLabel("시리얼").fill(`E2E-OLD-${tag}`);
  await pick(page, item, "납품처", `E2E 고객 ${tag}`);
  await pick(page, item, "프로젝트", `E2E 입고 ${tag}`);
  await item.getByLabel("납품일").fill(dayBefore(String(cutover.cutoverDate)));
  await form.getByRole("button", { name: "등록" }).click();
  await expect(page.getByRole("link", { name: `E2E-OLD-${tag}` })).toBeVisible();
});
