import { expect, test } from "@playwright/test";
import { call, pick } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑯-2 스모크: S-24에서 구성 묶음을 만들고 고친 뒤 지운다. 다른 묶음으로 S-63 세트 출고를 하고, 구성품을 덜 보낸
// 회차가 S-62에 "구성품 부족"으로 보이는지 본다. 묶음을 사용 중지하고 구성을 바꾼 뒤에도 납품 때 구성으로 정정한다.
// 재고 원장·납품은 지울 수 없어 만든 데이터가 남는다.
test("S-23·S-24 구성 묶음 만들기·수정·삭제", async ({ page }) => {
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
  await page.getByRole("link", { name: "묶음 만들기" }).click();
  const form = page.getByRole("form", { name: "구성 묶음 만들기" });
  await form.getByLabel("묶음 코드").fill(`E2E-B${tag}`);
  await form.getByLabel("묶음명").fill(`E2E 묶음 ${tag}`);
  await form.getByRole("button", { name: "구성품 더하기" }).click();
  await pick(page, form.getByRole("group", { name: "구성품 1" }), "제품", `E2EB${tag}`);
  await form.getByRole("group", { name: "구성품 1" }).getByLabel("세트당 수량").fill("2");
  await form.getByRole("button", { name: "만들기" }).click();
  await expect(page).toHaveURL(/\/bundles\/[0-9a-f-]{36}$/);

  const edit = page.getByRole("form", { name: "구성 묶음 정보" });
  await edit.getByRole("group", { name: "구성품 1" }).getByLabel("세트당 수량").fill("3");
  await edit.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("저장했습니다.")).toBeVisible();

  await page.goto(`/bundles?productId=${cable.id}`);
  await expect(page.getByRole("table", { name: "구성 묶음 목록" })).toContainText(
    `E2E 묶음 케이블 ${tag} ×3`,
  );
  await page.getByRole("link", { name: `E2E-B${tag}` }).click();
  await page.getByRole("button", { name: `E2E-B${tag} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/bundles$/);
});

test("S-63 세트 출고, S-62 구성품 부족 표시, 묶음이 바뀐 뒤 정정", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const location = `E2E-BL${tag}`;
  const salesNo = `E2E-BSO-${tag}`;
  const today = new Date().toISOString().slice(0, 10);

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2S${tag}`,
    name: `E2E 세트 품목군 ${tag}`,
  });
  const product = (code: string, name: string) =>
    call(page, "POST", "/api/v1/product", {
      categoryId: category.id,
      itemCode: code,
      productName: name,
      serialManaged: false,
    });
  const cable = await product(`E2SC${tag}`, `E2E 세트 케이블 ${tag}`);
  const battery = await product(`E2SB${tag}`, `E2E 세트 배터리 ${tag}`);
  const bundle = await call(page, "POST", "/api/v1/product/bundle", {
    bundleCode: `E2E-S${tag}`,
    bundleName: `E2E 세트 ${tag}`,
    components: [
      { productId: cable.id, quantityPerSet: 2 },
      { productId: battery.id, quantityPerSet: 1 },
    ],
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 세트 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 세트 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 세트 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-BW${tag}`,
    warehouseName: `E2E 세트 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: location,
    locationName: "E2E 세트 선반",
    locationType: "INTERNAL",
  });

  // 준비 재고: 케이블 4개·배터리 2개.
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: `E2E-BPO-${tag}`,
    documentDate: today,
    lines: [
      { productId: cable.id, quantity: 4, route: "WAREHOUSE" },
      { productId: battery.id, quantity: 2, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [cableLine, batteryLine] = purchase.lines as [Line, Line];
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: cableLine.id, locationId: shelf.id, quantity: 4, stockCondition: "AVAILABLE" },
      {
        tradeLineId: batteryLine.id,
        locationId: shelf.id,
        quantity: 2,
        stockCondition: "AVAILABLE",
      },
    ],
  });
  const sales = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "SALES",
    projectId: project.id,
    partnerId: customer.id,
    documentNo: salesNo,
    documentDate: today,
    lines: [
      { productId: cable.id, quantity: 4, route: "WAREHOUSE" },
      { productId: battery.id, quantity: 2, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${sales.id}/confirm`, {
    version: sales.version,
  });

  // 2세트를 고르면 케이블 4·배터리 2가 채워진다. 배터리를 1개만 보내 구성품 부족이 된다.
  await page.goto(`/stock/bundle-issue?documentId=${sales.id}`);
  await pick(page, page.locator("main"), "구성 묶음", `E2E-S${tag}`);
  await page.getByLabel("세트 수").fill("2");
  const issue = page.getByRole("form", { name: "창고 출고" });
  await expect(
    issue.getByRole("group", { name: "1번 품목" }).getByLabel("내보낼 수량"),
  ).toHaveValue("4");
  await issue.getByRole("group", { name: "2번 품목" }).getByLabel("내보낼 수량").fill("1");
  await expect(page.getByText(/\(1 부족\)/)).toBeVisible();
  await pick(page, issue, "모든 품목 위치", location);
  await issue.getByRole("button", { name: "출고" }).click();
  await expect(page.getByText(/납품 DL-\d{8}-\d{6}을\(를\) 만들었습니다/)).toBeVisible();

  await page.goto(`/deliveries?salesDocumentId=${sales.id}`);
  const row = page.getByRole("table", { name: "납품 회차 목록" }).getByRole("row").nth(1);
  await expect(row).toContainText(`묶음 E2E-S${tag} ×2`);
  await expect(row).toContainText("구성품 부족");

  // 납품에 쓴 묶음은 지울 수 없다.
  await page.goto(`/bundles/${bundle.id}`);
  await expect(page.getByText("납품 기록 있음")).toBeVisible();
  await expect(page.getByRole("button", { name: `E2E-S${tag} 삭제` })).toHaveCount(0);

  // 납품 뒤 배터리를 묶음에서 빼고 사용 중지해도, 정정은 납품 때 구성(배터리 포함)으로 연다.
  const current = await call(page, "GET", `/api/v1/product/bundle/${bundle.id}`);
  await call(page, "PATCH", `/api/v1/product/bundle/${bundle.id}`, {
    version: current.version,
    isActive: false,
    components: [{ productId: cable.id, quantityPerSet: 2 }],
  });
  const deliveries = await call(page, "GET", `/api/v1/delivery?salesDocumentId=${sales.id}`);
  const [delivery] = deliveries.items as { transactionId: string }[];
  await page.goto(`/stock/transactions/${delivery!.transactionId}/correction`);
  const correction = page.getByRole("form", { name: "창고 출고 정정" });
  await expect(correction.getByText(`E2E 세트 배터리 ${tag}: 1 / 2 (1 부족)`)).toBeVisible();
  await correction.getByRole("group", { name: "2번 품목" }).getByLabel("내보낼 수량").fill("2");
  await correction.getByLabel(/정정 사유/).fill("배터리 1개 더 보냄");
  await correction.getByRole("button", { name: "정정" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(page).not.toHaveURL(new RegExp(delivery!.transactionId));
});
