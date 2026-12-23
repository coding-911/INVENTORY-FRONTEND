import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SearchMultiSelect, SearchSelect } from "./SearchSelect";

const OPTIONS = [
  { value: "RECEIPT", label: "발주 입고" },
  { value: "ISSUE", label: "납품 출고" },
  { value: "USD", label: "USD 달러" },
];
const names = () => screen.getAllByRole("option").map((o) => o.textContent);

function One({ onChange, emptyLabel }: { onChange: (v: string) => void; emptyLabel?: string }) {
  const [value, setValue] = useState("ISSUE");
  return (
    <SearchSelect
      label="유형"
      options={OPTIONS}
      emptyLabel={emptyLabel}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

function Many({ onChange }: { onChange: (v: string[]) => void }) {
  const [value, setValue] = useState(["OLD"]);
  return (
    <SearchMultiSelect
      label="유형"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

describe("SearchSelect", () => {
  it("열면 모두 보이고, 친 글자가 든 것만 남겨 Enter로 고른다", async () => {
    const onChange = vi.fn();
    const ui = userEvent.setup();
    render(<One onChange={onChange} />);
    const field = screen.getByRole("combobox", { name: "유형" });
    expect(field).toHaveValue("납품 출고");
    await ui.click(field);
    expect(names()).toEqual(["발주 입고", "납품 출고", "USD 달러"]);
    await ui.clear(field);
    await ui.type(field, " usd ");
    expect(names()).toEqual(["USD 달러"]);
    await ui.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("USD");
    expect(field).toHaveValue("USD 달러");
  });

  it("맞는 것이 없으면 알리고, 고르지 않고 떠나면 전에 고른 것이 남는다", async () => {
    const onChange = vi.fn();
    const ui = userEvent.setup();
    render(<One onChange={onChange} />);
    const field = screen.getByRole("combobox", { name: "유형" });
    await ui.clear(field);
    await ui.type(field, "없는 글자");
    expect(screen.getByText("맞는 것이 없습니다")).toBeInTheDocument();
    await ui.tab();
    expect(field).toHaveValue("납품 출고");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("비울 수 있는 칸은 맨 앞의 이름을 고르면 빈다", async () => {
    const onChange = vi.fn();
    const ui = userEvent.setup();
    render(<One onChange={onChange} emptyLabel="전체" />);
    const field = screen.getByRole("combobox", { name: "유형" });
    await ui.click(field);
    await ui.click(screen.getByRole("option", { name: "전체" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(field).toHaveValue("");
  });

  it("바꾸기를 받아들이지 않으면 칸을 떠난 뒤 전에 고른 것을 보인다", async () => {
    const ui = userEvent.setup();
    render(<SearchSelect label="유형" options={OPTIONS} value="ISSUE" onChange={() => {}} />);
    const field = screen.getByRole("combobox", { name: "유형" });
    await ui.click(field);
    await ui.click(screen.getByRole("option", { name: "발주 입고" }));
    await ui.tab();
    expect(field).toHaveValue("납품 출고");
  });
});

describe("SearchMultiSelect", () => {
  it("치는 동안 화면이 새로 그려져도 치던 글자가 남는다", async () => {
    const ui = userEvent.setup();
    const both = () => (
      <>
        <SearchMultiSelect
          label="여럿"
          options={OPTIONS.map((o) => ({ ...o }))}
          value={["ISSUE"]}
          onChange={() => {}}
        />
        <SearchSelect
          label="하나"
          options={OPTIONS.map((o) => ({ ...o }))}
          value="ISSUE"
          onChange={() => {}}
        />
      </>
    );
    const { rerender } = render(both());
    for (const name of ["여럿", "하나"]) {
      const field = screen.getByRole("combobox", { name });
      await ui.clear(field);
      await ui.type(field, "입고");
      rerender(both());
      expect(field).toHaveValue("입고");
      expect(names()).toEqual(["발주 입고"]);
      await ui.tab();
    }
  });

  it("찾아서 이어 고르고, 목록에 없는 값은 그대로 남긴다", async () => {
    const onChange = vi.fn();
    const ui = userEvent.setup();
    render(<Many onChange={onChange} />);
    const field = screen.getByRole("combobox", { name: "유형" });
    expect(screen.getByText("OLD")).toBeInTheDocument();
    await ui.type(field, "입고");
    expect(names()).toEqual(["발주 입고"]);
    await ui.click(screen.getByRole("option", { name: "발주 입고" }));
    expect(onChange).toHaveBeenLastCalledWith(["OLD", "RECEIPT"]);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });
});
