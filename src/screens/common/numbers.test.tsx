import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { NumberField, quantityProblem } from "./numbers";

describe("수량 검사 (quantityProblem)", () => {
  it("1부터 32비트 정수까지 되고, 0은 zero일 때만 된다", () => {
    for (const ok of ["1", " 12 ", "2147483647"]) expect(quantityProblem(ok)).toBeUndefined();
    for (const bad of ["", "0", "00", "-1", "1.5", "1e3", "1,000", "세 개"]) {
      expect(quantityProblem(bad)).toBe("1 이상의 수량을 넣어 주세요");
    }
    expect(quantityProblem("0", { zero: true })).toBeUndefined();
    expect(quantityProblem("", { zero: true })).toBe("0 이상의 수량을 넣어 주세요");
    // 바코드가 수량 칸에 들어간 것.
    expect(quantityProblem("8801234567890")).toBe("수량이 너무 큽니다. 다시 확인해 주세요");
    expect(quantityProblem("2147483648", { zero: true })).toMatch(/너무 큽니다/);
  });

  it("수량만큼 시리얼 줄을 보내는 품목은 10,000대까지만 된다", () => {
    expect(quantityProblem("10000", { serial: true })).toBeUndefined();
    expect(quantityProblem("10001", { serial: true })).toBe(
      "시리얼 제품은 한 번에 10,000대까지 넣을 수 있습니다",
    );
    expect(quantityProblem("10001")).toBeUndefined();
  });
});

describe("숫자 칸 (NumberField)", () => {
  it("제품 단위를 주면 칸 뒤에 붙이고, 비었으면 붙이지 않는다", () => {
    const { rerender } = render(
      <NumberField
        label="수량"
        unit="EA"
        slotProps={{ htmlInput: { "aria-label": "1번 수량" } }}
      />,
    );
    const field = screen.getByRole("textbox", { name: "1번 수량" });
    expect(field.parentElement!.querySelector(".MuiInputAdornment-root")).toHaveTextContent(/^EA$/);
    rerender(<NumberField label="수량" unit=" " />);
    expect(
      screen
        .getByRole("textbox", { name: "수량" })
        .parentElement!.querySelector(".MuiInputAdornment-root"),
    ).toBeNull();
  });

  it("치거나 붙여 넣은 쉼표와 공백을 빼고, 숫자가 아닌 글자는 폼이 검사하게 둔다", async () => {
    const changed = vi.fn();
    function Field() {
      const [value, setValue] = useState("");
      return (
        <NumberField
          decimal
          label="금액"
          value={value}
          onChange={(e) => {
            changed(e.target.value);
            setValue(e.target.value);
          }}
        />
      );
    }
    const ui = userEvent.setup();
    render(<Field />);
    const field = screen.getByRole("textbox", { name: "금액" });
    expect(field).toHaveAttribute("inputmode", "decimal");
    await ui.click(field);
    await ui.paste(" 12,500,000.50\t");
    expect(field).toHaveValue("12500000.50");
    expect(changed).toHaveBeenLastCalledWith("12500000.50");

    await ui.clear(field);
    await ui.type(field, "1,200원");
    expect(field).toHaveValue("1200원");
  });

  it("react-hook-form의 register를 펴면 처음 값이 보이고, 쉼표를 뺀 값을 보낸다", async () => {
    const send = vi.fn();
    function Form() {
      const { register, handleSubmit } = useForm({ defaultValues: { quantity: "7" } });
      return (
        <form onSubmit={(e) => void handleSubmit((values) => send(values))(e)}>
          <NumberField label="수량" {...register("quantity")} />
          <button>보내기</button>
        </form>
      );
    }
    const ui = userEvent.setup();
    render(<Form />);
    const field = screen.getByRole("textbox", { name: "수량" });
    expect(field).toHaveValue("7");
    expect(field).toHaveAttribute("inputmode", "numeric");
    await ui.clear(field);
    await ui.paste("1,200");
    expect(field).toHaveValue("1200");
    await ui.click(screen.getByRole("button", { name: "보내기" }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ quantity: "1200" });
  });

  it("register로 묶은 칸을 setValue로 채우면 칸 이름이 숫자와 겹치지 않게 위로 올라간다", async () => {
    function Form() {
      const { register, setValue, control } = useForm({ defaultValues: { quantity: "" } });
      useWatch({ control, name: "quantity" });
      return (
        <>
          <NumberField label="받은 수량" {...register("quantity")} />
          <button type="button" onClick={() => setValue("quantity", "10")}>
            채우기
          </button>
        </>
      );
    }
    const ui = userEvent.setup();
    render(<Form />);
    const label = () => screen.getByText("받은 수량", { selector: "label" });
    expect(label()).toHaveAttribute("data-shrink", "false");
    await ui.click(screen.getByRole("button", { name: "채우기" }));
    expect(screen.getByRole("textbox", { name: "받은 수량" })).toHaveValue("10");
    expect(label()).toHaveAttribute("data-shrink", "true");

    // 직접 지우면 다시 MUI가 정한다(칸을 떠나면 내려간다).
    await ui.clear(screen.getByRole("textbox", { name: "받은 수량" }));
    await ui.tab();
    expect(label()).toHaveAttribute("data-shrink", "false");
  });
});
