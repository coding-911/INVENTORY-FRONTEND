import { screen } from "@testing-library/react";

/** 목록 줄의 "더 보기" 메뉴를 열고 그 항목을 누른다(MS8: 줄에는 주 동작만 두고 나머지는 메뉴에). */
export async function rowAction(
  ui: { click: (element: Element) => Promise<void> },
  code: string,
  label: string,
) {
  await ui.click(await screen.findByRole("button", { name: `${code} 더 보기` }));
  await ui.click(await screen.findByRole("menuitem", { name: label }));
}
