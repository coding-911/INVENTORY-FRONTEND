import { onlineManager } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { doc, PARTNER, PROJECT, PURCHASE } from "../../test-fixtures";
import {
  api,
  conflictReloadFails,
  open,
  opensFresh,
  projectReadLate,
  rereadFails,
  rereadKeeps,
  settle,
  startServer,
} from "../../test-reread";

// 프로젝트·거래 문서 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

const DRAFT = { ...PURCHASE, status: "DRAFT" };
const EDIT = "/trade-documents/document-1/edit";

startServer();

rereadFails([{ name: "S-33 거래 문서 수정", path: EDIT, answers: doc(DRAFT), field: "메모" }]);

rereadKeeps([
  {
    name: "S-33 거래 문서 수정: 다른 사람이 취소했다",
    path: EDIT,
    answers: doc(DRAFT),
    field: "메모",
    later: doc({ ...PURCHASE, status: "CANCELLED", version: 2 }),
    notice: /취소된 문서는 고칠 수 없습니다/,
  },
]);

projectReadLate([
  {
    name: "S-33 거래 문서 만들기",
    path: "/trade-documents/new?projectId=project-1",
    field: "메모",
  },
]);

conflictReloadFails([
  {
    name: "S-31 프로젝트 상세",
    path: "/projects/project-1",
    api: "/project/project-1",
    value: { ...PROJECT, customer: PARTNER, documents: [], version: 1 },
    field: "메모",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
  {
    name: "S-33 거래 문서 수정",
    path: EDIT,
    api: "/project/trade-document/document-1",
    value: DRAFT,
    field: "메모",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);

opensFresh([
  {
    name: "S-33 거래 문서 수정",
    path: EDIT,
    old: doc({ ...DRAFT, note: "옛 메모" }),
    before: /옛 메모/,
    later: doc({ ...DRAFT, note: "새 메모", version: 2 }),
    after: /새 메모/,
  },
]);

// 떠날지 먼저 묻는 화면이라 공통 시나리오(offlineBack)를 쓰지 않고 묻는 창에 답한다.
it("S-33 거래 문서 수정: 인터넷이 끊긴 채 다른 문서로 돌아가면 앞 문서의 폼을 이어 쓰지 않는다", async () => {
  for (const id of ["document-1", "document-2"]) {
    api.answers[`/project/trade-document/${id}`] = { ...DRAFT, id };
  }
  const { router } = open("/trade-documents/document-2/edit");
  await screen.findByLabelText("메모");
  await act(() => router.navigate(EDIT));
  await settle();
  const typed = await screen.findByLabelText("메모");
  const ui = userEvent.setup();
  await ui.type(typed, "첫 대상");
  onlineManager.setOnline(false);
  await act(() => router.navigate(-1));
  await ui.click(await screen.findByRole("button", { name: "저장하지 않고 나가기" }));
  await settle();
  expect(router.state.location.pathname).toBe("/trade-documents/document-2/edit");
  expect(typed).not.toBeInTheDocument();
  expect(screen.getByLabelText("메모")).toHaveValue("");
});
