import { Button } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { ChecklistCard } from "./ChecklistCard";

// 체크리스트 카드(S-82 월 마감의 "다음 마감"이 쓴다).

it("제목으로 찾는 영역에 줄마다 통과·막힘·안내를 읽는 이름과 글·링크, 동작 버튼과 아래 줄을 보인다", () => {
  render(
    <MemoryRouter>
      <ChecklistCard
        title="다음 마감: 2026-11"
        rows={[
          { key: "month", status: "ok", text: "달이 끝났습니다" },
          {
            key: "integrity",
            status: "blocked",
            text: "해결 안 된 정합성 결과 2건",
            link: { to: "/admin/integrity", label: "결과 보기" },
          },
          { status: "info", text: "마감할 때 점검을 다시 돌립니다" },
        ]}
        actions={<Button>마감</Button>}
        footer="해제할 수 있는 달 2026-10"
      />
    </MemoryRouter>,
  );

  const card = screen.getByRole("region", { name: "다음 마감: 2026-11" });
  expect(within(card).getByRole("heading", { level: 2 })).toHaveTextContent("다음 마감: 2026-11");
  const rows = within(card).getAllByRole("listitem");
  expect(rows.map((r) => r.textContent)).toEqual([
    "통과달이 끝났습니다",
    "막힘해결 안 된 정합성 결과 2건 결과 보기",
    "안내마감할 때 점검을 다시 돌립니다",
  ]);
  expect(within(rows[0]!).getByRole("img", { name: "통과" })).toBeInTheDocument();
  expect(within(rows[1]!).getByRole("img", { name: "막힘" })).toBeInTheDocument();
  expect(within(rows[2]!).getByRole("img", { name: "안내" })).toBeInTheDocument();
  expect(within(rows[1]!).getByRole("link", { name: "결과 보기" })).toHaveAttribute(
    "href",
    "/admin/integrity",
  );
  expect(within(card).getByRole("button", { name: "마감" })).toBeInTheDocument();
  expect(card).toHaveTextContent("해제할 수 있는 달 2026-10");
});

it("동작·아래 줄이 없으면 그 자리를 그리지 않는다", () => {
  render(
    <MemoryRouter>
      <ChecklistCard title="차례" rows={[{ status: "ok", text: "막는 것이 없습니다" }]} />
    </MemoryRouter>,
  );
  const card = screen.getByRole("region", { name: "차례" });
  expect(within(card).queryByRole("button")).not.toBeInTheDocument();
  expect(within(card).getAllByRole("listitem")).toHaveLength(1);
});
