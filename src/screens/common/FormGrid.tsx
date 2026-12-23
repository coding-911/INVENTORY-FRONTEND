import { Box } from "@mui/material";
import type { ReactNode } from "react";

/**
 * 기준 정보 폼의 칸 격자. 태블릿부터 세 칸으로 놓아 아래 표와 양 끝을 맞춘다. 순서는 왼쪽에서 오른쪽, 위에서 아래라 Tab 순서와
 * 같다. 긴 칸은 sx에 `SPAN_2`·`SPAN_ALL`을 준다. 휴대폰 폭에서는 세로로 쌓는다.
 */
export function FormGrid({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: "grid",
        gap: 2,
        alignItems: "start",
        gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(3, minmax(0, 1fr))" },
        "&& > *": { minWidth: 0, width: "100%" },
      }}
    >
      {children}
    </Box>
  );
}

export const SPAN_2 = { gridColumn: { sm: "span 2" } } as const;
export const SPAN_ALL = { gridColumn: "1 / -1" } as const;
