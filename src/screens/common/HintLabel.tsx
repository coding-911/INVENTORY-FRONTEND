import { Box, ClickAwayListener, Tooltip } from "@mui/material";
import {
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";

/** 뜻이 있는 글자의 표시: 점선 밑줄과 도움말 커서. 정렬 머리처럼 이미 누를 수 있는 것 안에서는 이것만 쓴다. */
export const HINT_UNDERLINE = {
  textDecoration: "underline dotted",
  textUnderlineOffset: 3,
  cursor: "help",
} as const;

/**
 * 뜻 보이기(도움말). 마우스를 올리거나 키보드로 포커스를 두면 보인다. 손가락으로 한 번 누르면 열리고, 다시 누르거나 바깥을
 * 누르거나 Esc를 누르면 닫힌다. 손가락으로 눌러 뜻을 열 때는 그 누름이 목록 줄 이동·펼치기로 올라가지 않는다(마우스로 누르면
 * 전처럼 줄이 열린다). 손가락인지는 누른 포인터로 정해, 터치 화면이 있는 노트북에서도 같다. 자식은 props와 ref를 받는 요소여야 한다.
 */
export function HintTooltip({ hint, children }: { hint: string; children: ReactElement }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const byTouch = useRef(false);
  return (
    <ClickAwayListener
      onClickAway={() => setPinned(false)}
      mouseEvent={pinned ? "onPointerDown" : false}
      touchEvent={false}
    >
      <Tooltip
        title={hint}
        describeChild
        open={pinned || hovered}
        onOpen={() => setHovered(true)}
        onClose={(event) => {
          setHovered(false);
          if (event.type === "keydown") setPinned(false);
        }}
        onPointerDown={(event: PointerEvent) => {
          byTouch.current = event.pointerType === "touch";
        }}
        onClick={(event: MouseEvent) => {
          if (!byTouch.current) return;
          event.stopPropagation();
          setHovered(false);
          setPinned(!pinned);
        }}
      >
        {children}
      </Tooltip>
    </ClickAwayListener>
  );
}

/**
 * 뜻이 있는 이름(열 머리·상세 칸 이름). 이름은 그대로 두고(뜻은 aria-describedby·title) 점선 밑줄로 뜻이 있음을 보인다.
 * 뜻은 HintTooltip으로 보인다. 문구는 모듈의 help나 common/glossary.ts에서 가져온다.
 */
export function HintLabel({ label, hint }: { label: ReactNode; hint: string }) {
  return (
    <HintTooltip hint={hint}>
      <Box component="span" tabIndex={0} sx={HINT_UNDERLINE}>
        {label}
      </Box>
    </HintTooltip>
  );
}
