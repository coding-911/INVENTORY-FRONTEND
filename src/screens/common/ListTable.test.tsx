import { TableCell } from "@mui/material";
import {
  keepPreviousData,
  onlineManager,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createPortal } from "react-dom";
import { createMemoryRouter, RouterProvider, useSearchParams } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { ListRow, ListTable, LongCell, PickCell } from "./ListTable";
import { nextSearch, pageOf, useListSort } from "./lists";

// 목록 표가 조회 결과를 어떻게 보이는지. 쪽 번호 자체는 pager.test.tsx에서 본다.

const COLUMNS = [
  { label: "이름", sort: "name" },
  { label: "수량", sort: "quantity", numeric: true },
  { label: "" },
];
const EMPTY = "품목이 없습니다.";
const STALE = /^최신 내용을 불러오지 못했습니다/;
const OFFLINE = /^인터넷이 끊겨 목록을 새로 불러오지 못했습니다/;

/** 목록 전체의 줄 수. undefined면 읽기가 실패한다. */
let total: number | undefined;
let reads: { page: number; size: number }[];
/** 정해 두면 읽기가 이것이 끝날 때까지 기다린다. */
let hold: Promise<void> | undefined;
beforeEach(() => {
  hold = undefined;
  total = 120;
  reads = [];
});
afterEach(() => onlineManager.setOnline(true));

function List() {
  const [search, setSearch] = useSearchParams();
  const { page, size } = pageOf(search);
  const sort = useListSort(COLUMNS, "name,asc");
  const query = useQuery({
    queryKey: ["목록", page, size, sort.field, sort.dir],
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      reads.push({ page, size });
      await hold;
      if (total === undefined) return Promise.reject(new Error("연결 실패"));
      const first = (page - 1) * size;
      const length = Math.max(0, Math.min(size, total - first));
      return Promise.resolve({
        totalCount: total,
        items: Array.from({ length }, (_, i) => `품목 ${first + i + 1}`),
      });
    },
  });
  const items = query.data?.items ?? [];
  return (
    <ListTable
      label="품목 목록"
      columns={COLUMNS}
      query={query}
      rowCount={items.length}
      empty={EMPTY}
      sort={sort}
      pagination={{
        count: query.data?.totalCount ?? 0,
        page,
        size,
        onChange: (changes) => setSearch(nextSearch(search, changes, "page" in changes)),
      }}
    >
      {items.map((name) => (
        <ListRow key={name} to="/item">
          <TableCell>{name}</TableCell>
          <TableCell>1</TableCell>
          <TableCell>
            <button>지우기</button>
            {name === "품목 2" && createPortal(<p>줄에서 연 창</p>, document.body)}
          </TableCell>
        </ListRow>
      ))}
    </ListTable>
  );
}

function open(path = "/list") {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(
    [
      { path: "/", element: "앞 화면" },
      { path: "/item", element: "품목 상세" },
      { path: "/list", element: <List /> },
    ],
    { initialEntries: ["/", path] },
  );
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router, unmount, ui: userEvent.setup() };
}

describe("목록 표의 조회 상태", () => {
  it("처음부터 못 읽었으면 오류만 보이고 건수·빈 목록 문구는 보이지 않는다. 다시 시도하면 읽는다", async () => {
    total = undefined;
    const { ui } = open();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^요청을 처리하지 못했습니다/);
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    expect(screen.queryByText(/^총 /)).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "한 페이지" })).not.toBeInTheDocument();

    total = 2;
    await ui.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("품목 2")).toBeInTheDocument();
    expect(screen.getByText("총 2건")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("다시 읽다 실패하면 앞서 읽은 줄과 건수를 두고 한 줄로 알린다", async () => {
    const { queryClient } = open();
    await screen.findByText("품목 1");
    total = undefined;
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText(STALE)).toBeInTheDocument();
    expect(screen.getByText("품목 1")).toBeInTheDocument();
    expect(screen.getByText("총 120건")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("불러오는 중은 처음 읽을 때와 쪽을 바꿀 때만 보이고, 창을 다시 봐서 다시 읽는 동안에는 보이지 않는다", async () => {
    const bar = () => screen.queryByRole("progressbar", { name: "목록 불러오는 중" });
    const wait = () => {
      let release = () => {};
      hold = new Promise((resolve) => (release = resolve));
      return () => act(async () => release());
    };
    let release = wait();
    const { ui } = open();
    expect(bar()).toBeInTheDocument();
    await release();
    expect(await screen.findByText("품목 1")).toBeInTheDocument();
    expect(bar()).not.toBeInTheDocument();

    release = wait();
    act(() => void window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(reads).toHaveLength(2));
    expect(bar()).not.toBeInTheDocument();
    await release();

    release = wait();
    await ui.click(screen.getByRole("button", { name: /2쪽|2 ?페이지|page 2/i }));
    await waitFor(() => expect(reads).toHaveLength(3));
    expect(bar()).toBeInTheDocument();
    await release();
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it("읽었는데 줄이 없으면 빈 목록 문구와 0건을 보인다", async () => {
    total = 0;
    open();
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(screen.getByText("총 0건")).toBeInTheDocument();
  });

  it("인터넷이 끊겨 읽지 못하면 까닭을 알리고, 다시 연결되면 저절로 읽는다", async () => {
    onlineManager.setOnline(false);
    open();
    expect(await screen.findByText(OFFLINE)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(reads).toEqual([]);
    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText("품목 1")).toBeInTheDocument();
    expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
  });
});

describe("목록 표의 쪽", () => {
  it("보던 쪽이 없어졌으면 조건을 두고 마지막 쪽으로 옮기며, 뒤로 가면 앞 화면으로 간다", async () => {
    const { router } = open("/list?type=A&page=9");
    expect(await screen.findByText("품목 101")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?type=A&page=3");
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    await act(() => router.navigate(-1));
    expect(screen.getByText("앞 화면")).toBeInTheDocument();
  });

  it("쪽을 주소에 두지 않는 목록은 onChange로 옮긴다", () => {
    const onChange = vi.fn();
    const list = (
      <ListTable
        label="작은 목록"
        columns={COLUMNS}
        rowCount={0}
        empty={EMPTY}
        pagination={{ count: 12, page: 4, size: 5, sizes: [], onChange }}
      >
        {null}
      </ListTable>
    );
    render(<RouterProvider router={createMemoryRouter([{ path: "/", element: list }])} />);
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ page: "3" });
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it("한 페이지 건수는 20·50·100·200이고(기본 50), 고르면 그만큼 첫 쪽부터 읽는다", async () => {
    const { router, ui } = open("/list?page=2");
    await screen.findByText("품목 51");
    await ui.click(screen.getByRole("combobox", { name: "한 페이지" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["20건", "50건", "100건", "200건"]);
    await ui.click(options[2]!);
    expect(await screen.findByText("품목 100")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?size=100");
    expect(reads.at(-1)).toEqual({ page: 1, size: 100 });
  });
});

describe("목록 표의 스크롤", () => {
  /** 표의 위 끝이 화면 위에서 얼마나 내려와 있는지. 음수면 스크롤해 지나갔다. */
  let top: number;
  const toStart = vi.fn();
  beforeEach(() => {
    top = -700;
    // jsdom에는 scrollIntoView가 없다.
    Element.prototype.scrollIntoView = toStart;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ top }) as DOMRect,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    toStart.mockReset();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("아래에서 쪽·정렬을 바꾸면 처음 줄부터 보이고, 다시 읽기만 하면 자리를 둔다", async () => {
    const { queryClient, router } = open();
    await screen.findByText("품목 1");
    await act(() => queryClient.invalidateQueries());
    expect(toStart).not.toHaveBeenCalled();
    await act(() => router.navigate("/list?page=2"));
    await screen.findByText("품목 51");
    expect(toStart).toHaveBeenCalledTimes(1);
    await act(() => router.navigate("/list?sort=name%2Cdesc"));
    expect(toStart).toHaveBeenCalledTimes(2);
  });

  it("뒤로 가면 브라우저가 돌려놓은 자리를 옮기지 않는다", async () => {
    const { router } = open();
    await screen.findByText("품목 1");
    await act(() => router.navigate("/list?page=2"));
    await screen.findByText("품목 51");
    toStart.mockClear();
    await act(() => router.navigate(-1));
    await screen.findByText("품목 1");
    expect(toStart).not.toHaveBeenCalled();
  });

  it("표의 처음이 이미 보이면 화면을 움직이지 않는다", async () => {
    top = 269;
    const { router } = open();
    await screen.findByText("품목 1");
    await act(() => router.navigate("/list?keyword=UPS"));
    expect(toStart).not.toHaveBeenCalled();
  });

  it("폭에 다 들어가면 표 안에서 스크롤하지 않고, 넘치면 가로로만 스크롤한다", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(0);
    const first = open();
    const box = () => screen.getByRole("table", { name: "품목 목록" }).parentElement!;
    await screen.findByText("품목 1");
    expect(box()).toHaveStyle({ overflowX: "visible" });
    first.unmount();
    width.mockReturnValue(1600);
    open();
    await screen.findByText("품목 1");
    expect(box()).toHaveStyle({ overflowX: "auto" });
    expect(box()).toHaveStyle({ maxHeight: "none" });
  });

  it.each([
    ["한 줄로 들어가면 접지 않는다", [900, 800, 700], "0", "visible"],
    ["안 들어가면 이름과 시각을 접는다", [1600, 900, 800], "1", "visible"],
    ["그래도 안 들어가면 긴 번호까지 접는다", [1600, 1200, 900], "2", "visible"],
    ["끝내 안 들어가면 번호는 한 줄로 두고 옆으로 민다", [1600, 1200, 1100], "1", "auto"],
  ])("%s", async (_, widths, fold, overflowX) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return widths[Number(this.dataset.fold ?? 0)]!;
    });
    open();
    await screen.findByText("품목 1");
    const table = screen.getByRole("table", { name: "품목 목록" });
    expect(table).toHaveAttribute("data-fold", fold);
    expect(table.parentElement).toHaveStyle({ overflowX });
  });
});

describe("목록 표의 머리와 줄", () => {
  it("버튼만 있는 열의 머리는 '동작'으로 읽히고, 숫자 열은 머리와 본문이 오른쪽이다", async () => {
    total = 1;
    open();
    const row = (await screen.findByText("품목 1")).closest("tr")!;
    const heads = screen.getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual(["이름", "수량", "동작"]);
    const [name, quantity] = within(row).getAllByRole("cell");
    const right = { textAlign: "right" };
    expect(heads[1]).toHaveStyle(right);
    expect(quantity).toHaveStyle(right);
    expect(heads[0]).not.toHaveStyle(right);
    expect(name).not.toHaveStyle(right);
  });

  it("고르기 열의 머리와 줄은 칸의 빈 자리를 눌러도 바뀌고, 줄을 누른 것으로 보지 않는다", async () => {
    const all = vi.fn();
    const row = vi.fn();
    const router = createMemoryRouter(
      [
        {
          path: "/",
          element: (
            <ListTable
              label="목록"
              rowCount={1}
              empty="없음"
              columns={[
                {
                  key: "pick",
                  label: "",
                  pick: { label: "모두 고르기", checked: false, onChange: all },
                },
                { label: "이름" },
              ]}
            >
              <ListRow to="/detail">
                <PickCell label="가 고르기" checked onChange={row} />
                <TableCell>가</TableCell>
              </ListRow>
            </ListTable>
          ),
        },
        { path: "/detail", element: <p>상세</p> },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("checkbox", { name: "모두 고르기" }).closest("th")!);
    expect(all.mock.calls).toEqual([[true]]);
    await ui.click(screen.getByRole("checkbox", { name: "모두 고르기" }));
    expect(all.mock.calls).toEqual([[true], [true]]);
    await ui.click(screen.getByRole("checkbox", { name: "가 고르기" }).closest("td")!);
    expect(row.mock.calls).toEqual([[false]]);
    expect(router.state.location.pathname).toBe("/");
  });

  it("LongCell은 줄이고 전체를 title로 보이며, wrap이면 줄을 바꿔 다 보인다", () => {
    render(
      <table>
        <tbody>
          <tr>
            <LongCell text="긴 메모" />
            <LongCell wrap text="긴 제품 이름" maxWidth={180} />
          </tr>
        </tbody>
      </table>,
    );
    const short = screen.getByRole("cell", { name: "긴 메모" });
    expect(short).toHaveAttribute("title", "긴 메모");
    expect(short).toHaveStyle({ whiteSpace: "nowrap", textOverflow: "ellipsis" });
    const wrapped = screen.getByRole("cell", { name: "긴 제품 이름" });
    expect(wrapped).not.toHaveAttribute("title");
    expect(wrapped).toHaveStyle({ whiteSpace: "normal", maxWidth: "180px", minWidth: "120px" });
  });

  it("머리를 누르면 방향이 뒤집히고 첫 쪽으로 간다", async () => {
    const { router, ui } = open("/list?page=3");
    await screen.findByText("품목 101");
    const head = screen.getByRole("columnheader", { name: "이름" });
    expect(head).toHaveAttribute("aria-sort", "ascending");
    await ui.click(within(head).getByRole("button", { name: "이름" }));
    await waitFor(() => expect(head).toHaveAttribute("aria-sort", "descending"));
    expect(router.state.location.search).toBe("?sort=name%2Cdesc");
  });

  it("줄을 누르면 상세로 가고, 줄 안의 버튼이나 줄에서 연 창을 누르면 가지 않는다", async () => {
    const { ui } = open();
    const row = (await screen.findByText("품목 1")).closest("tr")!;
    await ui.click(within(row).getByRole("button", { name: "지우기" }));
    expect(screen.queryByText("품목 상세")).not.toBeInTheDocument();
    await ui.click(screen.getByText("줄에서 연 창"));
    expect(screen.queryByText("품목 상세")).not.toBeInTheDocument();
    await ui.click(screen.getByText("품목 1"));
    expect(await screen.findByText("품목 상세")).toBeInTheDocument();
  });
});

describe("열의 뜻", () => {
  function Hinted({ onSort }: { onSort: (field: string) => void }) {
    return (
      <ListTable
        label="재고"
        columns={[
          { label: "제품", sort: "name", hint: "Item Code 순입니다." },
          { label: "배정 가능", numeric: true, hint: "새로 배정할 수 있는 수량입니다." },
          { label: <b>직접 그린 머리</b>, key: "직접", hint: "그리지 않는 뜻" },
          { label: "합계", numeric: true },
        ]}
        rowCount={0}
        empty={EMPTY}
        sort={{ field: "name", dir: "asc", onSort }}
      >
        {null}
      </ListTable>
    );
  }

  it("뜻이 있는 머리는 이름 그대로 읽히고 뜻은 설명이다. 정렬 머리는 정렬 단추가 뜻을 갖는다", async () => {
    const onSort = vi.fn();
    const router = createMemoryRouter([{ path: "/", element: <Hinted onSort={onSort} /> }]);
    render(<RouterProvider router={router} />);
    const ui = userEvent.setup();

    const sortButton = screen.getByRole("button", { name: "제품" });
    expect(sortButton).toHaveAccessibleDescription("Item Code 순입니다.");
    await ui.click(sortButton);
    expect(onSort).toHaveBeenCalledWith("name");

    const head = screen.getByRole("columnheader", { name: "배정 가능" });
    expect(within(head).getByText("배정 가능")).toHaveAccessibleDescription(
      "새로 배정할 수 있는 수량입니다.",
    );
    await ui.hover(within(head).getByText("배정 가능"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("새로 배정할 수 있는 수량입니다.");

    // 이름을 직접 그린 열은 뜻을 스스로 그린다. 겹쳐 달지 않는다.
    expect(screen.getByText("직접 그린 머리")).not.toHaveAccessibleDescription();
    expect(
      screen.getByRole("columnheader", { name: "직접 그린 머리" }).querySelector("[title]"),
    ).toBeNull();
    expect(
      screen.getByRole("columnheader", { name: "합계" }).querySelector("[tabindex]"),
    ).toBeNull();
  });
});
