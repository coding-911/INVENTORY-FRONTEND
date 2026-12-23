import { Chip, type ChipProps } from "@mui/material";

/**
 * 상태가 아닌 짧은 표시(예: "나에게", "주 담당자", "처리 기록 있음"). 알약 모양 상자 없이 글자만 보인다. 상태는 점이 있는
 * `StatusChip`을 쓴다. strong은 먼저 봐야 할 표시. 까닭을 보이는 Tooltip으로 감쌀 수 있다.
 */
export function Tag({ strong = false, sx, ...props }: ChipProps & { strong?: boolean }) {
  return (
    <Chip
      size="small"
      {...props}
      sx={[
        {
          height: "auto",
          bgcolor: "transparent",
          borderRadius: 0,
          color: strong ? "primary.light" : "text.secondary",
          fontSize: "0.8125rem",
          fontWeight: strong ? 700 : 500,
          "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 3 },
          "& .MuiChip-label": { px: 0 },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
