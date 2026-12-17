import { TextField } from "@mui/material";
import { useRef, useState, type KeyboardEvent } from "react";
import { useLocation } from "react-router";

/** 연도를 다 친 날짜("0002-12-01"은 치다 만 것이다). */
const COMPLETE = /^(?:19|20|21)\d\d-\d\d-\d\d$/;

/**
 * 목록의 날짜 조건 칸 (공통 부품 "필터 줄"). 글자 검색 칸처럼 치는 동안에는 걸지 않고, Enter를 누르거나 칸을 떠날 때 건다.
 * 브라우저는 한 글자마다 그때까지의 날짜를 보내서(12월의 "1"에서 1월), 바로 걸면 이어서 칠 수 없다. 달력에서 고른 날짜는 바로
 * 건다. 치다 만 날짜는 걸지 않고 걸린 날짜로 돌아간다.
 *
 * onChange는 주소를 flushSync로 바꿔야 한다. 이 칸을 떠나게 한 누름(정렬·조건 지우기)이 바뀐 조건을 보고 움직이게 한다.
 */
export function DateFilter({
  label,
  value,
  onChange,
  whenEmpty = "",
  max = "9999-12-31",
  error,
  helperText,
}: {
  label: string;
  /** 걸려 있는 날짜. 없으면 "". */
  value: string | undefined;
  onChange: (value: string) => void;
  /** 비우면 대신 걸 날짜. 조건 없이는 볼 수 없는 목록만 준다. */
  whenEmpty?: string;
  /** 기본값은 연도를 네 자리에서 끊어, 이어 친 숫자가 월로 넘어가게 한다. */
  max?: string;
  error?: boolean;
  helperText?: string;
}) {
  const applied = value ?? "";
  const visit = useLocation().key;
  // useSearchText와 같다: 주소가 바뀌면(걸기·조건 지우기·뒤로 가기) 걸린 날짜에서 새로 시작한다.
  const [draft, setDraft] = useState({ visit, date: applied });
  if (draft.visit !== visit) setDraft({ visit, date: applied });
  // 자판으로 고치는 중인지. 아니면 달력에서 고른 것이다.
  const typing = useRef(false);

  /** 칸의 날짜를 건다. 걸 것이 없으면 false. */
  function apply(input: HTMLInputElement): boolean {
    typing.current = false;
    // 다 지웠는지는 칸을 직접 봐야 안다. 첫 자리를 지운 뒤로는 값이 계속 ""라 이벤트가 오지 않는다.
    const cleared = !input.value && !input.validity.badInput;
    const next = cleared ? whenEmpty : COMPLETE.test(input.value) ? input.value : applied;
    // 치다 만 조각은 값이 ""라 state로는 지워지지 않는다.
    if (input.value !== next || input.validity.badInput) input.value = next;
    setDraft({ visit, date: next });
    if (next === applied) return false;
    onChange(next);
    return true;
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const input = event.target as HTMLInputElement;
    if (event.key === "Enter") {
      // 건 것이 있으면 그것으로 찾았다. 없으면 "검색"으로 넘긴다.
      if (apply(input)) event.preventDefault();
      return;
    }
    // 달력을 여는 글쇠.
    const opens = event.key === " " || event.key === "F4" || (event.altKey && event.key !== "Alt");
    if (event.key !== "Tab") typing.current = !opens;
  }

  return (
    <TextField
      label={label}
      type="date"
      value={draft.visit === visit ? draft.date : applied}
      onChange={(event) => {
        setDraft({ visit, date: event.target.value });
        if (!typing.current) apply(event.target as HTMLInputElement);
      }}
      onKeyDown={keyDown}
      onPointerDown={() => {
        typing.current = false;
      }}
      onBlur={(event) => {
        // 다른 창에 다녀오는 것은 떠난 것이 아니다.
        if (document.activeElement !== event.target) apply(event.target as HTMLInputElement);
      }}
      error={error}
      helperText={helperText}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { max } }}
    />
  );
}
