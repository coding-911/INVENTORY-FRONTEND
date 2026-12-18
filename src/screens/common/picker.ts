import { useEffect, useRef, type KeyboardEvent } from "react";

interface PickerList {
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

/**
 * 고르기 칸(Autocomplete)이 목록을 기다리고, 없고, 못 읽었을 때의 공통 속성. 못 읽었으면 맞는 것이 없다고 하지 않고
 * 그렇게 알리며, 칸을 다시 열면 다시 읽는다. none은 맞는 것이 없을 때의 문구다.
 */
export function pickerList(list: PickerList, none: string) {
  return {
    loading: list.isFetching,
    loadingText: "찾는 중…",
    noOptionsText: list.isError ? "목록을 불러오지 못했습니다. 칸을 닫았다 다시 열어 주세요" : none,
    onOpen: () => {
      if (list.isError && !list.isFetching) void list.refetch();
    },
  };
}

interface ExactEnterList<T> {
  isFetching: boolean;
  data?: { items?: T[] };
}

/**
 * 코드를 끝까지 치고 Enter를 누르면(바코드 스캐너 포함) 기다리지 않고 그 글자로 찾고, 결과가 온 뒤 코드가 똑같은 것이
 * 하나뿐이면 고른다. 목록에서 화살표로 고른 것은 그대로 고르고, 똑같은 것이 없거나 여럿이면 목록만 보인다.
 * 고르기 칸의 onKeyDown에 붙인다. setKeyword는 칸이 300ms 기다렸다 쓰는 검색어다.
 */
export function useExactEnter<T>({
  input,
  keyword,
  setKeyword,
  list,
  codeOf,
  onPick,
}: {
  input: string;
  keyword: string;
  setKeyword: (keyword: string) => void;
  list: ExactEnterList<T>;
  codeOf: (option: T) => string | undefined;
  onPick: (option: T) => void;
}) {
  // 화면에 보이는 값이 아니라 결과를 기다리는 표시라 상태 대신 ref에 둔다.
  const pending = useRef<string | null>(null);
  const items = list.data?.items;
  const pickExact = (text: string) => {
    pending.current = null;
    const same = (items ?? []).filter(
      (option) => (codeOf(option) ?? "").toLowerCase() === text.toLowerCase(),
    );
    const [only, ...more] = same;
    if (only !== undefined && more.length === 0) onPick(only);
  };
  useEffect(() => {
    const text = pending.current;
    if (text === null) return;
    // 그 사이 다른 것을 고르거나 더 쳤으면 그만둔다.
    if (input.trim() !== text) {
      pending.current = null;
      return;
    }
    if (keyword === text && !list.isFetching) pickExact(text);
    // pickExact는 렌더마다 새로 만들어지는 함수라 넣지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, keyword, list.isFetching, items]);
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const text = input.trim();
    if (!text) return;
    pending.current = text;
    // 이미 그 글자로 찾아 둔 결과가 있으면 바로 고른다.
    if (keyword === text && !list.isFetching) pickExact(text);
    else setKeyword(text);
  };
}
