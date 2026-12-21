import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
  useParams,
  type RouteObject,
} from "react-router";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/errors";
import { PageHeader } from "./PageHeader";
import { QueryState } from "./QueryState";
import {
  FRESH_START,
  GOING_BACK,
  readRecent,
  TrailProvider,
  useCancelTo,
  useLeaveDeleted,
} from "./trail";

// 화면 머리의 "← " 링크가 갈 곳과 최근 본 것.

const id = (n: number) => `0195f0b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
const PROJECT = `/projects/${id(1)}`;
const DOCUMENT = `/trade-documents/${id(2)}`;
const EQUIPMENT = `/equipment/${id(3)}`;
const TITLES: Record<string, string> = {
  [id(1)]: "서울 데이터센터",
  [id(2)]: "발주서 PO-1",
  [id(3)]: "SN-1",
  [id(20)]: "처리 취소 ST-2",
  [id(21)]: "위치 옮기기 ST-1",
};
const titleOf = (of: string) => TITLES[of] ?? `이름 ${of.slice(-2)}`;

function Detail({ back }: { back: { to: string; label: string } }) {
  const { id: of = "" } = useParams();
  const name = of === id(4) ? "UPS-1 (시리얼 미확인)" : undefined;
  return <PageHeader title={titleOf(of)} name={name} back={back} />;
}

/** 실제 상세 화면처럼 읽은 뒤에 머리를 그린다. */
function ReadDetail() {
  const { id: of = "" } = useParams();
  const query = useQuery({
    queryKey: ["partner", of],
    queryFn: () =>
      new Promise<string>((done, fail) =>
        setTimeout(
          () => (of === id(51) ? fail(new ApiError(404, "NOT_FOUND", "")) : done(titleOf(of))),
          20,
        ),
      ),
    retry: false,
  });
  const back = { to: "/partners", label: "거래처 목록" };
  return (
    <QueryState query={query} notFound="없는 거래처입니다." back={back}>
      {(title) => <PageHeader title={title} back={back} />}
    </QueryState>
  );
}

/** 장비에서 여는 처리 화면. 머리에 "← " 링크가 없고 취소만 있다. */
function Repair() {
  const to = useCancelTo("/stock");
  return (
    <Link to={to} state={GOING_BACK}>
      취소
    </Link>
  );
}

function Removable() {
  const leave = useLeaveDeleted("/stock/loans");
  return <button onClick={leave}>삭제</button>;
}

function Inner({ of, label }: { of: string; label: string }) {
  const { id: at = "" } = useParams();
  return <PageHeader title="수정" back={{ to: `${of}/${at}`, label }} />;
}

const PROJECTS = { to: "/projects", label: "프로젝트 목록" };
const DOCUMENTS = { to: "/trade-documents", label: "거래 문서 목록" };
const HISTORY = { to: "/stock/transactions", label: "처리 이력" };
const screens: RouteObject[] = [
  { path: "/", element: <PageHeader title="홈" /> },
  { path: "/projects", element: <PageHeader title="프로젝트" /> },
  { path: "/projects/new", element: <PageHeader title="만들기" back={PROJECTS} /> },
  { path: "/projects/:id", element: <Detail back={PROJECTS} /> },
  {
    path: "/projects/:id/comparison",
    element: <Inner of="/projects" label="비교한 프로젝트" />,
  },
  { path: "/trade-documents", element: <PageHeader title="거래 문서" /> },
  // 프로젝트에서 연 문서 만들기처럼 돌아갈 곳이 상세다.
  {
    path: "/trade-documents/new",
    element: <PageHeader title="만들기" back={{ to: PROJECT, label: "프로젝트 상세" }} />,
  },
  { path: "/trade-documents/:id", element: <Detail back={DOCUMENTS} /> },
  {
    path: "/trade-documents/:id/edit",
    element: <Inner of="/trade-documents" label="거래 문서 상세" />,
  },
  {
    path: "/equipment/:id",
    element: <Detail back={{ to: "/equipment", label: "장비 목록" }} />,
  },
  {
    path: "/admin/review/:id",
    element: <Detail back={{ to: "/admin/review", label: "승인·확인 대기함" }} />,
  },
  { path: "/stock/repair-out", element: <Repair /> },
  { path: "/stock/transactions/:id", element: <Detail back={HISTORY} /> },
  { path: "/stock/loans/:id", element: <Removable /> },
  { path: "/partners/:id", element: <ReadDetail /> },
  // 상세 자리에 뜬 오류 화면. 돌아갈 곳이 없다.
  { path: "/products/:id", element: <PageHeader title="화면을 보여 주지 못했습니다" /> },
  // 나머지 목록 화면.
  { path: "*", element: <PageHeader title="목록" /> },
];

function open(path: string, userId = "kim", canApprove = false) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <TrailProvider userId={userId} canApprove={canApprove}>
            <Outlet />
          </TrailProvider>
        ),
        children: screens,
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    router,
    go: (to: string | number, options?: { replace?: boolean; state?: unknown }) =>
      act(async () => {
        await (typeof to === "number" ? router.navigate(to) : router.navigate(to, options));
      }),
  };
}

const back = () => screen.getByRole("link", { name: /^← / });
const expectBack = (name: string, to: string) => {
  expect(back().textContent).toBe(`← ${name}`);
  expect(back()).toHaveAttribute("href", to);
};

describe("돌아갈 목록", () => {
  it("상세에서 목록으로 돌아가면 보던 조건과 쪽이 그대로다", async () => {
    const { go, router } = open("/projects");
    await go("/projects?status=ACTIVE&page=3");
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects?status=ACTIVE&page=3");
    await userEvent.setup().click(back());
    expect(router.state.location.search).toBe("?status=ACTIVE&page=3");
  });

  it("메뉴로 목록을 새로 열면 앞서 보던 조건은 잊는다", async () => {
    const { go } = open("/projects?status=ACTIVE");
    await go(PROJECT);
    await go("/projects");
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects");
  });

  it("목록을 거치지 않고 열면 조건 없는 목록으로 간다", () => {
    open(PROJECT);
    expectBack("프로젝트 목록", "/projects");
  });

  it("전에 보던 조건이 있어도 홈에서 열면 조건 없는 목록으로 간다", async () => {
    const { go } = open("/projects?status=ACTIVE");
    await go("/");
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects");
  });

  it("목록에서 연 만들기는 보던 조건으로, 만든 것은 조건 없는 목록으로 돌아간다", async () => {
    const { go } = open("/projects?status=CLOSED");
    await go("/projects/new");
    expectBack("프로젝트 목록", "/projects?status=CLOSED");
    await go(PROJECT, { replace: true });
    expectBack("프로젝트 목록", "/projects");
  });

  it("상세에서 연 만들기를 취소하고 돌아와도 보던 조건을 잊지 않는다", async () => {
    const { go } = open("/projects?status=ACTIVE");
    await go(PROJECT);
    await go("/trade-documents/new");
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects?status=ACTIVE");
  });

  it("재고·보증처럼 다른 목록에서 연 상세도 보던 그 목록으로 돌아간다", async () => {
    const { go } = open("/stock?keyword=UPS&page=2");
    await go(EQUIPMENT);
    expectBack("재고", "/stock?keyword=UPS&page=2");
    await go("/admin/cost-changes?targetType=TRADE_DOCUMENT");
    await go(DOCUMENT);
    expectBack("금액 변경 이력", "/admin/cost-changes?targetType=TRADE_DOCUMENT");
  });

  it("브라우저 뒤로 가서 다시 본 조건도 기억한다", async () => {
    const { go } = open("/projects?status=ACTIVE");
    await go("/projects?status=CLOSED");
    await go(-1);
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects?status=ACTIVE");
  });

  it("새로고침해도 조건과 온 곳이 남고, 다른 사람에게는 보이지 않는다", async () => {
    const first = open("/trade-documents?status=DRAFT");
    await first.go(DOCUMENT);
    await first.go(EQUIPMENT);
    cleanup();
    const again = open(EQUIPMENT);
    expectBack("발주서 PO-1", DOCUMENT);
    await again.go(-1);
    await again.go(DOCUMENT);
    cleanup();
    open(DOCUMENT);
    expectBack("거래 문서 목록", "/trade-documents?status=DRAFT");
    cleanup();
    open(DOCUMENT, "lee");
    expectBack("거래 문서 목록", "/trade-documents");
  });

  it("저장한 값이 깨졌으면 처음부터 시작한다", () => {
    sessionStorage.setItem("trail.kim", `{"${PROJECT}":{"a":1}}`);
    localStorage.setItem("recent.kim", "{깨짐");
    open(PROJECT);
    expectBack("프로젝트 목록", "/projects");
    expect(readRecent("kim")).toHaveLength(1);
  });
});

describe("온 상세로 돌아가기", () => {
  it("상세 A에서 연 B는 A의 이름으로 돌아간다", async () => {
    const { go, router } = open("/projects?status=ACTIVE");
    await go(PROJECT);
    await go(DOCUMENT);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
    await userEvent.setup().click(back());
    expect(router.state.location.pathname).toBe(PROJECT);
    expectBack("프로젝트 목록", "/projects?status=ACTIVE");
  });

  it("B를 목록에서 다시 열면 목록으로 돌아간다", async () => {
    const { go } = open(PROJECT);
    await go(DOCUMENT);
    await go("/trade-documents");
    await go(DOCUMENT);
    expectBack("거래 문서 목록", "/trade-documents");
  });

  it("B의 수정 화면은 B로 돌아가고, 다녀와도 B가 온 곳을 잊지 않는다", async () => {
    const { go } = open(PROJECT);
    await go(DOCUMENT);
    await go(`${DOCUMENT}/edit`);
    expectBack("거래 문서 상세", DOCUMENT);
    // "← " 링크로 돌아가도, 저장하고 돌아가도 같다.
    await userEvent.setup().click(back());
    expectBack("프로젝트 서울 데이터센터", PROJECT);
    await go(`${DOCUMENT}/edit`);
    await go(DOCUMENT, { replace: true });
    expectBack("프로젝트 서울 데이터센터", PROJECT);
  });

  it("제목이 종류를 담은 상세(처리·문서)는 제목만, 나머지는 종류를 붙여 돌아간다", async () => {
    const reversal = `/stock/transactions/${id(20)}`;
    const original = `/stock/transactions/${id(21)}`;
    const { go } = open(reversal);
    await go(original);
    expectBack("처리 취소 ST-2", reversal);
    await go(EQUIPMENT);
    expectBack("위치 옮기기 ST-1", original);
    await go(DOCUMENT);
    expectBack("장비 SN-1", EQUIPMENT);
    await go(PROJECT);
    expectBack("발주서 PO-1", DOCUMENT);
    await go(`/equipment/${id(22)}`);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
  });

  it("상세 안의 화면(비교)에서 연 상세는 그 상세로 돌아간다", async () => {
    const { go } = open(PROJECT);
    await go(`${PROJECT}/comparison`);
    expectBack("비교한 프로젝트", PROJECT);
    await go(DOCUMENT);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
  });

  it("만들기 화면을 닫고 돌아와도 온 곳을 잊지 않는다", async () => {
    const { go } = open(EQUIPMENT);
    await go(PROJECT);
    await go("/trade-documents/new");
    await userEvent.setup().click(screen.getByRole("link", { name: "← 프로젝트 상세" }));
    expectBack("장비 SN-1", EQUIPMENT);
  });

  it("상세에서 시작한 만들기·처리를 끝내면 그 상세로 돌아간다", async () => {
    const { go } = open("/projects?status=ACTIVE");
    await go(PROJECT);
    await go("/trade-documents/new");
    await go(DOCUMENT);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects?status=ACTIVE");

    await go(EQUIPMENT);
    await go("/stock/repair-out");
    await go(`/stock/transactions/${id(7)}`, { replace: true });
    expectBack("장비 SN-1", EQUIPMENT);
  });

  it("검색·알림·메뉴로 새로 연 것은 보던 상세로 돌아가지 않는다", async () => {
    const { go } = open(EQUIPMENT);
    await go(PROJECT, { state: FRESH_START });
    expectBack("프로젝트 목록", "/projects");
    // 바로가기로 연 처리 화면에서 만든 것도 그렇다.
    await go("/trade-documents/new", { state: FRESH_START });
    await go(DOCUMENT);
    expectBack("거래 문서 목록", "/trade-documents");
    // 보고 있는 것을 다시 찾으면 온 곳을 잊지 않는다.
    await go(EQUIPMENT);
    await go(EQUIPMENT, { state: FRESH_START });
    expectBack("발주서 PO-1", DOCUMENT);
  });

  it("처리 화면의 취소는 연 상세나 목록으로, 바로가기로 열었으면 정해진 목록으로 간다", async () => {
    const cancel = () => screen.getByRole("link", { name: "취소" });
    const { go } = open(PROJECT);
    await go(EQUIPMENT);
    await go("/stock/repair-out");
    await userEvent.setup().click(cancel());
    // 다녀와도 그 상세가 온 곳을 잊지 않는다.
    expectBack("프로젝트 서울 데이터센터", PROJECT);
    await go("/stock?keyword=UPS");
    await go("/stock/repair-out");
    expect(cancel()).toHaveAttribute("href", "/stock?keyword=UPS");
    await go("/stock/repair-out", { state: FRESH_START });
    expect(cancel()).toHaveAttribute("href", "/stock");
  });

  it("브라우저 뒤로 앞서 연 처리 화면에 가도 그 대상으로 돌아간다", async () => {
    const other = `/equipment/${id(9)}`;
    const { go } = open(EQUIPMENT);
    await go(`/stock/repair-out?equipment=${id(3)}`);
    await go(other);
    await go(`/stock/repair-out?equipment=${id(9)}`);
    expect(screen.getByRole("link", { name: "취소" })).toHaveAttribute("href", other);
    await go(-2);
    expect(screen.getByRole("link", { name: "취소" })).toHaveAttribute("href", EQUIPMENT);

    // 다른 것을 새로 골랐다가 뒤로 와도 온 곳을 잊지 않는다.
    await go("/stock/repair-out", { state: FRESH_START });
    expect(screen.getByRole("link", { name: "취소" })).toHaveAttribute("href", "/stock");
    await go(-1);
    expect(screen.getByRole("link", { name: "취소" })).toHaveAttribute("href", EQUIPMENT);
  });

  it("지운 뒤에는 온 목록의 조건 그대로 돌아간다", async () => {
    const { go, router } = open("/stock/loans?status=DRAFT");
    await go(`/stock/loans/${id(8)}`);
    await userEvent.setup().click(screen.getByRole("button", { name: "삭제" }));
    expect(router.state.location.pathname + router.state.location.search).toBe(
      "/stock/loans?status=DRAFT",
    );
  });

  it("링크로 A → B → A를 오가도 서로를 가리키지 않는다", async () => {
    const { go } = open("/projects");
    await go(PROJECT);
    await go(DOCUMENT);
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects");
    await go(DOCUMENT);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
  });

  it("A → B → C → A로 세 화면을 돌아도 목록에 닿는다", async () => {
    const { go } = open("/projects");
    await go(PROJECT);
    await go(DOCUMENT);
    await go(EQUIPMENT);
    await go(PROJECT);
    expectBack("프로젝트 목록", "/projects");
  });

  it("브라우저 뒤로·앞으로는 온 곳을 바꾸지 않는다", async () => {
    const { go } = open("/projects");
    await go(PROJECT);
    await go(DOCUMENT);
    await go(-1);
    expectBack("프로젝트 목록", "/projects");
    await go(1);
    expectBack("프로젝트 서울 데이터센터", PROJECT);
  });

  it.each([
    [true, "승인·확인 대기함"],
    [false, "내 요청"],
  ])(
    "대기함에서 바로 연 상세는 보던 조건의 대기함으로 돌아간다(APPROVE %s → %s)",
    async (canApprove, name) => {
      const { go } = open("/admin/review?view=mine", "kim", canApprove);
      await go(EQUIPMENT);
      expectBack(name, "/admin/review?view=mine");
    },
  );

  it("승인·확인 요청에서 연 상세도 그 요청으로 돌아간다. 최근 본 것에는 남기지 않는다", async () => {
    const { go } = open(`/admin/review/${id(9)}`);
    await go(EQUIPMENT);
    expectBack("승인·확인 요청", `/admin/review/${id(9)}`);
    expect(readRecent("kim").map((r) => r.path)).toEqual([EQUIPMENT]);
  });

  it("화면 틀 밖에서도 머리를 그린다", () => {
    const router = createMemoryRouter(
      [{ path: "*", element: <PageHeader title="제목" back={PROJECTS} /> }],
      { initialEntries: [PROJECT] },
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("heading", { name: "제목", level: 1 })).toBeInTheDocument();
    expectBack("프로젝트 목록", "/projects");
    expect(localStorage).toHaveLength(0);
  });
});

describe("최근 본 것", () => {
  it("새것부터, 같은 것은 한 번만 남는다. 목록·만들기·수정 화면은 남지 않는다", async () => {
    const { go } = open(PROJECT);
    await go("/projects");
    await go("/projects/new");
    await go(DOCUMENT);
    await go(`${DOCUMENT}/edit`);
    expect(readRecent("kim")).toEqual([
      { path: DOCUMENT, kind: "거래 문서", title: "발주서 PO-1" },
      { path: PROJECT, kind: "프로젝트", title: "서울 데이터센터" },
    ]);
    await go(PROJECT);
    expect(readRecent("kim").map((r) => r.path)).toEqual([PROJECT, DOCUMENT]);
  });

  it("열 개까지만 남는다", async () => {
    const { go } = open("/");
    for (let n = 11; n <= 22; n += 1) await go(`/projects/${id(n)}`);
    const recent = readRecent("kim");
    expect(recent).toHaveLength(10);
    expect(recent[0]!.path).toBe(`/projects/${id(22)}`);
    expect(recent[9]!.path).toBe(`/projects/${id(13)}`);
  });

  it("사람마다 따로 둔다", () => {
    open(PROJECT, "kim");
    cleanup();
    open(DOCUMENT, "lee");
    expect(readRecent("kim").map((r) => r.path)).toEqual([PROJECT]);
    expect(readRecent("lee").map((r) => r.path)).toEqual([DOCUMENT]);
  });

  it("같은 화면이 다른 대상으로 바뀌는 동안 앞 대상의 제목을 새 주소에 남기지 않는다", async () => {
    const A = `/partners/${id(31)}`;
    const B = `/partners/${id(32)}`;
    const saved: string[] = [];
    const { go } = open(A);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "recent.kim") saved.push(value);
      setItem.call(this, key, value);
    };
    try {
      expect(await screen.findByRole("heading", { name: "이름 31" })).toBeInTheDocument();
      await go(B);
      expect(await screen.findByRole("heading", { name: "이름 32" })).toBeInTheDocument();
      // 둘 다 읽어 둔 것이면 바로 바뀐다.
      await go(A);
      await waitFor(() => expect(readRecent("kim")[0]?.path).toBe(A));
    } finally {
      Storage.prototype.setItem = setItem;
    }
    expect(saved.length).toBeGreaterThanOrEqual(3);
    for (const value of saved) {
      for (const r of JSON.parse(value) as { path: string; title: string }[]) {
        expect(r.title).toBe(r.path === A ? "이름 31" : "이름 32");
      }
    }
  });

  it("지워진 것을 열면 최근 본 것에서 빠진다", async () => {
    const gone = `/partners/${id(51)}`;
    localStorage.setItem(
      "recent.kim",
      JSON.stringify([
        { path: gone, kind: "거래처", title: "지워진 곳" },
        { path: PROJECT, kind: "프로젝트", title: "서울 데이터센터" },
      ]),
    );
    open(gone);
    expect(await screen.findByText("없는 거래처입니다.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "거래처 목록" })).toHaveAttribute("href", "/partners");
    await waitFor(() => expect(readRecent("kim").map((r) => r.path)).toEqual([PROJECT]));
  });

  it("제목만으로 모르는 것은 따로 준 이름으로 남긴다", async () => {
    const { go } = open(`/equipment/${id(4)}`);
    expect(readRecent("kim")[0]!.title).toBe("UPS-1 (시리얼 미확인)");
    await go(DOCUMENT);
    expectBack("장비 UPS-1 (시리얼 미확인)", `/equipment/${id(4)}`);
  });

  it("상세 자리에 뜬 오류 화면은 남기지 않는다", () => {
    open(`/products/${id(41)}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("보여 주지 못했습니다");
    expect(readRecent("kim")).toEqual([]);
  });
});

it("다른 탭에서 다른 사람으로 로그인해 사람만 바뀌면 그 사람의 길로 바꾼다", async () => {
  function Frame() {
    const [userId, setUserId] = useState("kim");
    return (
      <TrailProvider userId={userId}>
        <button onClick={() => setUserId("lee")}>사람 바꾸기</button>
        <PageHeader title="제목" back={PROJECTS} />
      </TrailProvider>
    );
  }
  const router = createMemoryRouter([{ path: "*", element: <Frame /> }], {
    initialEntries: ["/projects?status=ACTIVE"],
  });
  render(<RouterProvider router={router} />);
  await act(async () => {
    await router.navigate(PROJECT);
  });
  expectBack("프로젝트 목록", "/projects?status=ACTIVE");
  await userEvent.setup().click(screen.getByRole("button", { name: "사람 바꾸기" }));
  expectBack("프로젝트 목록", "/projects");
  expect(sessionStorage.getItem("trail.lee")).not.toContain("ACTIVE");
});
