import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DIRECT, doc, PURCHASE, SALES } from "../../test-fixtures";
import { api, open, startServer } from "../../test-reread";

// 납품 화면(직납·반품·교체·구성 묶음)을 떠날 때 넣던 값이 있으면 먼저 묻는다. 묻는 창은 common/leave.test.tsx에서 본다.

startServer();

const ELSEWHERE = "/me/password";

it.each([
  {
    name: "S-61 현장 직납",
    path: "/stock/direct-delivery?documentId=document-1",
    answers: doc(DIRECT),
    field: /^받은 수량/,
  },
  {
    name: "S-63 구성 묶음 납품의 세트 수",
    path: "/stock/bundle-issue?documentId=document-1",
    answers: doc(SALES),
    field: /^세트 수/,
  },
  {
    name: "S-64 고객 반품의 수량",
    path: "/stock/customer-return?delivery=delivery-1",
    field: "1번 품목 반품 수량",
  },
  { name: "S-67 교체", path: "/stock/exchange?equipment=equipment-1", field: /^교체 사유/ },
  {
    name: "S-65 공급사 반품",
    path: "/stock/supplier-return?purchase=document-1",
    answers: doc(PURCHASE),
    field: /^반품 사유/,
  },
])(
  "$name: 채워진 대로면 그냥 떠나고, 넣던 값이 있으면 묻는다",
  async ({ path, answers, field }) => {
    Object.assign(api.answers, answers);
    const { router } = open(path);
    await screen.findByLabelText(field);
    await act(() => router.navigate(ELSEWHERE));
    await waitFor(() => expect(screen.queryByLabelText(field)).not.toBeInTheDocument());

    await act(() => router.navigate(path));
    const typed = await screen.findByLabelText<HTMLInputElement>(field);
    await userEvent.setup().type(typed, "2");
    await act(() => router.navigate(ELSEWHERE));
    expect(await screen.findByRole("button", { name: "저장하지 않고 나가기" })).toBeInTheDocument();
    expect(typed).toBeInTheDocument();
  },
);
