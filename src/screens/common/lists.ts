import { useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";

// 목록 화면이 같이 쓰는 것: 페이지 크기(API 명세서 1.7), 주소의 검색 조건 바꾸기(컨벤션 2절), 정렬, 시각·수량 표시.

export interface ListColumn {
  /** 버튼만 있는 열은 ""로 둔다. 화면 읽기 프로그램에는 "동작"으로 읽힌다. */
  label: ReactNode;
  /** 정렬할 수 있으면 API의 정렬 항목 이름. */
  sort?: string;
  /** 처음 눌렀을 때의 방향. 없으면 날짜·시각·숫자는 큰 것(최근)부터, 나머지는 가나다순. */
  firstDir?: "asc" | "desc";
  /** 숫자 열. 머리와 본문 칸을 오른쪽으로 맞춘다. */
  numeric?: boolean;
  /**
   * 한 줄로는 표가 안 들어가 글자를 접을 때 이 열을 어떻게 접을지. code(문서 번호·시리얼·코드)는 끝까지 한 줄로 두다가 그래도
   * 안 들어가면 접고, date(날짜·시각)는 날짜와 시각 사이에서만 접는다. 없으면 낱말 사이에서 접는다.
   */
  kind?: "code" | "date";
  /** 같은 이름의 열이 있으면 key. */
  key?: string;
  /** 열 이름(글자)의 뜻. 머리에 점선 밑줄을 긋고 마우스를 올리거나 포커스를 두면 보인다(HintLabel). */
  hint?: string;
  /** 고르기 열의 "모두 고르기". 머리 칸을 PickCell로 그려 칸의 빈 자리를 눌러도 바뀐다. 고를 줄이 없으면 주지 않는다. */
  pick?: PickAll;
  /** 오른쪽에 붙여 두는 동작 열(마지막 열). 본문 칸에는 화면이 `stickyActionCell`을 준다. */
  sticky?: boolean;
}

export interface PickAll {
  /** 체크박스의 읽는 이름. 예: "이 쪽 장비 모두 고르기". */
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [20, DEFAULT_PAGE_SIZE, 100, 200];

/** 주소의 page·size → API 쿼리 값. 잘못된 값은 기본값. */
export function pageOf(search: URLSearchParams): { page: number; size: number } {
  const size = Number(search.get("size"));
  const page = Number(search.get("page"));
  return {
    page: Number.isInteger(page) ? Math.max(1, page) : 1,
    size: PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE,
  };
}

/** 검색 조건을 바꾼 새 주소 쿼리. 조건을 바꾸면 첫 페이지로 가고, 페이지만 바꿀 때는 keepPage. */
export function nextSearch(
  search: URLSearchParams,
  changes: Record<string, string | string[] | undefined>,
  keepPage = false,
): URLSearchParams {
  const next = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    next.delete(key);
    for (const v of Array.isArray(value) ? value : [value]) {
      if (v) next.append(key, v);
    }
  }
  if (!keepPage) next.delete("page");
  return next;
}

/**
 * 필터가 아니라 같은 목록을 보는 방법인 주소 값: 정렬·페이지 크기·묶어 보기·보기 전환·탭·들어온 곳. 조건을 지워도 남긴다
 * (보기가 바뀌면 남은 정렬과 어긋난다).
 */
const KEEP_ON_CLEAR = ["sort", "size", "groupBy", "view", "tab", "from"];

/** 조건(필터·검색어)이 주소에 있는지. "조건 지우기"를 보일지 정한다. */
export function hasFilters(search: URLSearchParams): boolean {
  return [...search.keys()].some((key) => key !== "page" && !KEEP_ON_CLEAR.includes(key));
}

/** 조건을 모두 지운 주소 쿼리. 보는 방법은 남기고 첫 페이지로 간다. */
export function clearedSearch(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  for (const key of KEEP_ON_CLEAR) {
    for (const v of search.getAll(key)) next.append(key, v);
  }
  return next;
}

export interface ListSort {
  field?: string;
  dir: "asc" | "desc";
  onSort: (field: string) => void;
}

/**
 * 주소의 sort("항목,방향")로 목록을 정렬한다. ListTable의 sort에 그대로 넘긴다. 지금 열을 누르면 방향을 뒤집고, 다른 열은
 * 그 열의 firstDir로 시작한다. defaultSort는 주소에 없을 때 서버가 쓰는 정렬이다. 글자 검색 칸이 있는 목록은 그 changes를 넘겨,
 * 치고 아직 "검색"을 누르지 않은 글자도 정렬과 함께 건다.
 */
export function useListSort(
  columns: readonly ListColumn[],
  defaultSort: string,
  changes?: SearchText["changes"],
): ListSort {
  const [search, setSearch] = useSearchParams();
  const [field, direction] = (search.get("sort") ?? defaultSort).split(",");
  const dir = direction?.toLowerCase() === "desc" ? "desc" : "asc";
  return {
    field,
    dir,
    onSort: (next) => {
      const column = columns.find((c) => c.sort === next);
      const first =
        column?.firstDir ?? (column?.numeric || /(At|Date)$/.test(next) ? "desc" : "asc");
      const to = next !== field ? first : dir === "asc" ? "desc" : "asc";
      setSearch(nextSearch(search, { ...changes, sort: `${next},${to}` }));
    },
  };
}

export interface SearchText {
  /** 칸에 보이는 글자. */
  text: string;
  setText: (text: string) => void;
  /** 칸의 글자를 주소에 넣는 변경. nextSearch에 다른 조건과 함께 넘긴다. */
  changes: Record<string, string | undefined>;
}

/**
 * 글자 검색 칸의 값. 주소의 key에서 시작하고, 주소가 바뀌면(메뉴로 다시 열기·뒤로 가기·조건 지우기·쪽 넘기기) 주소의 값으로
 * 돌아간다. 그래서 칸에 보이는 글자와 걸린 조건이 늘 같다. 고르는 칸을 바꿀 때는 changes를 함께 넘겨, 치고 아직 "검색"을
 * 누르지 않은 글자도 같이 건다.
 */
export function useSearchText(key: string): SearchText {
  const [search] = useSearchParams();
  const visit = useLocation().key;
  const applied = search.get(key) ?? "";
  const [typed, setTyped] = useState({ visit, text: applied });
  const text = typed.visit === visit ? typed.text : applied;
  // 옮긴 곳마다 새로 시작한다. 두면 뒤로 갔다가 앞으로 올 때 걸지 않은 글자가 되살아난다.
  if (typed.visit !== visit) setTyped({ visit, text: applied });
  return {
    text,
    setText: (next) => setTyped({ visit, text: next }),
    changes: { [key]: text.trim() || undefined },
  };
}

/** 주소의 "true"/"false" → boolean. 없거나 다른 값이면 undefined(전체). */
export function booleanOf(value: string | null): boolean | undefined {
  return value === "true" ? true : value === "false" ? false : undefined;
}

// sv-SE의 short는 "2026-12-01 15:04"다(24시간, 0을 채움). 업무 날짜와 같은 모양이라 한 줄에 섞여도 같다.
const dateTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Seoul",
});

/** 시각 → "2026-12-01 15:04"(서울). 없으면 "—". */
export function formatDateTime(value: string | undefined): string {
  return value ? dateTime.format(new Date(value)) : "—";
}

/** 수량 → 천 단위 쉼표. 없으면 "—"(0은 "0"). */
export function formatQuantity(value: number | undefined | null): string {
  return value === undefined || value === null ? "—" : value.toLocaleString("ko-KR");
}

/** 수량과 제품 단위 → "1,200 EA". 단위가 없거나 수량이 없으면 formatQuantity와 같다. 상세·처리 화면용. */
export function formatQuantityUnit(
  value: number | undefined | null,
  unit: string | undefined | null,
): string {
  const quantity = formatQuantity(value);
  const u = unit?.trim();
  return u && quantity !== "—" ? `${quantity} ${u}` : quantity;
}
