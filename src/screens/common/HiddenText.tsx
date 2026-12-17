import { Box } from "@mui/material";
import type { ReactNode } from "react";

/** 화면에는 안 보이고 화면 읽기 프로그램만 읽는 글자(예: 버튼 열의 머리 "동작"). */
export function HiddenText({ children }: { children: ReactNode }) {
  return (
    <Box
      component="span"
      sx={{
        position: "absolute",
        width: "1px",
        height: "1px",
        overflow: "hidden",
        clipPath: "inset(50%)",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </Box>
  );
}
