import { Box, Button, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { RULED_ITEM } from "./SubjectBar";

/** 칸 이름 줄만큼 내려 입력 칸의 글자와 높이를 맞춘다. 손가락으로 누르는 기기는 칸이 더 높다. */
const BESIDE_FIELD = { mt: 2.75, "@media (pointer: coarse)": { mt: 3.5 } } as const;

/**
 * 문서 폼의 품목 한 줄: 이름 | 칸들 | 빼기. `RULED` 상자 안에 줄마다 둔다. 칸의 폭은 `columns`(격자 열)로 정해 줄마다 같은 칸이
 * 같은 자리에 온다. 휴대폰 폭에서는 칸을 세로로 쌓는다.
 */
export function FormLine({
  label,
  columns,
  onRemove,
  removeDisabled,
  children,
}: {
  label: string;
  /** 칸들의 격자 열. sm은 태블릿, lg는 PC. */
  columns: { sm: string; lg?: string };
  onRemove?: () => void;
  removeDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Box
      role="group"
      aria-label={label}
      sx={{ ...RULED_ITEM, display: "flex", flexWrap: { xs: "wrap", sm: "nowrap" }, gap: 2 }}
    >
      <Typography sx={{ ...BESIDE_FIELD, width: 56, flexShrink: 0 }}>{label}</Typography>
      <Box
        sx={{
          display: "grid",
          flexGrow: 1,
          minWidth: 0,
          gap: 2,
          gridTemplateColumns: { xs: "minmax(0, 1fr)", ...columns },
          "&& > *": { minWidth: 0, width: "100%" },
        }}
      >
        {children}
      </Box>
      {onRemove && (
        <Button
          color="error"
          onClick={onRemove}
          disabled={removeDisabled}
          aria-label={`${label} 빼기`}
          sx={{ alignSelf: "flex-start", mt: 2.25, mr: -1 }}
        >
          빼기
        </Button>
      )}
    </Box>
  );
}
