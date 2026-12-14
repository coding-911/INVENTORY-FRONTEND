import { expect, test } from "@playwright/test";
import { call } from "./helpers";
import { login } from "./login";

// ㉖-1 첨부 스모크: 작성 중 발주서(S-34)에 PDF를 올리고 → 같은 파일을 다시 올려 같은 내용 경고를 보고 → 확인해 따로
// 올린다. 끝나면 발주서는 지우고 프로젝트는 완료한다(첨부 떼기는 ㉖-2). 코드·이름·파일 내용은 매번 새로 만든다.
test("S-34 증빙 첨부 올리기, 같은 내용 경고", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);

  await login(page);
  const supplier = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 첨부 공급사 ${tag}`,
    roles: ["SUPPLIER"],
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 첨부 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 첨부 ${tag}`,
    customerId: customer.id,
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const po = await call(page, "POST", "/api/v1/project/trade-document", {
    projectId: project.id,
    tradeType: "PURCHASE",
    partnerId: supplier.id,
    documentNo: `PO-${tag}`,
    documentDate: today,
    lines: [],
  });

  await page.goto(`/trade-documents/${po.id}`);
  const table = page.getByRole("table", { name: "증빙 첨부" });
  await expect(table.getByText("붙은 파일이 없습니다.")).toBeVisible();
  const file = {
    name: `견적서-${tag}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.7\nE2E ${tag}\n`),
  };

  await page.getByRole("button", { name: "파일 올리기" }).click();
  let dialog = page.getByRole("dialog", { name: "파일 올리기" });
  await dialog.getByLabel("올릴 파일").setInputFiles(file);
  await dialog.getByRole("textbox", { name: "메모" }).fill("E2E 메모");
  await dialog.getByRole("button", { name: "올리기" }).click();
  await expect(dialog).toBeHidden();
  await expect(table.getByText(file.name)).toBeVisible();
  await expect(table.getByText("E2E 메모")).toBeVisible();

  await page.getByRole("button", { name: "파일 올리기" }).click();
  dialog = page.getByRole("dialog", { name: "파일 올리기" });
  await dialog.getByLabel("올릴 파일").setInputFiles(file);
  await dialog.getByRole("button", { name: "올리기" }).click();
  await expect(dialog.getByText(/같은 내용의 파일이 이미 붙어 있습니다/)).toBeVisible();
  await expect(dialog.getByRole("link", { name: new RegExp(`PO-${tag}`) })).toBeVisible();
  await dialog.getByRole("button", { name: "그래도 올리기" }).click();
  await expect(dialog).toBeHidden();
  await expect(table.getByText(file.name)).toHaveCount(2);

  const latest = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/trade-document/${po.id}`,
  );
  await call(page, "DELETE", `/api/v1/project/trade-document/${po.id}`, {
    version: latest.version,
  });
  const latestProject = await page.evaluate(
    async (url) => (await (await fetch(url)).json()).data,
    `/api/v1/project/${project.id}`,
  );
  await call(page, "PATCH", `/api/v1/project/${project.id}`, {
    version: latestProject.version,
    status: "COMPLETED",
  });
});
