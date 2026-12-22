import { expect, test } from "@playwright/test";
import { call, detail, headerStatus, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑮-1 스모크: 발주 입고(API)로 케이블 5개를 넣고, S-31에서 S-51 배정하기로 3개를 배정한 뒤 S-50 상세에서
// 수량을 2로 바꾸고, 1개를 다른 프로젝트로 옮기고, 남은 것을 푼다. 배정·원장은 지울 수 없어 남는다(코드는 매번
// 새로).
test("S-51 배정하기 → S-50 수량 바꾸기·옮기기·해제", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const cable = `E2EA${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2A${tag}`,
    name: `E2E 배정 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: cable,
    productName: `E2E 배정 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 배정 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 배정 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const first = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 배정 A ${tag}`,
    customerId: customer.id,
  });
  const second = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 배정 B ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-AW${tag}`,
    warehouseName: `E2E 배정 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-A${tag}`,
    locationName: "E2E 배정 선반",
    locationType: "INTERNAL",
  });
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: first.id,
    partnerId: supplier.id,
    documentNo: `E2E-APO-${tag}`,
    documentDate: today,
    lines: [{ productId: product.id, quantity: 5, route: "WAREHOUSE" }],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [line] = purchase.lines as [Line];
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: line.id, locationId: shelf.id, quantity: 5, stockCondition: "AVAILABLE" },
    ],
  });

  // S-31 → S-51: 자사 재고 5개 중 3개를 배정한다.
  await page.goto(`/projects/${first.id}`);
  await page.getByRole("link", { name: `E2E 배정 A ${tag} 배정하기` }).click();
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
    new RegExp(`E2E 배정 A ${tag}`),
  );
  await pick(page, page.locator("body"), "제품", cable);
  const owners = page.getByRole("table", { name: "소유별 배정 가능 수량" });
  await expect(owners.getByLabel("자사 고르기")).toBeChecked();
  await expect(owners).toContainText("자사");
  await page.getByRole("textbox", { name: "수량", exact: true }).fill("3");
  await page.getByRole("button", { name: "배정" }).click();
  await expect(page).toHaveURL(/\/allocations\/[0-9a-f-]{36}$/);
  await expect(detail(page, "남은 수량")).toHaveText("3 EA");
  // 배정 상세가 결과와 이어서 할 일을 보인다.
  await expect(page.getByRole("link", { name: "같은 프로젝트에 더 배정" })).toBeVisible();

  // 수량 3 → 2
  await page.getByRole("button", { name: /배정 수량 바꾸기/ }).click();
  const change = page.getByRole("dialog");
  await change.getByLabel("배정 수량").fill("2");
  await change.getByLabel("사유").fill("E2E 줄임");
  await change.getByRole("button", { name: "저장" }).click();
  await expect(change).toBeHidden();
  await expect(detail(page, "남은 수량")).toHaveText("2 EA");
  await expect(page.getByRole("table", { name: "배정 이력" })).toContainText("E2E 줄임");

  // 1개를 B 프로젝트로 옮긴다.
  await page.getByRole("button", { name: /배정 옮기기/ }).click();
  const move = page.getByRole("dialog");
  await pick(page, move, "옮길 프로젝트", `E2E 배정 B ${tag}`);
  await move.getByLabel("옮길 수량").fill("1");
  await move.getByRole("button", { name: "옮기기" }).click();
  await expect(
    page.getByText(`E2E 배정 B ${tag}에 1개를 옮겼습니다.`, { exact: false }),
  ).toBeVisible();
  await expect(detail(page, "남은 수량")).toHaveText("1 EA");
  // 옮김 이력은 옮긴 배정으로 가는 링크를 단다.
  await expect(
    page
      .getByRole("table", { name: "배정 이력" })
      .getByRole("link", { name: new RegExp(`E2E 배정 B ${tag}`) }),
  ).toBeVisible();

  // 남은 1개를 푼다.
  await page.getByRole("button", { name: /배정 해제/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "해제" }).click();
  await expect(headerStatus(page)).toHaveText("해제");

  // B 프로젝트에는 옮긴 1개가 활성으로 남는다.
  await page.goto(`/projects/${second.id}`);
  await expect(page.getByRole("table", { name: "제품별 배정" })).toContainText(cable);
  await page.goto(`/allocations?productId=${product.id}&status=ACTIVE&status=RELEASED`);
  await expect(page.getByRole("table", { name: "배정 목록" }).getByRole("row")).toHaveCount(3);
});
