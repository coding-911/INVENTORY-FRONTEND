import { Box, Stack } from "@mui/material";
import type { ReactNode } from "react";
import { COLOR, TOUCH_LINKS } from "../../theme";

/** 처리 화면 머리 아래의 한 줄: 왼쪽에 이번에 처리할 문서, 오른쪽에 그 문서의 동작("다른 문서 고르기"·인쇄). */
export function SubjectBar({ children, actions }: { children?: ReactNode; actions?: ReactNode }) {
  return (
    <Stack
      direction="row"
      sx={{
        minHeight: 40,
        mb: 2,
        py: 0.5,
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: 2,
        borderTop: `1.5px solid ${COLOR.green}`,
        borderBottom: `1px solid ${COLOR.line}`,
      }}
    >
      {children && <Box sx={{ fontWeight: 500, ...TOUCH_LINKS }}>{children}</Box>}
      {actions && (
        <Stack direction="row" spacing={1} sx={{ ml: "auto" }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

/** 상자 없이 선으로 나누는 묶음들의 바깥(표 머리와 같은 초록 윗선). 안의 묶음마다 `RULED_ITEM`을 준다. */
export const RULED = { borderTop: `1.5px solid ${COLOR.green}` } as const;
export const RULED_ITEM = { py: 2, borderBottom: `1px solid ${COLOR.line}` } as const;
/** 이번에 처리할 묶음의 바탕. 비워 둔 묶음과 구분한다. 줄 입력 표의 줄과 같은 색이다. */
export const ruledItem = (active: boolean) =>
  ({ ...RULED_ITEM, px: 1.25, bgcolor: active ? COLOR.openSub : undefined }) as const;
