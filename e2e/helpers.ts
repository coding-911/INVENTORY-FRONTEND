import type { Page } from "@playwright/test";

/** 화면 밖 준비 데이터는 API로 만든다. 로그인한 세션과 CSRF 토큰을 쓴다. */
export async function call(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<Record<string, unknown> & { id: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = decodeURIComponent(
        document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? "",
      );
      const res = await fetch(path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-XSRF-TOKEN": token,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(json)}`);
      return json.data;
    },
    { method, path, body },
  );
}

/** 자동완성 칸에 글자를 넣고 맞는 첫 선택지를 고른다. */
export async function pick(
  page: Page,
  scope: ReturnType<Page["getByRole"]>,
  label: string,
  text: string,
) {
  await scope.getByRole("combobox", { name: label }).fill(text);
  await page
    .getByRole("option", { name: new RegExp(text) })
    .first()
    .click();
}

/** 상세 화면의 칸(DetailItem) 값. 이름(dt) 바로 뒤의 값(dd). */
export function detail(page: Page, label: string) {
  return page
    .locator("dt")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");
}

/** 화면 머리(PageHeader)의 상태 칩. */
export function headerStatus(page: Page) {
  return page.locator("main header .MuiChip-label").first();
}

/**
 * 줄 입력 표의 줄 하나. 표가 자리에 들어가면 이름 붙은 tbody(rowgroup), 넘치면 카드(group)라
 * 역할 대신 이름으로 찾는다.
 */
export function entryLine(scope: Page | ReturnType<Page["getByRole"]>, name: string) {
  return scope.locator(`[aria-label="${name}"]`);
}
