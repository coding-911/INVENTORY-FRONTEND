import {
  Box,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import type { ReactNode } from "react";

export interface LineColumn {
  key: string;
  header: string;
  align?: "left" | "right";
  /** 칸의 최소 폭. 고르기·입력 칸이 좁아지지 않게 한다. */
  minWidth?: number;
}

export interface EntryLine {
  key: string;
  /** "1번 품목"처럼 줄의 이름. 칸은 줄 안에서 이 이름으로 찾는다. */
  name: string;
  cells: Record<string, ReactNode>;
  /** 시리얼·잔량 마감·안내처럼 넓은 칸은 줄 아래에 펼친다. */
  detail?: ReactNode;
}

/**
 * 처리 화면의 줄 입력 표 (공통 부품 "줄 입력 표"). 주문·잔량·이번 수량을 한 줄에서 비교하게 품목마다 한 줄로 그린다.
 * 줄 하나는 이름이 붙은 묶음(rowgroup)이라 칸을 줄 안에서 찾는다. md보다 좁으면 같은 칸을 줄마다 카드(group)로 그린다.
 * 잔량 모두 채우기·모든 품목 위치 같은 일괄 동작은 actions로 표 위에 둔다.
 */
export function LineEntryTable({
  label,
  columns,
  lines,
  actions,
}: {
  label: string;
  columns: LineColumn[];
  lines: EntryLine[];
  actions?: ReactNode;
}) {
  // matchMedia가 없는 화면 테스트(jsdom)에서는 넓은 화면으로 본다.
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down("md"), {
    defaultMatches: false,
    noSsr: true,
  });
  const top = actions && (
    <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", alignItems: "center", rowGap: 1 }}>
      {actions}
    </Stack>
  );

  if (narrow) {
    return (
      <Stack spacing={1.5} aria-label={label}>
        {top}
        {lines.map((line) => (
          <Paper
            key={line.key}
            variant="outlined"
            sx={{ p: 2 }}
            role="group"
            aria-label={line.name}
          >
            <Stack spacing={1.5}>
              {columns.map((column) => (
                <Box key={column.key}>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {column.header}
                  </Typography>
                  <Box>{line.cells[column.key] ?? "—"}</Box>
                </Box>
              ))}
              {line.detail}
            </Stack>
          </Paper>
        ))}
      </Stack>
    );
  }

  return (
    <Stack spacing={1}>
      {top}
      <TableContainer component={Paper} variant="outlined">
        <Table aria-label={label}>
          <TableHead>
            <TableRow>
              {columns.map((column) => (
                <TableCell key={column.key} align={column.align} sx={{ minWidth: column.minWidth }}>
                  {column.header}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          {lines.map((line) => (
            <TableBody key={line.key} aria-label={line.name}>
              <TableRow sx={{ verticalAlign: "top" }}>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    align={column.align}
                    // 칸 안 입력의 위쪽과 글자 칸의 줄을 맞춘다.
                    sx={{ pt: 1.5, borderBottom: line.detail ? "none" : undefined }}
                  >
                    {line.cells[column.key] ?? "—"}
                  </TableCell>
                ))}
              </TableRow>
              {line.detail && (
                <TableRow>
                  <TableCell colSpan={columns.length} sx={{ pt: 0 }}>
                    {line.detail}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          ))}
        </Table>
      </TableContainer>
    </Stack>
  );
}
