// 목록 화면이 같이 쓰는 것: 페이지 크기(API 명세서 1.7), 주소의 검색 조건 바꾸기(컨벤션 2절), 시각 표시.

export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [DEFAULT_PAGE_SIZE, 100, 200];

/** 주소의 page·size → API 쿼리 값. 잘못된 값은 기본값. */
export function pageOf(search: URLSearchParams): { page: number; size: number } {
  const size = Number(search.get("size"));
  return {
    page: Math.max(1, Number(search.get("page")) || 1),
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

/** 정렬·페이지 크기가 아닌 조건(필터·검색어)이 주소에 있는지. "조건 지우기"를 보일지 정한다. */
export function hasFilters(search: URLSearchParams): boolean {
  return [...search.keys()].some((key) => !KEEP_ON_CLEAR.includes(key));
}

const KEEP_ON_CLEAR = ["sort", "size", "page"];

/** 조건을 모두 지운 주소 쿼리. 정렬·페이지 크기는 남기고 첫 페이지로 간다. */
export function clearedSearch(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  for (const key of ["sort", "size"]) {
    for (const v of search.getAll(key)) next.append(key, v);
  }
  return next;
}

/** 주소의 "true"/"false" → boolean. 없거나 다른 값이면 undefined(전체). */
export function booleanOf(value: string | null): boolean | undefined {
  return value === "true" ? true : value === "false" ? false : undefined;
}

const dateTime = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" });

export function formatDateTime(value: string | undefined): string {
  return value ? dateTime.format(new Date(value)) : "—";
}
