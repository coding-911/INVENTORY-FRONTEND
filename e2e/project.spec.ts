import { expect, test, type Page } from "@playwright/test";
import { login } from "./login";

/** 화면 밖 준비 데이터(품목군·제품·공급사)는 API로 만든다. 로그인한 세션과 CSRF 토큰을 쓴다. */
async function post(page: Page, path: string, body: unknown): Promise<{ id: string }> {
  return page.evaluate(
    async ({ path, body }) => {
      const token = decodeURIComponent(
        document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? "",
      );
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(json)}`);
      return json.data;
    },
    { path, body },
  );
}

async function pick(page: Page, scope: ReturnType<Page["getByRole"]>, label: string, text: string) {
  await scope.getByRole("combobox", { name: label }).fill(text);
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .click();
}

// S-30 → S-31 → S-33 → S-34 → S-32 스모크: 프로젝트 만들기 → 발주서 등록(품목 함께) → 확정 →
// 확정 문서 수량 늘리기 → 문서 삭제 → 프로젝트 취소. 지운 문서가 남아 프로젝트는 지울 수 없어 취소하고,
// 문서에 쓴 공급사·제품도 이력이 있어 남는다(코드·이름은 매번 새로 만든다).
test("S-30 프로젝트부터 S-34 거래 문서 확정·수정·삭제까지", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const projectName = `E2E 프로젝트 ${tag}`;
  const supplierName = `E2E 공급사 ${tag}`;
  const documentNo = `PO-${tag}`;

  await login(page);
  const category = await post(page, "/api/v1/product/category", {
    code: `E2P${tag}`,
    name: `E2E 품목군 ${tag}`,
  });
  await post(page, "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2P${tag}`,
    productName: `E2E PDU ${tag}`,
    serialManaged: false,
  });
  await post(page, "/api/v1/partner", { partnerName: supplierName, roles: ["SUPPLIER"] });

  await page.getByRole("link", { name: "프로젝트", exact: true }).click();
  await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  const create = page.getByRole("form", { name: "프로젝트 만들기" });
  await create.getByLabel("프로젝트명").fill(projectName);
  await page.getByRole("button", { name: "만들기" }).click();
  await expect(page.getByRole("heading", { name: projectName })).toBeVisible();

  // 프로젝트 상세에서 문서 등록으로 가면 프로젝트가 골라져 있다.
  await page.getByRole("link", { name: `${projectName} 거래 문서 등록` }).click();
  const form = page.getByRole("form", { name: "거래 문서 등록" });
  await expect(form.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
    new RegExp(projectName),
  );
  await pick(page, form, "거래처", supplierName);
  await form.getByLabel("문서번호").fill(documentNo);
  const newLine = form.getByRole("group", { name: "새 품목" });
  await pick(page, newLine, "제품", `E2P${tag}`);
  await newLine.getByLabel("수량").fill("5");
  await form.getByRole("button", { name: "등록" }).click();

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
  await expect(page.getByRole("table", { name: "품목" }).getByRole("row").nth(1)).toContainText(
    "7",
  );

  await page.getByRole("button", { name: `${title} 삭제` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "지우기" }).click();
  await expect(page).toHaveURL(/\/trade-documents$/);
  await page.goto(`/trade-documents?documentNo=${documentNo}`);
  await expect(page.getByText("조건에 맞는 거래 문서가 없습니다.")).toBeVisible();

  await page.goto(`/projects?keyword=${tag}`);
  await page.getByRole("link", { name: projectName }).click();
  await page.getByRole("combobox", { name: "상태" }).click();
  await page.getByRole("option", { name: "취소" }).click();
  await page.getByRole("button", { name: "상태 바꾸기" }).click();
  await expect(page.getByRole("button", { name: "상태 바꾸기" })).toBeDisabled();
  await expect(page.getByText("취소", { exact: true }).first()).toBeVisible();
});
