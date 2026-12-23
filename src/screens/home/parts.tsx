import { Box, ListItem, ListItemButton, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { DISPLAY_FONT } from "../../theme";
import { formatQuantity } from "../common/lists";

/** 홈의 칸을 여는 선. 상자 대신 이 선 하나로 칸을 나눈다. */
export const TOP_RULE = { borderTop: "1.5px solid", borderColor: "primary.main" } as const;

/** 홈의 큰 숫자. 0은 할 일이 없다는 뜻이라 흐리게 둔다. */
export function BigNumber({
  value,
  label,
  component = "span",
}: {
  value: number | undefined;
  /** 화면 읽기 프로그램이 읽을 글(예: "15건"). 아직 모르면 비운다. */
  label: string;
  component?: "span" | "p";
}) {
  if (value === undefined) {
    return (
      <Typography component={component} variant="body2" color="text.secondary">
        {formatQuantity(value)}
      </Typography>
    );
  }
  return (
    <Typography
      component={component}
      aria-label={label}
      sx={{
        fontFamily: DISPLAY_FONT,
        fontSize: 50,
        fontWeight: 500,
        lineHeight: "60px",
        color: value === 0 ? "text.secondary" : "text.primary",
        opacity: value === 0 ? 0.75 : 1,
      }}
    >
      {formatQuantity(value)}
    </Typography>
  );
}

/** 누르면 그 화면으로 가는 한 줄. 글자는 칸의 왼쪽 끝에 맞추고, 마우스를 올린 바탕만 조금 넓게 둔다. */
export function LinkRow({
  to,
  minHeight,
  children,
}: {
  to: string;
  minHeight: number;
  children: ReactNode;
}) {
  return (
    <ListItem disablePadding sx={{ borderBottom: 1, borderColor: "divider" }}>
      <ListItemButton
        component={Link}
        to={to}
        sx={{
          width: "calc(100% + 16px)",
          flexShrink: 0,
          mx: -1,
          px: 1,
          py: 0.5,
          gap: 1.5,
          minHeight,
          "@media (pointer: coarse)": { minHeight: Math.max(minHeight, 44) },
        }}
      >
        {children}
      </ListItemButton>
    </ListItem>
  );
}

/** 읽는 동안 줄이 들어올 자리를 미리 잡아, 다 읽었을 때 아래가 밀리지 않게 한다. */
export function RowsPlaceholder({
  rows,
  height,
  label,
}: {
  rows: number;
  height: number;
  label: string;
}) {
  return (
    <Box role="progressbar" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <Box
          key={i}
          sx={{
            display: "flex",
            alignItems: "center",
            height,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <Box sx={{ width: `${62 - i * 6}%`, height: 10, bgcolor: "action.hover" }} />
        </Box>
      ))}
    </Box>
  );
}
