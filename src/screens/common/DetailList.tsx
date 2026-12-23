import { Box, Chip, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { DOT, TOUCH_LINKS } from "../../theme";
import { HintLabel, HintTooltip, HINT_UNDERLINE } from "./HintLabel";
import { RULED, RULED_ITEM } from "./SubjectBar";

/**
 * 상세 정보 격자 (docs/screens/components.md). 칸마다 작은 이름 아래 값. 화면 폭에 따라 열 수가 바뀐다.
 * 금액 권한이 없으면 그 칸을 넣지 않는다(값이 비어 "—"인 것과 다르다).
 */
export function DetailList({
  children,
  label,
  ruled = false,
}: {
  children: ReactNode;
  label?: string;
  /** 상세 화면 머리 바로 아래의 문서 정보. 표 머리와 같은 초록 윗선과 옅은 아랫선을 둔다. */
  ruled?: boolean;
}) {
  return (
    <Box
      component="dl"
      aria-label={label}
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
        columnGap: 3,
        rowGap: 2,
        m: 0,
        mb: ruled ? 0 : 3,
        ...(ruled && { ...RULED, ...RULED_ITEM, py: 1.75 }),
      }}
    >
      {children}
    </Box>
  );
}

/**
 * 상세 칸 하나. 값이 없으면 "—". wide는 사유·메모처럼 긴 값을 한 줄 전체로 둔다. hint는 이름의 뜻으로, 이름에 점선 밑줄을
 * 긋고 마우스를 올리거나 포커스를 두거나 손가락으로 누르면 보인다(HintLabel).
 */
export function DetailItem({
  label,
  hint,
  children,
  wide = false,
}: {
  label: string;
  hint?: string;
  children?: ReactNode;
  wide?: boolean;
}) {
  const empty = children === undefined || children === null || children === "";
  return (
    <Box sx={{ minWidth: 0, gridColumn: wide ? "1 / -1" : undefined }}>
      <Typography component="dt" variant="body2" color="text.secondary">
        {hint ? <HintLabel label={label} hint={hint} /> : label}
      </Typography>
      <Typography component="dd" sx={{ m: 0, overflowWrap: "anywhere", ...TOUCH_LINKS }}>
        {empty ? "—" : children}
      </Typography>
    </Box>
  );
}

/**
 * 상태 표시의 다섯 가지 뜻(글자 앞 점의 색, 색은 theme.ts의 DOT). 상태 → 뜻 표는 모듈마다 한 곳에 둬서 같은 상태는 어느 화면에서나 같은 색이 된다. 주의와 막힘은 글자도 굵다.
 * positive 정상·완료 / active 진행 중·대기 / warning 주의 / negative 취소·불량·막힘 / neutral 끝·사용 중지.
 */
export type Tone = "positive" | "active" | "warning" | "negative" | "neutral";

/**
 * 상태 표시: 색 상자 없이 앞에 점 하나를 둔 글자다. description은 상태의 뜻으로, 칩에 마우스를 올리거나 포커스를 두거나 손가락으로 누르면 보인다(HintTooltip, 문구는
 * 모듈 상태 표 옆 help). 뜻이 있는 칩만 포커스를 받고 글자에 점선 밑줄이 있다. 누르는 칩처럼 보이지 않게 clickable을 끈다.
 */
export function StatusChip({
  label,
  tone,
  description,
}: {
  label: string;
  tone: Tone;
  description?: string;
}) {
  const strong = tone === "warning" || tone === "negative";
  const chip = (
    <Chip
      size="small"
      label={label}
      clickable={false}
      tabIndex={description ? 0 : undefined}
      sx={{
        height: "auto",
        bgcolor: "transparent",
        borderRadius: 0,
        gap: 0.875,
        color: tone === "negative" ? "error.main" : "text.primary",
        fontSize: "0.84375rem",
        fontWeight: strong ? 700 : 400,
        "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 3 },
        "&::before": {
          content: '""',
          flexShrink: 0,
          boxSizing: "border-box",
          width: 8,
          height: 8,
          borderRadius: "50%",
          border: `1.5px solid ${DOT[tone]}`,
          bgcolor: tone === "neutral" ? "transparent" : DOT[tone],
        },
        "& .MuiChip-label": { px: 0, ...(description ? HINT_UNDERLINE : {}) },
      }}
    />
  );
  return description ? <HintTooltip hint={description}>{chip}</HintTooltip> : chip;
}
