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
import { COLOR } from "../../theme";

export interface LineColumn {
  key: string;
  header: string;
  align?: "left" | "right";
  /** 칸의 최소 폭. 고르기·입력 칸이 좁아지지 않게 한다. */
  minWidth?: number;
  /** 칸의 폭. 남는 폭은 폭을 정하지 않은 열(제품)이 가져간다. */
  width?: number | { xs: number; lg: number };
  /** 이 화면에서 넣는 수량. 그 줄에서 가장 크게 보인다. */
  main?: boolean;
}

export interface EntryLine {
  key: string;
  /** "1번 품목"처럼 줄의 이름. 칸은 줄 안에서 이 이름으로 찾는다. */
  name: string;
  cells: Record<string, ReactNode>;
  /** 시리얼·잔량 마감·안내처럼 넓은 칸은 줄 아래에 펼친다. */
  detail?: ReactNode;
  /** 이번에 처리할 줄. 옅은 초록 바탕으로 비워 둔 줄과 구분한다. */
  active?: boolean;
}

/**
 * 카드로 그릴 수 있는 자리 폭의 한계. 태블릿(가로 1024는 왼쪽 메뉴를 빼면 본문 약 740, 세로 768은 약 730)은 이보다
 * 좁고, PC(1280부터 본문 약 1000)는 넓다. PC에서는 칸 폭을 줄여 표가 들어가게 하고, 그래도 넘치면 카드 대신 표 안 가로
 * 스크롤로 둔다.
 */
const CARD_BELOW = 960;

/**
 * 카드로 그릴지. 자리가 태블릿만큼 좁고 표가 그 자리보다 넓을 때만 카드다. 창 폭이 아니라 자리 폭으로 정해 넓은
 * 대화상자 안의 짧은 표는 표로 둔다. 표일 때 넘친 만큼으로 표에 필요한 폭을 재 두고, 카드일 때는 그 폭으로 표로
 * 되돌릴지 정한다. 폭을 잴 수 없으면(화면 테스트의 jsdom) 표로 둔다.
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
      setNarrow(now < CARD_BELOW && need.current > now);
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
 * 열 머리가 이미 이름을 보이므로 칸 안 입력의 이름은 눈에만 안 보이게 한다. 이름은 그대로 있어 화면 읽기 프로그램이 읽는다.
 */
const HEADED_CELL = {
  "& .MuiInputLabel-root": {
    position: "absolute",
    width: "1px",
    height: "1px",
    m: 0,
    overflow: "hidden",
    clipPath: "inset(50%)",
  },
} as const;

/** 이번에 넣는 수량(글자든 칸이든). */
const MAIN_CELL = {
  fontSize: "1.125rem",
  fontWeight: 700,
  "& .MuiInputBase-input": {
    height: "1.5rem",
    fontSize: "1.125rem",
    fontWeight: 700,
    textAlign: "right",
  },
} as const;

/** 카드 안: 제품과 줄 아래 내용은 한 줄 전체, 나머지 칸은 둘씩(좁으면 하나씩). */
const CARD = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(max(240px, calc(50% - 8px)), 1fr))",
  columnGap: 2,
  rowGap: 1.5,
  "& > :first-of-type": { gridColumn: "1 / -1" },
  "& .MuiAutocomplete-root": { minWidth: 0 },
} as const;
/** 이름 없는 칸(줄 빼기)은 카드 오른쪽 위 구석. */
const CARD_CORNER = { position: "absolute", top: 0, right: 0 } as const;

/**
 * 표 안의 칸 높이(PC 36px, 손가락으로 누르는 기기는 테마의 44px)와, 옆 글자 칸을 그 칸의 가운데에 맞추는 위 여백.
 * 글자 줄 높이는 보통 20px, 넣는 수량(main)은 27px이다.
 */
const cellRow = (main?: boolean) => ({
  pt: 1,
  "&:not(:has(input, button, textarea))": { pt: main ? "12.5px" : 2 },
  "@media (pointer: fine)": {
    "& .MuiInputBase-root": { minHeight: 36 },
    "& .MuiFormControlLabel-root": { height: 36 },
  },
  "@media (pointer: coarse)": {
    "&:not(:has(input, button, textarea))": { pt: main ? "16.5px" : 2.5 },
  },
});

/**
 * 처리 화면의 줄 입력 표 (공통 부품 "줄 입력 표"). 주문·잔량·이번 수량을 한 줄에서 비교하게 품목마다 한 줄로 그린다.
 * 줄 하나는 이름이 붙은 묶음(rowgroup)이라 칸을 줄 안에서 찾는다. 태블릿처럼 좁은 자리에서
 * 표가 넘치면 같은 칸을 줄마다 카드(group)로 그린다.
 * 잔량 모두 채우기·모든 품목 위치 같은 일괄 동작은 actions로 표 위에 둔다.
 */
export function LineEntryTable({
  label,
  columns,
  lines,
  actions,
  detailFrom,
}: {
  label: string;
  columns: LineColumn[];
  lines: EntryLine[];
  actions?: ReactNode;
  /** 줄 아래 칸이 시작하는 열. 표일 때 이 열부터 마지막 입력 열까지에 맞춘다. 없으면 줄 전체. */
  detailFrom?: string;
}) {
  // 표와 카드를 바꾸면 이 상자도 바뀌어, useNarrow가 바꾼 뒤에 다시 잡는다.
  const box = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(box);
  const detailStart = Math.max(
    columns.findIndex((c) => c.key === detailFrom),
    0,
  );
  // 이름 없는 열(줄 빼기) 아래는 비워, 줄 아래 칸의 끝이 위 입력 칸의 끝과 맞게 한다.
  const detailEnd = detailFrom ? columns.filter((c) => c.header).length : columns.length;
  const top = actions && (
    <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", alignItems: "flex-end", rowGap: 1 }}>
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
            sx={{
              position: "relative",
              p: 2,
              pt: columns.some((c) => !c.header) ? 3 : 2,
              bgcolor: line.active ? COLOR.openSub : undefined,
            }}
            role="group"
            aria-label={line.name}
          >
            <Box sx={CARD}>
              {columns.map((column) => (
                <Box key={column.key} sx={column.header ? undefined : CARD_CORNER}>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {column.header}
                  </Typography>
                  <Box sx={{ ...HEADED_CELL, ...(column.main && MAIN_CELL) }}>
                    {line.cells[column.key] ?? (column.header && "—")}
                  </Box>
                </Box>
              ))}
              {line.detail && <Box sx={{ gridColumn: "1 / -1" }}>{line.detail}</Box>}
            </Box>
          </Paper>
        ))}
      </Stack>
    );
  }

  return (
    <Stack ref={box} spacing={1}>
      {top}
      <TableContainer>
        <Table aria-label={label}>
          <TableHead>
            <TableRow>
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  align={column.align}
                  sx={{ minWidth: column.minWidth, width: column.width }}
                >
                  {column.header}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          {lines.map((line) => (
            <TableBody
              key={line.key}
              aria-label={line.name}
              sx={{ bgcolor: line.active ? COLOR.openSub : undefined }}
            >
              <TableRow sx={{ verticalAlign: "top" }}>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    align={column.align}
                    // 고르기 칸의 자체 최소 폭(필터·폼용) 대신 열의 minWidth를 따라, PC 본문에 표가 들어가게 한다.
                    sx={{
                      pb: line.detail ? 1 : 1.5,
                      // "96 개"가 두 줄로 접히지 않게 한다.
                      whiteSpace:
                        typeof line.cells[column.key] === "string" && column.align === "right"
                          ? "nowrap"
                          : undefined,
                      borderBottom: line.detail ? "none" : undefined,
                      "& .MuiAutocomplete-root": { minWidth: 0 },
                      ...HEADED_CELL,
                      ...cellRow(column.main),
                      ...(column.main && MAIN_CELL),
                    }}
                  >
                    {line.cells[column.key] ?? "—"}
                  </TableCell>
                ))}
              </TableRow>
              {line.detail && (
                <TableRow>
                  {detailStart > 0 && <TableCell colSpan={detailStart} />}
                  <TableCell colSpan={detailEnd - detailStart} sx={{ pt: 0, pb: 1.5 }}>
                    {line.detail}
                  </TableCell>
                  {detailEnd < columns.length && <TableCell colSpan={columns.length - detailEnd} />}
                </TableRow>
              )}
            </TableBody>
          ))}
        </Table>
      </TableContainer>
    </Stack>
  );
}
