import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { doc, PARTNER, PROJECT, PURCHASE } from "../../test-fixtures";
import { api, open, server, startServer } from "../../test-reread";

// 프로젝트·거래 문서 화면을 떠날 때 넣던 값이 있으면 먼저 묻는다. 묻는 창은 common/leave.test.tsx에서 본다.

startServer();

const ELSEWHERE = "/me/password";
const ASKED = { name: "저장하지 않고 나가기" };
const done = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const DETAIL = { ...PROJECT, customer: PARTNER, documents: [], version: 1 };

it.each([
  { name: "S-33 거래 문서 만들기", path: "/trade-documents/new", answers: {} },
  {
    name: "S-33 매출서 만들기: 화면이 채운 고객사는 넣던 값이 아니다",
    path: "/trade-documents/new?projectId=project-1&tradeType=SALES",
    answers: { "/project/project-1": { ...DETAIL, status: "ACTIVE" } },
    filled: PARTNER.partnerName,
  },
  {
    name: "S-33 거래 문서 수정",
    path: "/trade-documents/document-1/edit",
    answers: doc({ ...PURCHASE, status: "DRAFT" }),
  },
])(
  "$name: 채워진 대로면 그냥 떠나고, 넣던 값이 있으면 묻는다",
  async ({ path, answers, filled }) => {
    Object.assign(api.answers, answers);
    const { router } = open(path);
    await screen.findByLabelText("메모");
    if (filled) {
      await waitFor(() =>
        expect(screen.getByRole("combobox", { name: "거래처" })).toHaveValue(filled),
      );
    }
    await act(() => router.navigate(ELSEWHERE));
    await waitFor(() => expect(screen.queryByLabelText("메모")).not.toBeInTheDocument());

    await act(() => router.navigate(path));
    const typed = await screen.findByLabelText("메모");
    await userEvent.setup().type(typed, "급함");
    await act(() => router.navigate(ELSEWHERE));
    expect(await screen.findByRole("button", ASKED)).toBeInTheDocument();
    expect(typed).toBeInTheDocument();
  },
);

it("S-33: 저장하면 묻지 않고 문서로 간다", async () => {
  Object.assign(api.answers, doc({ ...PURCHASE, status: "DRAFT" }));
  server.use(http.patch("*/api/v1/project/trade-document/document-1", () => done(PURCHASE)));
  const { router } = open("/trade-documents/document-1/edit");
  const ui = userEvent.setup();
  await ui.type(await screen.findByLabelText("메모"), "급함");
  await ui.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(router.state.location.pathname).not.toMatch(/edit$/));
  expect(screen.queryByRole("button", ASKED)).not.toBeInTheDocument();
});

it("S-31: 정보 수정 대화상자에 넣던 값이 있으면 떠날 때 묻고, 저장하면 묻지 않는다", async () => {
  api.answers["/project/project-1"] = DETAIL;
  server.use(http.patch("*/api/v1/project/project-1", () => done({ ...DETAIL, version: 2 })));
  const { router } = open("/projects/project-1");
  const ui = userEvent.setup();
  await ui.click(await screen.findByRole("button", { name: /정보 수정$/ }));
  const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
  await ui.type(within(dialog).getByLabelText("메모"), "급함");
  await act(() => router.navigate(ELSEWHERE));
  expect(await screen.findByRole("button", ASKED)).toBeInTheDocument();
  await ui.click(screen.getByRole("button", { name: "계속 입력" }));
  await waitFor(() => expect(screen.queryByRole("button", ASKED)).not.toBeInTheDocument());
  await ui.click(within(dialog).getByRole("button", { name: "저장" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await act(() => router.navigate(ELSEWHERE));
  await waitFor(() => expect(router.state.location.pathname).toBe(ELSEWHERE));
  expect(screen.queryByRole("button", ASKED)).not.toBeInTheDocument();
});

it("S-31: 삭제하면 묻지 않고 목록으로 간다", async () => {
  api.answers["/project/project-1"] = DETAIL;
  server.use(http.delete("*/api/v1/project/project-1", () => done(null)));
  const { router } = open("/projects/project-1");
  const ui = userEvent.setup();
  await ui.click(await screen.findByRole("button", { name: "더 보기" }));
  await ui.click(await screen.findByRole("menuitem", { name: "삭제" }));
  await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "삭제" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/projects"));
  expect(screen.queryByRole("button", ASKED)).not.toBeInTheDocument();
});
