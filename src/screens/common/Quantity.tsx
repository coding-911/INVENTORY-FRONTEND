import { Box } from "@mui/material";
import { formatQuantityUnit } from "./lists";

/** 표 칸의 수량과 단위. 0은 흐리게 둬서 수량이 있는 칸이 먼저 보인다. */
export function Quantity({ value, unit }: { value?: number; unit?: string }) {
  const text = formatQuantityUnit(value, unit);
  if (value) return text;
  return (
    <Box component="span" sx={{ fontWeight: 400, color: "text.secondary" }}>
      {text}
    </Box>
  );
}
