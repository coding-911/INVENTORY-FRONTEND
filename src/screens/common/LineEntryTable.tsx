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
} from "@mui/material";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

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
 * 표가 놓인 자리보다 넓은지. 창 폭으로 정하면 왼쪽 메뉴가 있는 태블릿 가로(1024)에서 본문이 표보다 좁아 칸이 가로
 * 스크롤 뒤에 숨고, 넓은 대화상자 안의 짧은 표는 쓸데없이 카드가 된다. 표일 때 넘친 만큼으로 표에 필요한 폭을 재 두고,
 * 카드일 때는 그 폭으로 표로 되돌릴지 정한다. 폭을 잴 수 없으면(화면 테스트의 jsdom) 표로 둔다.
 */
function useNarrow(box: RefObject<HTMLElement | null>) {
  const [narrow, setNarrow] = useState(false);
  const need = useRef(0);
  const width = useRef(0);
  useLayoutEffect(() => {
    const outer = box.current;
    if (!outer) return;
    const container = outer.querySelector<HTMLElement>(".MuiTableContainer-root");
    const measure = () => {
      const now = outer.clientWidth;
      if (now === 0) return;
      // 자리 폭이 그대로면 넣는 중에는 바꾸지 않는다. 표와 카드를 바꾸면 입력 칸이 새로 그려져 커서를 잃는다.
      if (now === width.current && outer.contains(document.activeElement)) return;
      width.current = now;
      if (container) {
        const over = container.scrollWidth - container.clientWidth;
        // 1px은 반올림 차이다.
        need.current = now + (over > 1 ? over : 0);
      }
      setNarrow(need.current > now);
    };
    // 표와 카드를 바꾼 뒤에도 한 번 잰다(표로 되돌렸는데 그 사이 표가 넓어졌으면 다시 카드로).
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    // 늦게 온 이름으로 표만 넓어질 때도 잰다.
    const table = container?.querySelector("table");
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [box, narrow]);
  return narrow;
}

/**
 * 처리 화면의 줄 입력 표 (공통 부품 "줄 입력 표"). 주문·잔량·이번 수량을 한 줄에서 비교하게 품목마다 한 줄로 그린다.
 * 줄 하나는 이름이 붙은 묶음(rowgroup)이라 칸을 줄 안에서 찾는다. 표가 놓인 자리보다 넓으면
 * 같은 칸을 줄마다 카드(group)로 그린다.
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
  // 표와 카드를 바꾸면 이 상자도 바뀌어, useNarrow가 바꾼 뒤에 다시 잡는다.
  const box = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(box);
  const top = actions && (
    <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", alignItems: "center", rowGap: 1 }}>
      {actions}
    </Stack>
  );

  if (narrow) {
    return (
      <Stack ref={box} spacing={1.5} aria-label={label}>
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
                  {/* 값이 든 칸의 이름은 칸 위로 떠올라, 띄우지 않으면 칸 제목과 겹친다. */}
                  <Box sx={{ "&:has(.MuiInputLabel-root)": { pt: 1.5 } }}>
                    {line.cells[column.key] ?? "—"}
                  </Box>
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
    <Stack ref={box} spacing={1}>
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
