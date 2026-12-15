import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { SubmitButton, useIdempotencyKey, WorkError } from "./work";

// 업무 버튼이 같이 쓰는 중복 요청 키와 오류 안내.

const lost = () => new TypeError("Failed to fetch");
const error = (status: number, code?: string) => new ApiError(status, code, "문구");

/** 오류를 차례로 받은 뒤 키가 처음 것 그대로인지. */
function keptAfter(...errors: unknown[]): boolean {
  const { result } = renderHook(() => useIdempotencyKey());
  const first = result.current.key;
  for (const e of errors) act(() => result.current.afterError(e));
  return result.current.key === first;
}

describe("보내기 버튼", () => {
  it("막힌 동안은 Enter와 클릭으로 보내지 않지만 Tab이 건너뛰지 않고, 풀리면 그 자리에서 보낸다", async () => {
    const send = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const form = (busy: boolean) => (
      <form onSubmit={send}>
        <input aria-label="메모" />
        <SubmitButton busy={busy}>출고</SubmitButton>
        <a href="/stock">취소</a>
      </form>
    );
    const { rerender } = render(form(true));
    const ui = userEvent.setup({ pointerEventsCheck: 0 });
    const button = screen.getByRole("button", { name: "출고" });
    await ui.click(screen.getByLabelText("메모"));
    await ui.keyboard("{Enter}");
    await ui.tab();
    expect(button).toHaveFocus();
    await ui.keyboard("{Enter}");
    await ui.keyboard(" ");
    await ui.click(button);
    expect(send).not.toHaveBeenCalled();

    rerender(form(false));
    expect(button).toHaveFocus();
    await ui.keyboard("{Enter}");
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("중복 요청 키", () => {
  it("업무 오류와 형식 오류는 키를 바꾼다", () => {
    expect(keptAfter(error(400, "STOCK_INSUFFICIENT"))).toBe(false);
    expect(keptAfter(error(400, "VALIDATION_FAILED"))).toBe(false);
    expect(keptAfter(error(403, "FORBIDDEN"))).toBe(false);
  });

  it("응답을 못 받은 뒤 서버가 키를 보기 전에 낸 오류가 끼어도 키를 그대로 둔다", () => {
    for (const next of [
      error(400, "VALIDATION_FAILED"),
      error(401, "UNAUTHENTICATED"),
      error(403, "PASSWORD_CHANGE_REQUIRED"),
      error(403, "FORBIDDEN"),
      error(413),
    ]) {
      expect(keptAfter(lost(), next)).toBe(true);
      expect(keptAfter(error(502), next, next)).toBe(true);
    }
  });

  it("5xx와 처리 중(409)은 키를 그대로 두고, 이어진 형식 오류에도 그대로다", () => {
    for (const first of [error(500, "INTERNAL_ERROR"), error(409, "REQUEST_IN_PROGRESS")]) {
      expect(keptAfter(first)).toBe(true);
      expect(keptAfter(first, error(400, "VALIDATION_FAILED"))).toBe(true);
    }
    expect(keptAfter(lost(), error(500, "INTERNAL_ERROR"))).toBe(true);
  });

  it("응답을 못 받았어도 그 키로 업무 오류를 받으면 결론이 난 것이라 바꾸고, 새 키는 처음부터 센다", () => {
    expect(keptAfter(lost(), error(400, "STOCK_INSUFFICIENT"))).toBe(false);

    const { result } = renderHook(() => useIdempotencyKey());
    act(() => result.current.afterError(lost()));
    act(() => result.current.afterError(error(400, "STOCK_INSUFFICIENT")));
    const second = result.current.key;
    act(() => result.current.afterError(error(400, "VALIDATION_FAILED")));
    expect(result.current.key).not.toBe(second);
  });
});

describe("WorkError", () => {
  const invalid = new ApiError(400, "VALIDATION_FAILED", "입력 내용을 확인해 주세요", [
    { field: "lines[0].quantity", message: "재고보다 많습니다" },
  ]);

  it("칸별 오류를 줄 번호와 함께 나열하고, 칸 옆에 보이는 폼에서는 뺀다", () => {
    const { rerender } = render(<WorkError error={invalid} />);
    expect(screen.getByText("1번 줄: 재고보다 많습니다")).toBeInTheDocument();
    rerender(<WorkError error={invalid} listFields={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/^입력 내용을 확인해 주세요$/);
  });

  it("키 없이 보낸 것의 응답을 못 받으면 실패라고 하지 않고 먼저 확인하게 한다", () => {
    render(<WorkError error={lost()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요",
    );
  });
});
