import { expect, test } from "@playwright/test";
import { call, detail, headerStatus, pick } from "./helpers";
import { login, openMenu } from "./login";

// ⑱-1 대차 문서 스모크: S-71 대여 만들기(승인자 = 나) → S-72 기한 바꾸기 → S-90 반려 → 대상 보기로 S-72 →
// S-71 수량 고치며 승인 다시 요청 → 삭제 → S-96 되살리기 → 승인 요청. 끝나면 문서를 지운다. 코드·이름은 매번 새로 만든다.
test("S-70~S-72 대여 만들기·기한·반려·수정, S-96 되살리기", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const partnerName = `E2E 대차 업체 ${tag}`;
  const itemCode = `E2L${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2L${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode,
    productName: `E2E UPS ${tag}`,
    serialManaged: false,
  });
  await call(page, "POST", "/api/v1/partner", { partnerName, roles: ["SUPPLIER"] });

  // S-70 → S-71: 대여는 승인자를 골라야 만든다.
  await openMenu(page, "재고", "대차");
  await page.getByRole("link", { name: "대차 문서 만들기" }).click();
  let form = page.getByRole("form", { name: "대차 문서 만들기" });
  await form.getByRole("combobox", { name: "구분" }).click();
  await page.getByRole("option", { name: "대여" }).click();
  await pick(page, form, "상대 업체", partnerName);
  await pick(page, form, "제품", itemCode);
  await form.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)/ }).click();
  await form.getByRole("button", { name: "만들기" }).click();

  // S-72: 승인 대기. 기한은 사유·확인자와 함께 바꾸고 이력에 남는다.
  await expect(page.getByRole("heading", { name: /^대여 LN-/ })).toBeVisible();
  const title = (await page.getByRole("heading", { name: /^대여 LN-/ }).textContent())!;
  const loanId = page.url().split("/").at(-1)!;
  await expect(headerStatus(page)).toHaveText("진행 중");
  await expect(detail(page, "승인")).toContainText("승인 대기");
  await page.getByRole("button", { name: `${title} 기한 바꾸기` }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("새 기한").fill("2099-12-31");
  await dialog.getByRole("combobox", { name: "확인자" }).click();
  await page.getByRole("option", { name: /\(나\)/ }).click();
  await dialog.getByRole("textbox", { name: "사유" }).fill("E2E 업체 요청");
  await dialog.getByRole("button", { name: "기한 바꾸기" }).click();
  await expect(detail(page, "기한")).toHaveText("2099-12-31");
  const history = page.getByRole("table", { name: "변경 이력" });
  await expect(history).toContainText("E2E 업체 요청");

  // S-90: 대여 승인 요청을 반려하고 대상 보기로 돌아온다.
  const reviews = (await call(
    page,
    "GET",
    "/api/v1/admin/review?requestType=LOAN_OUT&status=PENDING&size=100",
  )) as unknown as { items: { id: string; target?: { id?: string } }[] };
  const review = reviews.items.find((r) => r.target?.id === loanId)!;
  const requestUrl = `/admin/review/${review.id}`;
  await page.goto(requestUrl);
  await page.getByRole("button", { name: "반려" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "반려 사유" }).fill("E2E 수량 확인");
  await dialog.getByRole("button", { name: "반려" }).click();
  // 처리하면 대기열의 다음 건(없으면 목록)으로 넘어가므로 반려한 요청을 다시 연다.
  await expect(page).not.toHaveURL(new RegExp(`${review.id}`));
  await page.goto(requestUrl);
  await page.getByRole("link", { name: "대상 보기" }).click();
  await expect(page).toHaveURL(new RegExp(`/stock/loans/${loanId}`));
  // 반려 안내는 승인 요청 안내 줄에 합쳐 사유와 다음에 할 일을 함께 보인다.
  await expect(
    page.getByRole("alert").filter({ hasText: "대여 출고 반려됨 · 사유: E2E 수량 확인" }),
  ).toContainText("문서를 고치거나 승인을 다시 요청해 주세요.");

  // S-71 수정: 품목을 바꾸면 승인을 다시 요청한다.
  await page.getByRole("link", { name: `${title} 수정` }).click();
  form = page.getByRole("form", { name: "대차 문서 수정" });
  await form.getByRole("group", { name: "1번 품목" }).getByLabel("수량").fill("2");
  await form.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)/ }).click();
  await form.getByRole("button", { name: "저장" }).click();
  await expect(detail(page, "승인")).toContainText("승인 대기");
  await expect(history).toContainText("1번 수량");

  // 삭제 → S-96 되살리기 → 닫힌 승인을 다시 요청한다.
  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  // 승인 요청에서 연 문서라 지우면 그 요청으로 돌아간다.
  await expect(page).toHaveURL(/\/admin\/review\/[0-9a-f-]{36}$/);
  await page.goto("/stock/loans");
  await page.getByRole("link", { name: "삭제된 문서" }).click();
  await expect(page.getByRole("tab", { name: "대차 문서", selected: true })).toBeVisible();
  const loanNo = title.replace("대여 ", "");
  await page.getByLabel("대차 번호").fill(loanNo);
  await page.getByRole("button", { name: "검색" }).click();
  await page.getByRole("button", { name: `${title} 되살리기` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "되살리기" }).click();
  await expect(page.getByText("삭제된 대차 문서가 없습니다.")).toBeVisible();

  await page.goto(`/stock/loans/${loanId}`);
  await expect(detail(page, "승인")).toContainText("승인 요청 전");
  await page.getByRole("button", { name: `${title} 승인 요청` }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "승인자" }).click();
  await page.getByRole("option", { name: /\(나\)/ }).click();
  await dialog.getByRole("button", { name: "승인 요청" }).click();
  await expect(detail(page, "승인")).toContainText("승인 대기");

  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  await expect(page).toHaveURL(/\/admin\/review\/[0-9a-f-]{36}$/);
});
