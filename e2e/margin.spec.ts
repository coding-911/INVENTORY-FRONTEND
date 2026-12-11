import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

type Line = { id: string };

// ㉓ 스모크: 발주 2개 @700, 매출 2개 @1,000이면 예정 마진 600(30.0%). 입고 뒤 1개를 출고하면 실제는 매출 1,000,
// 원가 700(이동평균), 마진 300. 프로젝트 상세(S-31)의 금액·마진 칸에서 본다. 코드·이름은 매번 새로 만든다.
test("S-31 프로젝트 금액·마진", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const code = `E2M${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code,
    name: `E2E 마진 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: code,
    productName: `E2E 마진 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 마진 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 마진 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 마진 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-MW${tag}`,
    warehouseName: `E2E 마진 창고 ${tag}`,
  });
  const shelf = await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: `E2E-M${tag}`,
    locationName: "E2E 마진 선반",
    locationType: "INTERNAL",
  });

  async function document(tradeType: string, partnerId: string, no: string, price: string) {
    const doc = await call(page, "POST", "/api/v1/project/trade-document", {
      tradeType,
      projectId: project.id,
      partnerId,
      documentNo: no,
      documentDate: today,
      lines: [{ productId: product.id, quantity: 2, route: "WAREHOUSE" }],
    });
    await call(page, "POST", `/api/v1/project/trade-document/${doc.id}/confirm`, {
      version: doc.version,
    });
    const [line] = doc.lines as [Line];
    await call(page, "PATCH", `/api/v1/cost/trade-document/${doc.id}/line-price`, {
      lines: [{ tradeLineId: line.id, unitPrice: price }],
    });
    return { id: doc.id, line };
  }

  const po = await document("PURCHASE", supplier.id, `PO-M${tag}`, "700");
  const so = await document("SALES", customer.id, `SO-M${tag}`, "1000");
  await call(page, "POST", "/api/v1/delivery/receipt", {
    businessDate: today,
    tradeDocumentId: po.id,
    lines: [
      { tradeLineId: po.line.id, locationId: shelf.id, quantity: 2, stockCondition: "AVAILABLE" },
    ],
  });
  await call(page, "POST", "/api/v1/delivery/issue", {
    businessDate: today,
    tradeDocumentId: so.id,
    place: "E2E 현장",
    lines: [{ tradeLineId: so.line.id, locationId: shelf.id, quantity: 1 }],
  });

  await page.goto(`/projects/${project.id}`);
  const section = page.getByRole("region", { name: "금액·마진" });
  const summary = section.getByRole("table", { name: "마진 합계" });
  await expect(summary.getByRole("row", { name: /^매출/ })).toContainText("2,000원1,000원");
  await expect(summary.getByRole("row", { name: /^원가 1/ })).toContainText("1,400원700원");
  await expect(summary.getByRole("row", { name: /^마진율/ })).toContainText("30.0%30.0%");
  await expect(section.getByRole("alert")).toHaveCount(0);
  await expect(summary.getByRole("row", { name: /^원가 모름/ })).toHaveCount(0);

  const row = section
    .getByRole("table", { name: "제품별 마진" })
    .getByRole("row", { name: new RegExp(code) });
  await expect(row).toContainText("출고 때 이동평균");
  await expect(row).toContainText("300원");

  await section.getByRole("button", { name: `${code} 문서 품목` }).click();
  const lines = section.getByRole("table", { name: `${code} 문서 품목` });
  await expect(lines.getByRole("link", { name: `SO-M${tag}` })).toBeVisible();
  await expect(lines.getByRole("link", { name: `PO-M${tag}` })).toBeVisible();
});
