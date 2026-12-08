import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ListPager } from "./ListTable";

describe("목록 쪽 번호 (ListPager)", () => {
  it("처음·이전·번호·다음·마지막으로 넘기고 한 페이지 건수를 바꾼다", async () => {
    const onChange = vi.fn();
    const ui = userEvent.setup();
    render(<ListPager count={1640} page={5} size={50} onChange={onChange} />);
    const nav = screen.getByRole("navigation", { name: "쪽 이동" });
    expect(within(nav).getByRole("button", { name: "5쪽 (지금 쪽)" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("button", { name: "33쪽" })).toBeInTheDocument(); // 마지막 쪽 번호

    await ui.click(within(nav).getByRole("button", { name: "마지막 쪽" }));
    expect(onChange).toHaveBeenLastCalledWith({ page: "33" });
    await ui.click(within(nav).getByRole("button", { name: "이전 쪽" }));
    expect(onChange).toHaveBeenLastCalledWith({ page: "4" });

    await ui.click(screen.getByRole("combobox", { name: "한 페이지" }));
    await ui.click(await screen.findByRole("option", { name: "100건" }));
    expect(onChange).toHaveBeenLastCalledWith({ size: "100" });
  });

  it("한 쪽뿐이면 번호를 그리지 않고, 건수가 없으면 아무것도 그리지 않는다", () => {
    const { rerender } = render(<ListPager count={30} page={1} size={50} onChange={() => {}} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "한 페이지" })).toBeInTheDocument();

    rerender(<ListPager count={30} page={1} size={10} sizes={[]} onChange={() => {}} />);
    expect(screen.getByRole("navigation", { name: "쪽 이동" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    rerender(<ListPager count={0} page={1} size={50} onChange={() => {}} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
