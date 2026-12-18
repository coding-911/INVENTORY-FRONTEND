import { useEffect, useRef, useState, type KeyboardEvent } from "react";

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
 * 하나뿐이면 고르고 목록을 닫는다. 목록에서 화살표·마우스로 짚은 것은 MUI가 그대로 고르고, 똑같은 것이 없거나 여럿이면
 * 목록만 보인다. 고르거나 결과를 기다리는 Enter는 둘러싼 폼(목록 필터)을 보내지 않는다. 보내면 고르기 전 값으로 덮어쓴다.
 * 돌려준 open·onOpen·onClose·onKeyDown을 고르기 칸(Autocomplete)에 넘긴다. setKeyword는 칸이 300ms 기다렸다 쓰는
 * 검색어이고, onOpen은 칸을 열 때 함께 할 일(pickerList의 onOpen)이다.
 */
export function useExactEnter<T>({
  input,
  keyword,
  setKeyword,
  list,
  codeOf,
  onPick,
  onOpen,
}: {
  input: string;
  keyword: string;
  setKeyword: (keyword: string) => void;
  list: ExactEnterList<T>;
  codeOf: (option: T) => string | undefined;
  onPick: (option: T) => void;
  onOpen?: () => void;
}) {
  // Enter로 고르면 MUI는 목록을 닫지 않는다. 열어 두면 고른 이름으로 바뀐 칸이 상관없는 목록을 띄워 아래 칸을 덮는다.
  const [open, setOpen] = useState(false);
  // 화면에 보이는 값이 아니라 결과를 기다리는 표시라 상태 대신 ref에 둔다.
  const pending = useRef<string | null>(null);
  const items = list.data?.items;
  const ready = (text: string) => keyword === text && !list.isFetching;
  const exactOf = (text: string) => {
    const same = (items ?? []).filter(
      (option) => (codeOf(option) ?? "").toLowerCase() === text.toLowerCase(),
    );
    return same.length === 1 ? same[0] : undefined;
  };
  const pick = (option: T) => {
    onPick(option);
    setOpen(false);
  };
  useEffect(() => {
    const text = pending.current;
    if (text === null) return;
    // 그 사이 다른 것을 고르거나 더 쳤으면 그만둔다.
    if (input.trim() !== text) {
      pending.current = null;
      return;
    }
    if (!ready(text)) return;
    pending.current = null;
    const only = exactOf(text);
    if (only !== undefined) pick(only);
    // ready·exactOf·pick은 렌더마다 새로 만들어지는 함수라 넣지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, keyword, list.isFetching, items]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    // 짚은 항목이 있으면 MUI가 그것을 고르고 닫는다. 여기서도 고르면 값이 두 번 바뀐다.
    if (open && (event.target as HTMLElement).getAttribute("aria-activedescendant")) return;
    const text = input.trim();
    if (!text) return;
    if (!ready(text)) {
      event.preventDefault();
      pending.current = text;
      setKeyword(text);
      return;
    }
    pending.current = null;
    const only = exactOf(text);
    // 고를 것이 없으면 Enter를 원래대로 둔다(목록 필터면 검색).
    if (only === undefined) return;
    event.preventDefault();
    pick(only);
  };
  return {
    open,
    onOpen: () => {
      onOpen?.();
      setOpen(true);
    },
    onClose: () => setOpen(false),
    onKeyDown,
  };
}
