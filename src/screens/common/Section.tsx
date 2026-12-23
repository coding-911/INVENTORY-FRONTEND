import { Box, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { TOUCH_LINKS } from "../../theme";

/**
 * 상세 화면의 구역 (docs/screens/components.md). 제목(h2) 옆에 보기 전환이나 합계, 오른쪽 끝에 동작을 두고 아래에 내용을 둔다.
 * 구역 사이는 가로선 없이 `Sections`의 여백으로 나눈다.
 */
export function Section({
  label,
  title = label,
  beside,
  actions,
  children,
}: {
  /** 구역의 읽는 이름. */
  label: string;
  /** 제목이 글자만이 아닐 때(뜻이 붙은 이름 등). */
  title?: ReactNode;
  beside?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box component="section" aria-label={label} sx={{ minWidth: 0 }}>
      <Stack
        direction="row"
        sx={{
          minHeight: 36,
          mb: 0.5,
          alignItems: "center",
          flexWrap: "wrap",
          columnGap: 2.25,
          ...TOUCH_LINKS,
        }}
      >
        <Typography variant="h6" component="h2">
          {title}
        </Typography>
        {beside}
        {actions && (
          <Stack direction="row" sx={{ ml: "auto", gap: 1, alignItems: "center" }}>
            {actions}
          </Stack>
        )}
      </Stack>
      <Stack spacing={1.5} sx={{ "& > dl": { mb: 0 } }}>
        {children}
      </Stack>
    </Box>
  );
}

/** 구역들을 세로로 놓는 상자. */
export function Sections({ children }: { children: ReactNode }) {
  return <Stack sx={{ mt: 4, gap: 4.5 }}>{children}</Stack>;
}
