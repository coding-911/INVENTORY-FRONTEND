import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { DetailItem, DetailList, StatusChip } from "./DetailList";
import { HintLabel } from "./HintLabel";
import { ListRow } from "./ListTable";

// 뜻 보이기: 이름은 그대로 두고 뜻은 설명으로, 마우스를 올리거나 키보드로 포커스를 두거나 손가락으로 누르면 보인다.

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

describe("손가락으로 누르기 (터치)", () => {
  /** 브라우저처럼 터치 이벤트와 포인터·마우스 흉내 이벤트를 함께 낸다. */
  async function tap(target: Element) {
    fireEvent.touchStart(target);
    await userEvent.pointer({ keys: "[TouchA]", target });
    fireEvent.touchEnd(target);
  }

  it("한 번 누르면 뜻이 열려 남고, 바깥을 누르면 닫힌다", async () => {
    render(
      <>
        <HintLabel label="배정 가능" hint={HINT} />
        <p>바깥</p>
      </>,
    );
    await tap(screen.getByText("배정 가능"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
    // 손을 뗀 뒤 시간이 지나도(MUI 기본은 1.5초 뒤 닫힘) 남아 있다.
    await act(() => new Promise((done) => setTimeout(done, 1700)));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await tap(screen.getByText("바깥"));
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("다시 누르면 닫힌다", async () => {
    render(<HintLabel label="배정 가능" hint={HINT} />);
    await tap(screen.getByText("배정 가능"));
    expect(await screen.findByRole("tooltip")).toBeInTheDocument();
    await tap(screen.getByText("배정 가능"));
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("상세 칸 이름도 누르면 뜻이 열린다", async () => {
    render(
      <DetailList>
        <DetailItem label="배정 가능" hint={HINT}>
          6
        </DetailItem>
      </DetailList>,
    );
    await tap(screen.getByText("배정 가능"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
  });

  it("목록 줄의 칩을 누르면 줄 이동 대신 뜻이 열리고, 마우스로 누르면 전처럼 줄이 열린다", async () => {
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <table>
              <tbody>
                <ListRow to="/projects/1">
                  <td>
                    <StatusChip
                      label="진행 중"
                      tone="active"
                      description="진행 중인 프로젝트입니다."
                    />
                  </td>
                </ListRow>
              </tbody>
            </table>
          ),
        },
        { path: "/projects/1", element: <p>프로젝트 상세</p> },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    const chip = screen.getByText("진행 중");
    // 누를 수 있는 칩(단추)처럼 보이지 않는다.
    expect(chip.closest(".MuiChip-root")).not.toHaveClass("MuiChip-clickable");
    await tap(chip);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("진행 중인 프로젝트입니다.");
    expect(router.state.location.pathname).toBe("/");

    await userEvent.click(screen.getByText("진행 중"));
    expect(router.state.location.pathname).toBe("/projects/1");
  });
});
