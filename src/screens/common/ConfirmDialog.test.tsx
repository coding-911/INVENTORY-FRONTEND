import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { ConfirmDialog } from "./ConfirmDialog";

function show(props: Partial<ComponentProps<typeof ConfirmDialog>>) {
  const onClose = vi.fn();
  const onConfirm = vi.fn();
  render(
    <ConfirmDialog
      open
      title="문서 삭제"
      confirmLabel="삭제"
      onClose={onClose}
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onClose, onConfirm, ui: userEvent.setup() };
}

describe("확인 대화상자 (ConfirmDialog)", () => {
  it("보내는 중에는 닫기 버튼도 Esc도 닫지 않는다", async () => {
    const { onClose, ui } = show({ pending: true });
    expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "처리 중…" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("아무것도 넣지 않았으면 Esc로 닫고, 안의 칸에 넣은 것이 있으면(dirty) 닫지 않는다", async () => {
    const empty = show({});
    await empty.ui.keyboard("{Escape}");
    expect(empty.onClose).toHaveBeenCalledTimes(1);
    cleanup();
    const filled = show({ dirty: true });
    await filled.ui.keyboard("{Escape}");
    expect(filled.onClose).not.toHaveBeenCalled();
  });

  it("다른 사람이 먼저 고쳤으면 확인 대신 최신 내용 다시 보기를 두고, 누르면 닫기와 같다", async () => {
    const { onClose, onConfirm, ui } = show({
      error: new ApiError(409, "VERSION_CONFLICT", "먼저 수정했습니다"),
    });
    expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "최신 내용 다시 보기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("꼭 넣을 사유가 비면 보내지 않고 사유 칸으로 간다", async () => {
    const { onConfirm, ui } = show({ reason: { label: "사유", required: true } });
    const reason = screen.getByRole("textbox", { name: /사유/ });
    await ui.click(screen.getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(reason).toHaveFocus());
    expect(reason).toBeInvalid();
    expect(onConfirm).not.toHaveBeenCalled();

    await ui.type(reason, "잘못 만듦");
    await ui.click(screen.getByRole("button", { name: "삭제" }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith("잘못 만듦");
  });

  it("안의 칸이 잘못됐으면(invalid) 보내지 않고 onInvalid를 부른 뒤 그 칸으로 간다", async () => {
    const onConfirm = vi.fn();
    function Dialog() {
      const [text, setText] = useState("");
      const [checked, setChecked] = useState(false);
      return (
        <ConfirmDialog
          open
          title="배정 옮기기"
          confirmLabel="옮기기"
          invalid={!text}
          onInvalid={() => setChecked(true)}
          onClose={() => undefined}
          onConfirm={onConfirm}
        >
          <input
            aria-label="수량"
            aria-invalid={checked && !text}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </ConfirmDialog>
      );
    }
    render(<Dialog />);
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    await waitFor(() => expect(screen.getByLabelText("수량")).toHaveFocus());
    expect(onConfirm).not.toHaveBeenCalled();

    await ui.keyboard("3");
    await ui.click(screen.getByRole("button", { name: "옮기기" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("다른 오류면 다시 보낼 수 있게 확인 버튼을 그대로 둔다", () => {
    show({ error: new ApiError(400, "STOCK_INSUFFICIENT", "재고가 부족합니다") });
    expect(screen.getByRole("button", { name: "삭제" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "최신 내용 다시 보기" })).not.toBeInTheDocument();
  });
});
