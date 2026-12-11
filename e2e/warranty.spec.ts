import { expect, test } from "@playwright/test";
import { call, detail } from "./helpers";
import { login } from "./login";

// ㉔ 스모크: 기준일 전 납품 장비(API)의 보증을 S-46에서 처음 넣고(사유 없음), 만료일을 사유와 함께 늦춘 뒤
// 변경 이력 두 줄을 본다. S-47에서 시리얼로 찾아 만료 30일 안 목록에 들고 나는 것을 본다. 장비는 지울 수 없어
// 남는다(시리얼은 매번 새로 만든다).
test("S-46 보증 넣기·고치기, S-47 보증 목록", async ({ page }) => {
  const tag = Date.now().toString().slice(-8);
  const serial = `E2E-WR-${tag}`;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const plus = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  await login(page);
  const category = await call(page, "POST", "/api/v1/product/category", {
    code: `E2W${tag}`,
    name: `E2E 보증 품목군 ${tag}`,
  });
  const ups = await call(page, "POST", "/api/v1/product", {
    categoryId: category.id,
    itemCode: `E2WU${tag}`,
    productName: `E2E 보증 UPS ${tag}`,
    serialManaged: true,
  });
  const customer = await call(page, "POST", "/api/v1/partner", {
    partnerName: `E2E 보증 고객 ${tag}`,
    roles: ["CUSTOMER"],
  });
  const project = await call(page, "POST", "/api/v1/project", {
    projectName: `E2E 보증 ${tag}`,
    customerId: customer.id,
  });
  const dayBefore = (date: string) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  };
  const cutover = (await call(page, "GET", "/api/v1/inventory/cutover")) as {
    cutoverDate: string;
  };
  const delivered = (await call(page, "POST", "/api/v1/equipment/pre-cutover-delivery", {
    items: [
      {
        productId: ups.id,
        serialNo: serial,
        deliveredPartnerId: customer.id,
        projectId: project.id,
        deliveredDate: dayBefore(cutover.cutoverDate),
      },
    ],
  })) as unknown as { id: string }[];
  const equipmentId = delivered[0]!.id;

  // S-46: 보증 기록이 없어 미확인. 처음 넣을 때는 사유 칸이 없다.
  await page.goto(`/equipment/${equipmentId}`);
  const section = page.getByRole("region", { name: "보증" });
  await expect(section.getByText("미확인")).toBeVisible();
  await section.getByRole("button", { name: "보증 넣기" }).click();
  let dialog = page.getByRole("dialog", { name: "보증 넣기" });
  await dialog.getByLabel("시작일").fill(plus(-365));
  await dialog.getByLabel("만료일").fill(plus(20));
  await expect(dialog.getByLabel("바꾸는 사유")).toHaveCount(0);
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByText("만료 임박")).toBeVisible();
  await expect(detail(page, "만료일")).toHaveText(plus(20));

  // S-47: 시리얼로 찾으면 만료 30일 안 목록에 든다.
  await page.goto(`/warranty?expiringWithinDays=30&serialNo=${serial}`);
  const list = page.getByRole("table", { name: "보증 목록" });
  await expect(list.getByRole("link", { name: serial })).toBeVisible();

  // 만료일을 늦추려면 사유가 있어야 하고, 늦추면 30일 안 목록에서 빠진다.
  await list.getByRole("link", { name: serial }).click();
  await section.getByRole("button", { name: "보증 고치기" }).click();
  dialog = page.getByRole("dialog", { name: "보증 고치기" });
  await dialog.getByLabel("만료일").fill(plus(400));
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByText("넣어 둔 날짜를 바꾸거나 지우는 사유를 넣어 주세요")).toBeVisible();
  await dialog.getByLabel("바꾸는 사유").fill("연장 보증");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByText("보증 중")).toBeVisible();
  const history = section.getByRole("table", { name: "보증 변경 이력" });
  await expect(history.getByRole("row")).toHaveCount(3);
  await expect(history.getByRole("row").nth(1)).toContainText("연장 보증");

  await page.goto(`/warranty?expiringWithinDays=30&serialNo=${serial}`);
  await expect(page.getByText("조건에 맞는 장비가 없습니다.")).toBeVisible();
  await page.goto(`/warranty?serialNo=${serial}`);
  await expect(
    page.getByRole("table", { name: "보증 목록" }).getByRole("link", { name: serial }),
  ).toBeVisible();
});
