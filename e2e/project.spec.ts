import { expect, test } from "@playwright/test";
import { call, pick } from "./helpers";
import { login, openMenu } from "./login";

// S-30 → S-31 → S-33 → S-34 → S-32 스모크: 프로젝트 만들기 → 발주서 만들기(품목 함께) → 확정 →
// 확정 문서 수량 늘리기 → 문서 삭제 → 프로젝트 취소. 지운 문서가 남아 프로젝트는 지울 수 없어 취소하고,
// 문서에 쓴 공급사·제품도 이력이 있어 남는다(코드·이름은 매번 새로 만든다).
test("S-30 프로젝트부터 S-34 거래 문서 확정·수정·삭제까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const projectName = `E2E 프로젝트 ${tag}`;
  const supplierName = `E2E 공급사 ${tag}`;
  const documentNo = `PO-${tag}`;

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2P${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2P${tag}`,
    productName: `E2E PDU ${tag}`,
    serialManaged: false,
  });
  await call(page, "POST", "/api/v1/partner", { partnerName: supplierName, roles: ["SUPPLIER"] });

  await openMenu(page, "프로젝트", "프로젝트");
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  const create = page.getByRole("form", { name: "프로젝트 만들기" });
  await create.getByLabel("프로젝트명").fill(projectName);
  await page.getByRole("button", { name: "만들기" }).click();
  await expect(page.getByRole("heading", { name: projectName })).toBeVisible();

  // 프로젝트 상세에서 거래 문서 만들기로 가면 프로젝트가 골라져 있다.
  await page.getByRole("link", { name: `${projectName} 거래 문서 만들기` }).click();
  const form = page.getByRole("form", { name: "거래 문서 만들기" });
  await expect(form.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
    new RegExp(projectName),
  );
  await pick(page, form, "거래처", supplierName);
  await form.getByLabel("문서번호").fill(documentNo);
  const newLine = form.getByRole("group", { name: "새 품목" });
  await pick(page, newLine, "제품", `E2P${tag}`);
  await newLine.getByLabel("수량").fill("5");
  await form.getByRole("button", { name: "만들기" }).click();

  const title = `발주서 ${documentNo}`;
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("작성 중")).toBeVisible();

  await page.getByRole("button", { name: `${title} 확정` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "확정" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: `${title} 확정` })).toHaveCount(0);
  await expect(page.locator(".MuiChip-label", { hasText: /^확정$/ })).toBeVisible();

  await page.getByRole("link", { name: `${title} 수정` }).click();
  const edit = page.getByRole("form", { name: "거래 문서 수정" });
  await edit.getByRole("group", { name: "1번 품목" }).getByLabel("수량").fill("7");
  await edit.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "품목", exact: true }).getByRole("row").nth(1),
  ).toContainText("7");

  // 삭제는 화면 머리 "더 보기" 맨 아래에 있다(U5-5).
  await page.getByRole("button", { name: "더 보기", exact: true }).click();
  await page.getByRole("menuitem", { name: "삭제" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
  // 프로젝트에서 만든 문서라 지우면 그 프로젝트로 돌아간다.
  await expect(page.getByRole("heading", { name: projectName })).toBeVisible();
  await page.goto(`/trade-documents?documentNo=${documentNo}`);
  await expect(page.getByText("조건에 맞는 거래 문서가 없습니다.")).toBeVisible();

  await page.goto(`/projects?keyword=${tag}`);
  await page.getByRole("link", { name: projectName }).click();
  // 상태는 화면 머리의 "상태 바꾸기" 대화상자에서 바꾼다(U5-2).
  await page.getByRole("button", { name: "상태 바꾸기" }).click();
  const status = page.getByRole("dialog");
  await status.getByRole("combobox", { name: "상태" }).click();
  await page.getByRole("option", { name: "취소" }).click();
  await status.getByRole("button", { name: "상태 바꾸기" }).click();
  await expect(status).toBeHidden();
  await expect(page.getByText("취소", { exact: true }).first()).toBeVisible();
});
