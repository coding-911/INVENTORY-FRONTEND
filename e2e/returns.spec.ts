import { expect, test } from "@playwright/test";
import { call, detail, pick, entryLine } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ⑰-2 스모크: 발주 입고·출고(API)로 케이블 3개와 UPS 1대를 납품한 뒤, S-62 회차에서 S-64 고객 반품(케이블 1),
// S-46에서 S-67 교체해 주기(UPS → 예비 UPS)와 그 처리 취소, S-33 발주 문서에서 S-65 공급사 반품(교환 요청)을
// 한다. 재고 원장은 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다).
test("S-64 고객 반품, S-67 교체해 주기·취소, S-65 공급사 반품", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const location = `E2E-RT${tag}`;
  const serial = `E2E-RT-${tag}`;
  const spare = `E2E-RS-${tag}`;
  const purchaseNo = `E2E-RPO-${tag}`;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2R${tag}`,
    name: `E2E 반품 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2RU${tag}`,
    productName: `E2E 반품 UPS ${tag}`,
    serialManaged: true,
  });
  const cable = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2RC${tag}`,
    productName: `E2E 반품 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 반품 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 반품 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 반품 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-RW${tag}`,
    warehouseName: `E2E 반품 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: location,
    locationName: "E2E 반품 선반",
    locationType: "INTERNAL",
  });

  // 준비: 케이블 5개·UPS 2대를 정상으로 받고, 케이블 3개·UPS 1대를 출고한다.
  const purchase = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo: purchaseNo,
    documentDate: today,
    lines: [
      { productId: cable.id, quantity: 5, route: "WAREHOUSE" },
      { productId: ups.id, quantity: 2, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${purchase.id}/confirm`, {
    version: purchase.version,
  });
  const [pCable, pUps] = purchase.lines as [Line, Line];
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: purchase.id,
    lines: [
      { tradeLineId: pCable.id, locationId: shelf.id, quantity: 5, stockCondition: "AVAILABLE" },
      {
        tradeLineId: pUps.id,
        locationId: shelf.id,
        quantity: 2,
        stockCondition: "AVAILABLE",
        serials: [{ serialNo: serial }, { serialNo: spare }],
      },
    ],
  });
  const sales = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "SALES",
    projectId: project.id,
    partnerId: customer.id,
    documentNo: `E2E-RSO-${tag}`,
    documentDate: today,
    lines: [
      { productId: cable.id, quantity: 3, route: "WAREHOUSE" },
      { productId: ups.id, quantity: 1, route: "WAREHOUSE" },
    ],
  });
  await call(page, "POST", `/api/v1/project/trade-document/${sales.id}/confirm`, {
    version: sales.version,
  });
  const [sCable, sUps] = sales.lines as [Line, Line];
  const upsList = await call(page, "GET", `/api/v1/equipment?serialNo=${serial}`);
  const original = (upsList.items as { id: string }[])[0]!.id;
  const issued = await call(page, "POST", "/api/v1/delivery/issue", {
    businessDate: today,
    tradeDocumentId: sales.id,
    place: "E2E 현장",
    lines: [
      { tradeLineId: sCable.id, locationId: shelf.id, quantity: 3 },
      { tradeLineId: sUps.id, locationId: shelf.id, quantity: 1, equipmentIds: [original] },
    ],
  });
  const delivery = issued.delivery as { id: string; deliveryNo: string };

  // S-62 → S-64: 케이블 1개를 반품 받는다.
  await page.goto(`/deliveries/${delivery.id}`);
  await page.getByRole("link", { name: `납품 ${delivery.deliveryNo} 반품 받기` }).click();
  const back = page.getByRole("form", { name: "고객 반품 받기" });
  await pick(page, back, "받을 위치", location);
  await back.getByLabel("반품 사유").fill("E2E 남는 수량");
  await back.getByLabel("1번 품목 반품 수량").fill("1");
  await back.getByRole("button", { name: "반품 받기" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(detail(page, "유형")).toHaveText("고객 반품 입고");
  await page.goto(`/deliveries/${delivery.id}`);
  await expect(page.getByRole("table", { name: "반품 기록" })).toContainText("E2E 남는 수량");

  // S-46 → S-67: 납품한 UPS를 예비 UPS로 바꿔 준다.
  await page.goto(`/equipment/${original}`);
  await page.getByRole("button", { name: "처리", exact: true }).click();
  await page.getByRole("menuitem", { name: "교체해 주기" }).click();
  const exchange = page.getByRole("form", { name: "교체해 주기" });
  const item = exchange.getByRole("group", { name: "1번 교체" });
  await expect(item.getByRole("combobox", { name: "회수 장비 (시리얼)" })).toHaveValue(serial);
  await pick(page, item, "받을 위치", location);
  await pick(page, item, "대체 장비 (시리얼)", spare);
  await exchange.getByLabel("교체 사유").fill("E2E 초기 불량");
  await exchange.getByRole("button", { name: "교체하기" }).click();
  await expect(detail(page, "유형")).toHaveText("교체");
  await expect(page.getByRole("table", { name: "원장 줄" })).toContainText(spare);

  // S-49: 교체를 묶음 전체로 취소한다.
  await page.getByRole("button", { name: "처리 취소" }).click();
  const dialog = page.getByRole("dialog", { name: "처리 취소" });
  await expect(dialog).toContainText("교체는 묶음 전체만 취소합니다");
  await dialog.getByLabel("취소 사유").fill("E2E 교체 취소");
  await dialog.getByRole("button", { name: "처리 취소" }).click();
  await expect(detail(page, "유형")).toHaveText("처리 취소");
  await page.goto(`/equipment?serialNo=${serial}`);
  await expect(page.getByRole("row", { name: new RegExp(serial) })).toContainText("납품");

  // S-33 → S-65: 남은 정상 케이블 1개를 교환 요청으로 돌려보낸다.
  await page.goto(`/trade-documents/${purchase.id}`);
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "공급사 반품" }).click();
  const send = page.getByRole("form", { name: "공급사 반품" });
  await expect(send).toContainText(`E2E 반품 공급사 ${tag}`);
  const line = entryLine(send, "1번 줄");
  await line.getByRole("combobox", { name: "품목" }).click();
  await page.getByRole("option", { name: /1번 · E2RC/ }).click();
  await pick(page, line, "보낼 위치", location);
  await send.getByLabel("반품 사유").fill("E2E 불량 교환");
  await send.getByRole("button", { name: "공급사에 반품" }).click();
  await expect(detail(page, "유형")).toHaveText("공급사 반품 출고");
  await expect(detail(page, "사유")).toContainText("교환 요청");
});
