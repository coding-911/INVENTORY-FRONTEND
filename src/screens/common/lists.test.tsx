import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import {
  booleanOf,
  clearedSearch,
  formatDateTime,
  formatQuantity,
  hasFilters,
  nextSearch,
  pageOf,
  useListSort,
  type ListColumn,
} from "./lists";

const query = (text: string) => new URLSearchParams(text);

describe("목록 주소", () => {
  it("쪽과 건수를 읽고, 잘못된 값이면 첫 쪽과 50건이다", () => {
    expect(pageOf(query("page=3&size=100"))).toEqual({ page: 3, size: 100 });
    for (const bad of ["", "page=0&size=7", "page=-2&size=50", "page=x&size=x"]) {
      expect(pageOf(query(bad))).toEqual({ page: 1, size: 50 });
    }
  });

  it("조건을 바꾸면 첫 쪽으로 가고, 쪽만 바꿀 때는 조건을 둔다. 빈 값은 주소에서 뺀다", () => {
    const now = query("keyword=UPS&type=A&page=3");
    expect(nextSearch(now, { type: ["B", "C"], keyword: "" }).toString()).toBe("type=B&type=C");
    expect(nextSearch(now, { page: "4" }, true).toString()).toBe("keyword=UPS&type=A&page=4");
    expect(now.toString()).toBe("keyword=UPS&type=A&page=3");
  });

  it("조건 지우기는 필터와 쪽만 지우고 정렬·건수·묶어 보기·보기·탭·들어온 곳은 남긴다", () => {
    const kept = "sort=name%2Casc&size=100&groupBy=product&view=board&tab=items&from=home";
    const cleared = clearedSearch(query(`keyword=UPS&type=A&type=B&page=3&${kept}`));
    expect(cleared.toString()).toBe(kept);
  });

  it("보는 방법과 쪽만 있으면 조건이 없는 것이다", () => {
    expect(hasFilters(query("sort=name,asc&size=100&view=board&tab=items&page=2"))).toBe(false);
    expect(hasFilters(query("sort=name,asc&keyword=UPS"))).toBe(true);
  });

  it("예·아니오 조건은 true·false만 읽는다", () => {
    expect(booleanOf("true")).toBe(true);
    expect(booleanOf("false")).toBe(false);
    expect(booleanOf("yes")).toBeUndefined();
    expect(booleanOf(null)).toBeUndefined();
  });
});

describe("목록 정렬 (useListSort)", () => {
  const COLUMNS: ListColumn[] = [
    { label: "이름", sort: "name" },
    { label: "수량", sort: "quantity", numeric: true },
    { label: "만든 때", sort: "createdAt" },
    { label: "업무 날짜", sort: "businessDate" },
    { label: "만료일", sort: "endDate", firstDir: "asc" },
  ];

  function open(path: string) {
    const { result } = renderHook(
      () => ({ sort: useListSort(COLUMNS, "createdAt,desc"), search: useLocation().search }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
        ),
      },
    );
    return {
      sort: () => result.current.sort,
      /** 열의 머리를 누른 뒤의 주소 쿼리. */
      press: (field: string) => {
        act(() => result.current.sort.onSort(field));
        return query(result.current.search);
      },
    };
  }

  it("주소에 정렬이 없으면 서버의 기본 정렬이고, 지금 열을 누르면 방향을 뒤집는다", () => {
    const { sort, press } = open("/");
    expect(sort()).toMatchObject({ field: "createdAt", dir: "desc" });
    expect(press("createdAt").get("sort")).toBe("createdAt,asc");
    expect(sort()).toMatchObject({ field: "createdAt", dir: "asc" });
    expect(press("createdAt").get("sort")).toBe("createdAt,desc");
  });

  it("다른 열은 숫자·시각·날짜면 큰 것부터, 나머지는 가나다순으로 시작한다", () => {
    const { press } = open("/");
    expect(press("name").get("sort")).toBe("name,asc");
    expect(press("quantity").get("sort")).toBe("quantity,desc");
    expect(press("businessDate").get("sort")).toBe("businessDate,desc");
    expect(press("createdAt").get("sort")).toBe("createdAt,desc");
    // 처음 방향을 정한 열
    expect(press("endDate").get("sort")).toBe("endDate,asc");
  });

  it("정렬을 바꾸면 첫 쪽으로 가고 조건은 남는다", () => {
    const { press } = open("/?keyword=UPS&page=4&size=100");
    expect(press("name").toString()).toBe("keyword=UPS&size=100&sort=name%2Casc");
  });
});

describe("목록의 값 표시", () => {
  it("시각은 서울의 24시간 시각으로 보이고 없으면 —", () => {
    expect(formatDateTime("2026-12-01T06:04:59Z")).toBe("2026-12-01 15:04");
    expect(formatDateTime("2026-12-01T15:05:00Z")).toBe("2026-12-02 00:05");
    expect(formatDateTime(undefined)).toBe("—");
  });

  it("수량은 천 단위 쉼표를 넣고, 0은 0으로, 없으면 —", () => {
    expect(formatQuantity(1234567)).toBe("1,234,567");
    expect(formatQuantity(-1200)).toBe("-1,200");
    expect(formatQuantity(0)).toBe("0");
    expect(formatQuantity(undefined)).toBe("—");
    expect(formatQuantity(null)).toBe("—");
  });
});
