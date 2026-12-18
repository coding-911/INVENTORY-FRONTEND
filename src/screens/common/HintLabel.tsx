import { Box, Tooltip } from "@mui/material";
import type { ReactNode } from "react";

/** 뜻이 있는 글자의 표시: 점선 밑줄과 도움말 커서. 정렬 머리처럼 이미 누를 수 있는 것 안에서는 이것만 쓴다. */
export const HINT_UNDERLINE = {
  textDecoration: "underline dotted",
  textUnderlineOffset: 3,
  cursor: "help",
} as const;

/**
 * 뜻이 있는 이름(열 머리·상세 칸 이름). 이름은 그대로 두고(뜻은 aria-describedby·title) 점선 밑줄로 뜻이 있음을 보인다.
 * 마우스를 올리거나 키보드로 포커스를 두면 뜻이 보인다. 문구는 모듈의 help나 common/glossary.ts에서 가져온다.
 */
export function HintLabel({ label, hint }: { label: ReactNode; hint: string }) {
  return (
    <Tooltip title={hint} describeChild>
      <Box component="span" tabIndex={0} sx={HINT_UNDERLINE}>
        {label}
      </Box>
    </Tooltip>
  );
}
