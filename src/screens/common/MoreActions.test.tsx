import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";
import { ME_KEY } from "../../auth/me";
import { createQueryClient } from "../../queryClient";
import { MoreActions, type MoreAction } from "./MoreActions";

// 화면 머리 "더 보기 ▾": 권한 없는 항목은 숨기고, 되돌리기 어려운 동작은 구분선 아래 빨간 글자.

function open(permissions: string[], items: (MoreAction | false)[]) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(ME_KEY, { id: "u1", name: "김조회", permissions });
  const router = createMemoryRouter([
    { path: "/", element: <MoreActions items={items} /> },
    { path: "/history", element: "변경 이력 화면" },
  ]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const onDelete = vi.fn();
const ITEMS: (MoreAction | false)[] = [
  { label: "변경 이력", to: "/history", need: "AUDIT_VIEW" },
  { label: "매입·매출 비교", to: "/compare" },
  false,
  { label: "삭제", danger: true, need: "DOCUMENT_MANAGE", onClick: onDelete },
];

it("권한 있는 항목만 보이고, 되돌리기 어려운 동작은 맨 아래 구분선 밑에 빨간 글자다", async () => {
  const ui = open(["AUDIT_VIEW", "DOCUMENT_MANAGE"], ITEMS);
  const button = screen.getByRole("button", { name: "더 보기" });
  expect(button).toHaveAttribute("aria-haspopup", "menu");
  expect(button).toHaveAttribute("aria-expanded", "false");

  await ui.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const menu = screen.getByRole("menu", { name: "더 보기" });
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["변경 이력", "매입·매출 비교", "삭제"]);
  expect(items[2]!.previousElementSibling).toHaveRole("separator");
  expect(items[2]).toHaveStyle({ color: "rgb(211, 47, 47)" });
  expect(items[0]).not.toHaveStyle({ color: "rgb(211, 47, 47)" });

  await ui.click(items[2]!);
  expect(onDelete).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

it("권한 없는 항목은 숨기고, 아래 항목이 없으면 구분선도 두지 않는다", async () => {
  const ui = open([], ITEMS);
  await ui.click(screen.getByRole("button", { name: "더 보기" }));
  const menu = screen.getByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((i) => i.textContent),
  ).toEqual(["매입·매출 비교"]);
  expect(within(menu).queryByRole("separator")).not.toBeInTheDocument();
});

it("링크 항목을 누르면 그 화면으로 간다", async () => {
  const ui = open(["AUDIT_VIEW"], ITEMS);
  await ui.click(screen.getByRole("button", { name: "더 보기" }));
  await ui.click(screen.getByRole("menuitem", { name: "변경 이력" }));
  expect(await screen.findByText("변경 이력 화면")).toBeInTheDocument();
});

it("보일 항목이 없으면 단추도 그리지 않는다", () => {
  open([], [{ label: "삭제", danger: true, need: "DOCUMENT_MANAGE", onClick: onDelete }]);
  expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
});
