import { expect, test } from "@playwright/test";
import { call, detail } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑮-2 스모크: 확정 발주(창고 경유 10개)에 S-51에서 예정 배정 4개를 걸고, 발주 입고(API) 3개로 3개가 보유 배정으로
// 바뀐 것을 S-50 출처별 합계로 본 뒤, S-34에서 잔량을 마감해 남은 예정 배정 1개가 풀린 것을 대화상자로 본다.
// 배정·원장은 지울 수 없어 남는다(코드는 매번 새로).
test("S-51 발주 예정 배정 → 입고 전환 → S-34 잔량 마감으로 해제", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const cable = `E2EP${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2P${tag}`,
    name: `E2E 예정 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: cable,
    productName: `E2E 예정 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 예정 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 예정 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 예정 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-PW${tag}`,
    warehouseName: `E2E 예정 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-P${tag}`,
    locationName: "E2E 예정 선반",
    locationType: "INTERNAL",
  });
  const documentNo = `E2E-PPO-${tag}`;
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 10, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [line] = purchase.lines as [Line];

  // S-51: 받을 발주 10개 중 4개를 예정 배정한다.
  await page.goto(`/allocations/new?projectId=${project.id}&productId=${product.id}`);
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
    new RegExp(`E2E 예정 ${tag}`),
  );
  await page.getByRole("radio", { name: "발주 예정으로" }).click();
  const lines = page.getByRole("table", { name: "예정 배정할 수 있는 발주 품목" });
  await expect(lines.getByLabel(`${documentNo} · 1번 고르기`)).toBeChecked();
  await expect(lines).toContainText(`E2E 예정 공급사 ${tag}`);
  await page.getByRole("textbox", { name: "수량", exact: true }).fill("4");
  await page.getByRole("button", { name: "배정" }).click();
  await expect(page).toHaveURL(/\/allocations\/[0-9a-f-]{36}$/);
  await expect(detail(page, "출처")).toHaveText(`발주 예정 (${documentNo} · 1번)`);
  await expect(detail(page, "남은 수량")).toHaveText("4 EA");

  // 정상으로 3개를 받으면 먼저 만든 예정 배정부터 3개가 보유 배정으로 바뀐다.
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: line.id, locationId: shelf.id, quantity: 3, stockCondition: "AVAILABLE" },
    ],
  });
  await page.goto(`/allocations?productId=${product.id}`);
  await expect(page.getByLabel("출처별 배정 중 수량")).toHaveText(
    "배정 중인 남은 수량: 보유 재고 3 · 검수 대기 0 · 발주 예정 1",
  );
  await expect(
    page
      .getByRole("table", { name: "배정 목록" })
      .getByRole("link", { name: `${documentNo} · 1번` }),
  ).toHaveCount(2);

  // S-34: 남은 7개를 마감하면 남은 예정 배정 1개가 풀린다.
  await page.goto(`/trade-documents/${purchase.id}`);
  await page.getByRole("button", { name: /1번 품목 잔량 마감$/ }).click();
  const close = page.getByRole("dialog");
  await close.getByLabel("사유").fill("E2E 더 받지 않음");
  await close.getByRole("button", { name: "마감" }).click();
  const released = page.getByRole("dialog", { name: "풀린 예정 배정" });
  await expect(released.getByRole("table", { name: "풀린 배정" })).toContainText(cable);
  await expect(released.getByRole("link", { name: new RegExp(`E2E 예정 ${tag}`) })).toBeVisible();
  await released.getByRole("button", { name: "닫기" }).click();

  await page.goto(`/allocations?productId=${product.id}`);
  await expect(page.getByLabel("출처별 배정 중 수량")).toHaveText(
    "배정 중인 남은 수량: 보유 재고 3 · 검수 대기 0 · 발주 예정 0",
  );
});
