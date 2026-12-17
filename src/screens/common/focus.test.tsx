import { MenuItem, TextField } from "@mui/material";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Controller, useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { focusInvalid, onInvalid, showFailure } from "./focus";

/** 보이는 자리로 옮긴 것. jsdom에는 scrollIntoView가 없다. */
let revealed: Element[];
beforeEach(() => {
  revealed = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    revealed.push(this);
  };
});
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const rules = { required: "넣어 주세요" };

/** 화면 순서는 종류(고르기) → 이름 → 메모인데 등록 순서는 메모가 먼저다. */
function Form() {
  const { register, control, handleSubmit, formState } = useForm({
    defaultValues: { note: "", kind: "", name: "" },
  });
  const note = register("note", rules);
  const { errors } = formState;
  return (
    <form onSubmit={(e) => void handleSubmit(() => undefined, onInvalid)(e)}>
      <Controller
        name="kind"
        control={control}
        rules={rules}
        render={({ field: { ref, ...field } }) => (
          <TextField select label="종류" inputRef={ref} error={!!errors.kind} {...field}>
            <MenuItem value="A">가</MenuItem>
          </TextField>
        )}
      />
      <TextField label="이름" error={!!errors.name} {...register("name", rules)} />
      <TextField label="메모" error={!!errors.note} {...note} />
      <button>보내기</button>
    </form>
  );
}

/** 칸이 아닌 것만 잘못된 폼(예: 줄을 하나도 고르지 않음). */
function EmptyForm() {
  const { register, handleSubmit, formState } = useForm({ defaultValues: { lines: "" } });
  register("lines", { required: "하나 이상 넣어 주세요" });
  return (
    <form onSubmit={(e) => void handleSubmit(() => undefined, onInvalid)(e)}>
      {formState.errors.lines && <p role="alert">{formState.errors.lines.message}</p>}
      <button>보내기</button>
    </form>
  );
}

const sendButton = () => screen.getByRole("button", { name: "보내기" });

describe("잘못된 칸으로 가기", () => {
  it("검사에 걸리면 화면에서 가장 위의 잘못된 칸으로 간다. 고르기 칸도 건너뛰지 않는다", async () => {
    const ui = userEvent.setup();
    render(<Form />);
    await ui.click(sendButton());
    const kind = screen.getByRole("combobox", { name: "종류" });
    await waitFor(() => expect(kind).toHaveFocus());
    expect(revealed.at(-1)).toBe(kind);

    await ui.click(kind);
    await ui.click(await screen.findByRole("option", { name: "가" }));
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await ui.click(sendButton());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "이름" })).toHaveFocus());
  });

  it("칸이 아닌 오류만 있으면 그 알림을 보이는 자리로 옮긴다", async () => {
    render(<EmptyForm />);
    await userEvent.click(sendButton());
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(revealed).toEqual([alert]));
  });

  it("막힌 칸은 건너뛰고, 잘못된 칸이 없으면 false다", () => {
    const { container, rerender } = render(
      <>
        <TextField label="막힌 칸" error disabled />
        <TextField label="열린 칸" error />
      </>,
    );
    act(() => expect(focusInvalid(container)).toBe(true));
    expect(screen.getByRole("textbox", { name: "열린 칸" })).toHaveFocus();
    rerender(<TextField label="맞은 칸" />);
    expect(focusInvalid(container)).toBe(false);
  });

  it("보낸 것이 실패하면 서버가 짚은 칸으로 가고, 없으면 초점을 두고 알림만 보인다", () => {
    const form = (error: boolean) => (
      <form>
        <p role="alert">오류</p>
        <TextField label="수량" error={error} />
        <button>보내기</button>
      </form>
    );
    const { rerender } = render(form(false));
    const alert = screen.getByRole("alert");
    act(() => sendButton().focus());
    act(() => showFailure(alert, true));
    expect(sendButton()).toHaveFocus();
    expect(revealed).toEqual([alert]);

    // 서버가 짚지 않았으면, 보내기를 막지 않는 안내로 빨간 칸이 있어도 그 칸으로 가지 않는다.
    rerender(form(true));
    act(() => showFailure(alert, false));
    expect(sendButton()).toHaveFocus();
    expect(revealed).toEqual([alert, alert]);

    act(() => showFailure(alert, true));
    expect(screen.getByRole("textbox", { name: "수량" })).toHaveFocus();
  });
});
