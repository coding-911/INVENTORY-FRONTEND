import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { nextAfter, QueuePane } from "./QueuePane";

// 대기열 두 단(S-90이 쓴다). 넓고 좁음은 놓인 자리 폭으로 정한다.

const ITEMS = [
  { id: "a", name: "폐기 ST-1" },
  { id: "b", name: "실사 차이 SC-2" },
  { id: "c", name: "대여 출고 LN-3" },
];
type Item = (typeof ITEMS)[number];

function Pane({
  items = ITEMS,
  selectedId,
  focusId,
}: {
  items?: Item[];
  selectedId?: string;
  focusId?: string;
}) {
  return (
    <QueuePane
      label="요청 목록"
      items={items}
      getId={(item) => item.id}
      rowTo={(item) => `/admin/review/${item.id}?status=PENDING`}
      selectedId={selectedId}
      renderRow={(item, selected) => `${item.name}${selected ? " (고름)" : ""}`}
      renderDetail={(id) => (
        <section aria-label="상세">
          {id} 상세
          <input aria-label="사유" />
        </section>
      )}
      empty="처리할 요청이 없습니다"
      listFooter={<p>쪽 번호</p>}
      focusId={focusId}
    />
  );
}

function open(page = <Pane />) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

/** 자리 폭을 정하고, 폭이 바뀌면 부를 ResizeObserver를 둔다. jsdom은 폭이 0이고 ResizeObserver가 없다. */
let width = 0;
let resized: (() => void) | undefined;
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
function setWidth(px: number) {
  width = px;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => width,
  });
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
}
afterEach(() => {
  if (original) Object.defineProperty(HTMLElement.prototype, "clientWidth", original);
  // jsdom에는 원래 없다.
  delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  resized = undefined;
});

describe("nextAfter", () => {
  const ids = ["a", "b", "c"];
  it("처리한 건의 다음 건, 마지막이면 앞 건", () => {
    expect(nextAfter(ids, "a")).toBe("b");
    expect(nextAfter(ids, "b")).toBe("c");
    expect(nextAfter(ids, "c")).toBe("b");
  });
  it("목록에 없던 건이면 첫 건, 남은 건이 없으면 없다", () => {
    expect(nextAfter(ids, "z")).toBe("a");
    expect(nextAfter(["a"], "a")).toBeUndefined();
    expect(nextAfter([], "a")).toBeUndefined();
  });
});

describe("QueuePane", () => {
  it("폭을 잴 수 없으면 두 단: 줄은 상세 주소 링크이고 고른 줄을 강조한다", () => {
    open(<Pane selectedId="b" />);
    const list = screen.getByRole("list", { name: "요청 목록" });
    const rows = within(list).getAllByRole("link");
    expect(rows.map((r) => r.textContent)).toEqual([
      "폐기 ST-1",
      "실사 차이 SC-2 (고름)",
      "대여 출고 LN-3",
    ]);
    expect(rows[0]).toHaveAttribute("href", "/admin/review/a?status=PENDING");
    expect(rows[1]).toHaveAttribute("aria-current", "page");
    expect(rows[0]).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("region", { name: "상세" })).toHaveTextContent("b 상세");
    expect(screen.getByText("쪽 번호")).toBeInTheDocument();
  });

  it("두 단에서 고른 것이 없으면 오른쪽에 안내를, 목록이 비면 빈 목록 글만 보인다", () => {
    const { unmount } = open(<Pane />);
    expect(screen.getByText("목록에서 고르세요.")).toBeInTheDocument();
    unmount();

    open(<Pane items={[]} />);
    expect(screen.getByText("처리할 요청이 없습니다")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("목록에서 고르세요.")).not.toBeInTheDocument();
  });

  it("처리한 마지막 건은 목록에서 빠져도 주소로 고른 상세를 그대로 보인다", () => {
    open(<Pane items={[]} selectedId="a" />);
    expect(screen.getByText("처리할 요청이 없습니다")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "상세" })).toHaveTextContent("a 상세");
  });

  it("자리가 900px보다 좁으면 한 단: 고른 건이 있으면 상세만, 없으면 목록만", () => {
    setWidth(700);
    const { unmount } = open(<Pane selectedId="a" />);
    expect(screen.getByRole("region", { name: "상세" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "요청 목록" })).not.toBeInTheDocument();
    unmount();

    open(<Pane />);
    expect(screen.getByRole("list", { name: "요청 목록" })).toBeInTheDocument();
    expect(screen.queryByText("목록에서 고르세요.")).not.toBeInTheDocument();
  });

  it("한 단에서 상세에서 목록으로 돌아오면 방금 본 줄을 보이고 그 줄로 포커스를 옮긴다(한 번만)", async () => {
    setWidth(700);
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const { rerender } = open(<Pane selectedId="c" />);
      expect(screen.queryByRole("list", { name: "요청 목록" })).not.toBeInTheDocument();
      rerender(
        <MemoryRouter>
          <Pane focusId="c" />
        </MemoryRouter>,
      );
      const row = within(screen.getByRole("list", { name: "요청 목록" })).getByRole("link", {
        name: "대여 출고 LN-3",
      });
      expect(row).toHaveFocus();
      await waitFor(() => expect(scrolled).toEqual([row]));

      // 목록을 다시 읽어 와도 사용자가 옮긴 포커스를 빼앗지 않는다.
      const first = screen.getByRole("link", { name: "폐기 ST-1" });
      first.focus();
      rerender(
        <MemoryRouter>
          <Pane items={[...ITEMS]} focusId="c" />
        </MemoryRouter>,
      );
      expect(first).toHaveFocus();
      expect(scrolled).toHaveLength(1);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("넓고 좁음이 바뀌어도 상세를 다시 만들지 않아 넣던 값이 남는다", async () => {
    setWidth(1200);
    open(<Pane selectedId="a" />);
    expect(screen.getByRole("list", { name: "요청 목록" })).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText("사유"), "다시 셈");

    width = 700;
    act(() => resized?.());
    expect(screen.queryByRole("list", { name: "요청 목록" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("사유")).toHaveValue("다시 셈");

    width = 1200;
    act(() => resized?.());
    expect(screen.getByRole("list", { name: "요청 목록" })).toBeInTheDocument();
    expect(screen.getByLabelText("사유")).toHaveValue("다시 셈");
  });
});
