import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, useSearchParams } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";
import { DateFilter } from "./DateFilter";
import { clearedSearch, nextSearch } from "./lists";

// 목록의 날짜 조건 칸. 브라우저는 한 글자 칠 때마다 그때까지의 날짜를 보낸다("12"월에 "1"을 치면 1월).

function List({ whenEmpty }: { whenEmpty?: string }) {
  const [search, setSearch] = useSearchParams();
  const date = search.get("dateFrom") ?? whenEmpty;
  return (
    <>
      <DateFilter
        label="문서일 부터"
        value={date}
        whenEmpty={whenEmpty}
        onChange={(next) =>
          setSearch(nextSearch(search, { dateFrom: next === whenEmpty ? undefined : next }), {
            flushSync: true,
          })
        }
      />
      <button onClick={() => setSearch(clearedSearch(search))}>조건 지우기</button>
      <button onClick={() => setSearch(nextSearch(search, { sort: "documentNo,asc" }))}>
        정렬
      </button>
    </>
  );
}

function open(path = "/?dateFrom=2026-12-01", whenEmpty?: string) {
  const router = createMemoryRouter([{ path: "/", element: <List whenEmpty={whenEmpty} /> }], {
    initialEntries: [path],
  });
  render(<RouterProvider router={router} />);
  return { ui: userEvent.setup(), router, at: () => router.state.location.search };
}

const box = () => screen.getByLabelText<HTMLInputElement>("문서일 부터");
const button = (name: string) => screen.getByRole("button", { name });

/** 칸이 일부만 찼는지(브라우저의 validity.badInput). jsdom은 흉내 내지 않는다. */
const partial = (badInput: boolean) =>
  Object.defineProperty(box(), "validity", { value: { badInput }, configurable: true });
/** 자판으로 한 자리를 고쳤다. */
function type(value: string, badInput = false) {
  partial(badInput);
  fireEvent.keyDown(box(), { key: "1" });
  fireEvent.change(box(), { target: { value } });
}

describe("DateFilter", () => {
  it("치는 동안에는 걸지 않고, 칸을 떠나면 다 친 날짜를 건다", async () => {
    const { ui, at } = open();
    await ui.click(box());
    type("2026-01-01");
    type("2026-11-01");
    expect(at()).toBe("?dateFrom=2026-12-01");
    await ui.tab();
    expect(at()).toBe("?dateFrom=2026-11-01");
    expect(box()).toHaveValue("2026-11-01");
  });

  it("Enter로 걸고, 달력에서 고르면 바로 건다", async () => {
    const { ui, at } = open();
    await ui.click(box());
    type("2026-11-01");
    await ui.keyboard("{Enter}");
    expect(at()).toBe("?dateFrom=2026-11-01");

    await ui.click(box());
    await act(async () => fireEvent.change(box(), { target: { value: "2026-10-05" } }));
    expect(at()).toBe("?dateFrom=2026-10-05");
  });

  it("연도를 덜 쳤거나 일부만 친 날짜는 걸지 않고, 떠나면 걸린 날짜로 돌아간다", async () => {
    const { ui, at } = open();
    await ui.click(box());
    type("0002-12-01");
    await ui.tab();
    expect(box()).toHaveValue("2026-12-01");

    await ui.click(box());
    type("", true);
    await ui.tab();
    expect(box()).toHaveValue("2026-12-01");
    expect(at()).toBe("?dateFrom=2026-12-01");
  });

  it("다 지우고 떠나면 조건을 뺀다. 첫 자리를 지운 뒤로는 이벤트가 오지 않는다", async () => {
    const { ui, at } = open();
    await ui.click(box());
    type("", true);
    partial(false);
    await ui.tab();
    expect(at()).toBe("");
    expect(box()).toHaveValue("");
  });

  it("비울 수 없는 목록에서는 정한 날짜로 돌아간다", async () => {
    const { ui, at } = open("/?dateFrom=2026-10-01", "2026-12-17");
    await ui.click(box());
    type("");
    await ui.tab();
    expect(at()).toBe("");
    expect(box()).toHaveValue("2026-12-17");
  });

  it("칸을 거쳤거나 치던 중이어도 조건 지우기와 뒤로 가기를 따른다", async () => {
    const { ui, at, router } = open();
    await ui.click(box());
    await ui.tab();
    await ui.click(button("조건 지우기"));
    expect(at()).toBe("");
    expect(box()).toHaveValue("");

    await ui.click(box());
    type("2026-11-01");
    await ui.click(button("조건 지우기"));
    expect(at()).toBe("");
    expect(box()).toHaveValue("");

    await act(() => router.navigate(-1));
    expect(box()).toHaveValue("2026-11-01");
  });

  it("날짜를 치고 바로 정렬해도 둘 다 걸린다", async () => {
    const { ui, at } = open("/");
    await ui.click(box());
    type("2026-11-01");
    await ui.click(button("정렬"));
    expect(at()).toBe("?dateFrom=2026-11-01&sort=documentNo%2Casc");
  });
});
