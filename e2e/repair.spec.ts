import { expect, test } from "@playwright/test";
import { call, detail, headerStatus, pick } from "./helpers";
import { login } from "./login";

type Line = { quantityDelta: number; equipment?: { id: string; serialNo: string } };

// ⑰-1 스모크: 발주 없이 입고(API)로 UPS 1대를 받아 불량으로 판정한 뒤, S-46에서 S-66 수리 보내기 → S-49에서
// 수리 받기(다른 시리얼)로 원래 장비가 교체됨이 되는지 본다. 새 장비를 불량으로 판정하고 S-68 폐기 요청 →
// 승인하면 폐기로 끝나는지 본다. 재고 원장은 지울 수 없어 만든 데이터가 남는다.
test("S-66 수리 보내기·받기(다른 시리얼), S-68 폐기 요청·승인", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const serial = `E2E-RP-${tag}`;
  const newSerial = `E2E-RN-${tag}`;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

  await login(page);
  const me = await call(page, "GET", "/api/v1/user/me");
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2P${tag}`,
    name: `E2E 수리 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2PU${tag}`,
    productName: `E2E 수리 UPS ${tag}`,
    serialManaged: true,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 수리처 업체 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-PW${tag}`,
    warehouseName: `E2E 수리 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-P${tag}`,
    locationName: "E2E 수리 선반",
    locationType: "INTERNAL",
  });
  await call(page, "POST", "/api/v1/warehouse/location", {
    partnerId: supplier.id,
    locationCode: `E2E-RMA${tag}`,
    locationName: "E2E RMA",
    locationType: "REPAIR",
  });
  const received = await call(page, "POST", "/api/v1/inventory/unplanned-receipt", {
    businessDate: today,
    counterpartyPartnerId: supplier.id,
    reasonCode: "SAMPLE",
    reason: "E2E 수리",
    reviewerId: me.id,
    lines: [{ productId: ups.id, locationId: shelf.id, quantity: 1, serials: [serial] }],
  });
  const original = (received.transaction as { lines: Line[] }).lines[0]!.equipment!.id;
  const judge = (equipmentId: string) =>
    call(page, "POST", "/api/v1/inventory/inspection-result", {
      businessDate: today,
      lines: [
        {
          productId: ups.id,
          locationId: shelf.id,
          fromCondition: "INSPECTION",
          toCondition: "DEFECTIVE",
          quantity: 1,
          equipmentIds: [equipmentId],
        },
      ],
    });
  await judge(original);

  // S-46 → S-66 수리 보내기
  await page.goto(`/equipment/${original}`);
  await page.getByRole("link", { name: "수리 보내기" }).click();
  const out = page.getByRole("form", { name: "수리 보내기" });
  await pick(page, out, "수리처", `E2E-RMA${tag}`);
  await out.getByRole("button", { name: "수리 보내기" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(detail(page, "유형")).toHaveText("수리 출고");

  // S-49 → 수리 받기(다른 시리얼)
  await page.getByRole("link", { name: "수리 받기" }).click();
  const back = page.getByRole("form", { name: "수리 받기" });
  await pick(page, back, "받을 위치", `E2E-P${tag}`);
  await back.getByLabel(`${serial} 새 시리얼`).fill(newSerial);
  await back.getByRole("button", { name: "수리 받기" }).click();
  await expect(detail(page, "유형")).toHaveText("수리 입고");
  await expect(page.getByRole("table", { name: "원장 줄" })).toContainText(newSerial);
  await expect(page.getByRole("link", { name: /원래 처리 ST-/ })).toBeVisible();

  await page.goto(`/equipment/${original}`);
  await expect(headerStatus(page)).toHaveText("교체됨");

  // 새 장비를 불량으로 판정하고 S-68 폐기 요청 → 승인
  const created = await call(page, "GET", `/api/v1/equipment?serialNo=${newSerial}`);
  const newId = (created.items as { id: string }[])[0]!.id;
  await judge(newId);
  await page.goto(`/equipment/${newId}`);
  // 불량 장비의 주 동작은 수리 보내기라 폐기 요청은 처리 메뉴에 있다.
  await page.getByRole("button", { name: "처리", exact: true }).click();
  await page.getByRole("menuitem", { name: "폐기 요청" }).click();
  const disposal = page.getByRole("form", { name: "폐기 요청" });
  await disposal.getByRole("textbox", { name: "사유" }).fill("E2E 수리 불가");
  await pick(page, disposal, "승인자", String(me.name));
  await disposal.getByRole("button", { name: "폐기 요청" }).click();
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(headerStatus(page)).toHaveText("승인 대기");
  await expect(page.getByRole("button", { name: "처리 취소" })).toHaveCount(0);

  const reviews = await call(
    page,
    "GET",
    `/api/v1/admin/review?requestType=DISPOSAL&status=PENDING&size=200`,
  );
  const transactionId = page.url().split("/").pop();
  const review = (reviews.items as { id: string; target: { id: string } }[]).find(
    (r) => r.target.id === transactionId,
  )!;
  await call(page, "POST", `/api/v1/admin/review/${review.id}/approve`, {
    version: 0,
    reason: "E2E 승인",
  });
  await page.reload();
  await expect(headerStatus(page)).toHaveText("확정");
  await page.goto(`/equipment/${newId}`);
  await expect(headerStatus(page)).toHaveText("폐기");
});
