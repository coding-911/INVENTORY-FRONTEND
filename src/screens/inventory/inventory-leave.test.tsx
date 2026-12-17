import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { doc, REPAIR_ANSWERS, SALES } from "../../test-fixtures";
import { api, open, startServer } from "../../test-reread";

// 재고 처리 화면이 떠날 때 확인에 이어져 있는지 본다. 입고·정정·재고 조정은 inventory-reread.test.tsx에서 함께 본다.

const ELSEWHERE = "/me/password";

startServer();

it.each([
  { name: "S-42 발주 없이 입고", path: "/stock/unplanned-receipt" },
  { name: "S-43 위치 옮기기", path: "/stock/transfer" },
  { name: "S-60 출고", path: "/stock/issue?documentId=document-1", answers: doc(SALES) },
  { name: "S-66 수리 보내기", path: "/stock/repair-out" },
  { name: "S-66 수리 받기", path: "/stock/repair-in?source=tx-1", answers: REPAIR_ANSWERS },
  { name: "S-68 폐기 요청", path: "/stock/disposal" },
  { name: "S-84 초기 재고", path: "/admin/opening" },
])("$name: 넣던 값이 있을 때만 떠나기 전에 묻는다", async ({ path, answers }) => {
  Object.assign(api.answers, answers);
  const { router } = open(path);
  const ui = userEvent.setup();
  const note = await screen.findByLabelText("메모");
  await ui.type(note, "적던 메모");
  await act(() => router.navigate(ELSEWHERE));
  const ask = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
  await ui.click(within(ask).getByRole("button", { name: "계속 입력" }));
  await waitFor(() => expect(ask).not.toBeInTheDocument());
  expect(note).toHaveValue("적던 메모");

  // 처음 채워진 값 그대로면 묻지 않는다.
  await ui.clear(note);
  await act(() => router.navigate(ELSEWHERE));
  await waitFor(() => expect(router.state.location.pathname).toBe(ELSEWHERE));
});
