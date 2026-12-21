import { expect, test } from "@playwright/test";
import { call, detail, pick, entryLine } from "./helpers";
import { login } from "./login";

// ⑪ 스모크: 바로가기 입고 → S-42 발주 없이 입고(승인자 = 나) → S-49 처리 상세 → S-03 알림의 승인·확인 줄 → S-90 대기함에서
// 확인.
// 재고 원장은 지울 수 없어 만든 데이터가 남는다(코드는 매번 새로 만든다). 반려 알림은 승인 종류(⑫ 실사
// 차이 등)가 생긴 뒤 더한다.
test("S-42 발주 없이 입고를 S-90에서 확인한다", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const itemCode = `E2EN${tag}`;
  const location = `E2E-N${tag}`;
  const documentNo = `E2E-NPO-${tag}`;
  const supplierName = `E2E 무발주 공급사 ${tag}`;
  const reason = `E2E 샘플 도착 ${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2N${tag}`,
    name: `E2E 무발주 품목군 ${tag}`,
  });
  const product = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E 무발주 케이블 ${tag}`,
    serialManaged: false,
  });
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: supplierName,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 무발주 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 무발주 ${tag}`,
    customerId: customer.id,
  });
  const warehouse = await call(page, "POST", "/api/v1/warehouse", {
    warehouseCode: `E2E-NW${tag}`,
    warehouseName: `E2E 무발주 창고 ${tag}`,
  });
  await call(page, "POST", "/api/v1/warehouse/location", {
    warehouseId: warehouse.id,
    locationCode: location,
    locationName: "E2E 무발주 선반",
    locationType: "INTERNAL",
  });
  // 관련 발주는 확정 전(작성 중) 문서도 고를 수 있다.
  const document = await call(page, "POST", "/api/v1/project/trade-document", {
    tradeType: "PURCHASE",
    projectId: project.id,
    partnerId: supplier.id,
    documentNo,
    documentDate: new Date().toISOString().slice(0, 10),
    lines: [{ productId: product.id, quantity: 5, route: "WAREHOUSE" }],
  });

  // 입고 → 발주 없이 입고(S-42): 케이블 2개를 검수 대기로 넣는다.
  await page
    .getByRole("list", { name: "바로가기" })
    .getByRole("link", { name: "입고", exact: true })
    .click();
  await page.getByRole("tab", { name: "발주 없이 입고" }).click();
  const form = page.getByRole("form", { name: "발주 없이 입고" });
  await pick(page, form, "거래처", supplierName);
  await pick(page, form, "관련 발주 (선택, 문서번호로 찾기)", documentNo);
  await form.getByRole("combobox", { name: "사유 구분" }).click();
  await page.getByRole("option", { name: "샘플" }).click();
  await form.getByRole("textbox", { name: "사유" }).fill(reason);
  const line = entryLine(form, "1번 줄");
  await pick(page, line, "제품", itemCode);
  await pick(page, line, "위치", location);
  await line.getByLabel("수량").fill("2");
  // 승인자는 본인도 고를 수 있다(admin은 APPROVE가 있다).
  await form.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)$/ }).click();
  await form.getByRole("button", { name: "입고" }).click();

  // S-49: 검수 대기로 들어가고 관련 발주로 이어진다.
  await expect(page).toHaveURL(/\/stock\/transactions\/[0-9a-f-]{36}$/);
  await expect(detail(page, "유형")).toHaveText("발주 없이 입고");
  await expect(detail(page, "거래처")).toHaveText(`${supplierName}`);
  await expect(page.getByRole("link", { name: `관련 발주 ${documentNo}` })).toHaveAttribute(
    "href",
    `/trade-documents/${document.id}`,
  );
  await expect(page.getByRole("table", { name: "원장 줄" })).toContainText("검수 대기");

  // S-03: 요청 알림은 목록에서 빠지고 맨 위 "처리할 승인·확인 N건" 한 줄로 묶이며, 누르면 대기함으로 간다.
  await page.getByRole("button", { name: /^알림/ }).click();
  const notes = page.getByRole("region", { name: "알림 목록" });
  await expect(notes.getByText(/확인 요청이 왔습니다/)).toHaveCount(0);
  await notes.getByRole("button", { name: /처리할 승인·확인 \d+건/ }).click();
  await expect(page).toHaveURL(/\/admin\/review$/);

  // S-90: 사후 확인 대기열에서 "나에게 온 요청만"으로 찾아 확인한다.
  // 메뉴 링크 이름에 대기 건수가 붙는다("승인·확인 대기함, 처리할 요청 3건", APPROVE가 없으면 "내 요청, 대기 2건").
  await page
    .getByRole("navigation", { name: "주 메뉴" })
    .getByRole("link", { name: /^(승인·확인 대기함|내 요청)(, (처리할 요청|대기) \d+건)?$/ })
    .click();
  // 기본 보기는 승인 요청이라 발주 없이 입고(사후 확인)는 "사후 확인" 보기에 있다.
  const confirmView = page.getByRole("group", { name: "보기" }).getByRole("button", {
    name: /^사후 확인/,
  });
  await confirmView.click();
  await expect(page).toHaveURL(/view=confirm/);
  // 주소가 먼저 바뀌고 화면은 뒤따라 그려지므로, 보기가 바뀐 화면에서 다음 조건을 누른다.
  await expect(confirmView).toHaveAttribute("aria-pressed", "true");
  // 체크 상태는 주소에서 오므로 check() 대신 누르고 기다린다.
  await page.getByLabel("나에게 온 요청만").click();
  await expect(page.getByLabel("나에게 온 요청만")).toBeChecked();
  await expect(page).toHaveURL(/assignedToMe=true/);
  // 대기열은 오래된 요청부터라 방금 낸 요청은 마지막 쪽에 있다. 최근 요청부터로 바꿔 찾는다.
  await page.getByRole("combobox", { name: "순서" }).click();
  await page.getByRole("option", { name: "최근 요청부터" }).click();
  await expect(page.getByRole("combobox", { name: "순서" })).toHaveText("최근 요청부터");
  // 고른 보기·필터·순서가 함께 남는다.
  await expect(page).toHaveURL(/view=confirm/);
  await expect(page).toHaveURL(/assignedToMe=true/);
  await expect(page).toHaveURL(/sort=requestedAt(%2C|,)desc/);
  // 줄 이름에 사유가 들고, 나에게 온 요청에는 "나에게"가 붙는다.
  await page
    .getByRole("list", { name: "승인·확인 요청 목록" })
    .getByRole("link", { name: new RegExp(`${reason}.*나에게$`) })
    .click();
  await expect(page).toHaveURL(/\/admin\/review\/[0-9a-f-]{36}/);
  const requestUrl = page.url();
  const request = page.getByRole("region", { name: "요청 상세" });
  const status = request.locator(".MuiChip-label").first();
  await expect(status).toHaveText("대기");
  await request.getByRole("button", { name: "확인", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("메모 (선택)").fill("E2E 실물 확인");
  await dialog.getByRole("button", { name: "확인", exact: true }).click();
  // 처리하면 대기열의 다음 건(없으면 목록)으로 넘어가므로 처리한 요청을 다시 연다.
  await expect(page).not.toHaveURL(requestUrl);
  await page.goto(requestUrl);
  await expect(status).toHaveText("확인됨");
  await expect(detail(page, "처리 사유·메모")).toHaveText("E2E 실물 확인");
  await page.getByRole("link", { name: "대상 보기" }).click();
  await expect(detail(page, "유형")).toHaveText("발주 없이 입고");
});
