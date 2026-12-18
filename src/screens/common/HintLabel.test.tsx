import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DetailItem, DetailList, StatusChip } from "./DetailList";
import { HintLabel } from "./HintLabel";

// 뜻 보이기: 이름은 그대로 두고 뜻은 설명으로, 마우스를 올리거나 키보드로 포커스를 두면 보인다.

const HINT = "자사 창고의 정상 재고에서 보유 배정을 뺀 수량입니다.";

it("이름은 그대로이고 뜻은 설명이다. 포커스를 두면 뜻이 보인다", async () => {
  render(<HintLabel label="배정 가능" hint={HINT} />);
  const label = screen.getByText("배정 가능");
  expect(label).toHaveAccessibleDescription(HINT);
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

  await userEvent.tab();
  expect(label).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
});

it("마우스를 올려도 뜻이 보인다", async () => {
  render(<HintLabel label="배정 가능" hint={HINT} />);
  await userEvent.hover(screen.getByText("배정 가능"));
  expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
});

it("상세 칸은 hint가 있으면 이름에 뜻을 단다", () => {
  render(
    <DetailList>
      <DetailItem label="배정 가능" hint={HINT}>
        6
      </DetailItem>
      <DetailItem label="정상">10</DetailItem>
    </DetailList>,
  );
  expect(screen.getByText("배정 가능")).toHaveAccessibleDescription(HINT);
  expect(screen.getByText("배정 가능").closest("dt")).not.toBeNull();
  expect(screen.getByText("정상")).not.toHaveAttribute("tabindex");
});

it("상태 칩은 description이 있을 때만 포커스를 받고 뜻을 보인다", async () => {
  render(
    <>
      <StatusChip
        label="모자람 2"
        tone="warning"
        description="매출 잔량을 채울 배정이 2개 모자랍니다."
      />
      <StatusChip label="진행" tone="active" />
    </>,
  );
  await userEvent.tab();
  const chip = screen.getByText("모자람 2").closest(".MuiChip-root");
  expect(chip).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "매출 잔량을 채울 배정이 2개 모자랍니다.",
  );

  await userEvent.tab();
  expect(screen.getByText("진행").closest(".MuiChip-root")).not.toHaveFocus();
});
