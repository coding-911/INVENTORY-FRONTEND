import { Box, Button, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { usePageTitle } from "../common/PageHeader";

/**
 * 종이로 찍는 화면의 틀(피킹 리스트·실사표). 위에 제목과 문서 정보, 오른쪽에 인쇄 단추(종이에는 찍히지 않는다). 메뉴·위 막대는 화면 틀이
 * 인쇄할 때 숨긴다. 읽는 동안에는 인쇄 단추를 막아 빈 칸이 찍히지 않게 한다.
 */
export function PrintPage({
  title,
  facts,
  busy,
  children,
}: {
  title: string;
  facts: [string, ReactNode][];
  busy?: boolean;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <Box sx={{ maxWidth: 1000, "@media print": { maxWidth: "none", fontSize: 12 } }}>
      <Stack direction="row" sx={{ alignItems: "flex-start", mb: 1 }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          {title}
        </Typography>
        <Button
          variant="contained"
          disabled={busy}
          onClick={() => window.print()}
          sx={{ displayPrint: "none" }}
        >
          {busy ? "읽는 중…" : "인쇄"}
        </Button>
      </Stack>
      <Box component="dl" sx={{ display: "flex", flexWrap: "wrap", gap: 2, m: 0, mb: 2 }}>
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <Box key={label} sx={{ display: "flex", gap: 0.5 }}>
              <Box component="dt" sx={{ color: "text.secondary" }}>
                {label}
              </Box>
              <Box component="dd" sx={{ m: 0 }}>
                {value}
              </Box>
            </Box>
          ))}
      </Box>
      {children}
    </Box>
  );
}

/** 손으로 적을 시리얼 빈칸(수량만큼, 너무 많으면 칸 하나에 적게 둔다). */
export function SerialBlanks({ count }: { count: number }) {
  const shown = Math.min(count, 50);
  return (
    <Box
      aria-label={`시리얼 ${count}개 적는 칸`}
      sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(9em, 1fr))", gap: 0.5 }}
    >
      {Array.from({ length: shown }, (_, i) => (
        <Box key={i} sx={{ borderBottom: 1, borderColor: "text.disabled", minHeight: "1.6em" }}>
          {i + 1}.
        </Box>
      ))}
      {count > shown && <Box>외 {count - shown}개는 뒷면에</Box>}
    </Box>
  );
}

/** 찍는 화면을 새 탭으로 여는 단추(넣던 처리 화면을 두고 연다). */
export function PrintLink({ to, label }: { to: string; label: string }) {
  return (
    <Button component="a" href={to} target="_blank" rel="noopener" sx={{ mb: 2 }}>
      {label}(새 탭)
    </Button>
  );
}
