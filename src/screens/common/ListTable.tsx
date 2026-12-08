import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  type TableRowProps,
} from "@mui/material";
import type { FormEvent, MouseEvent, ReactNode } from "react";
import { useNavigate } from "react-router";
import { errorMessage } from "../../api/errors";
import { PAGE_SIZES } from "./lists";

/**
 * 목록 위 검색 줄 (docs/screens/components.md). 칸은 넘치면 다음 줄로 간다. 글자 검색이 있으면 onSubmit을
 * 주고 "검색" 버튼이 생긴다. 고르는 칸은 바로 반영한다. 조건이 있으면 "조건 지우기"를 준다. 화면 머리가
 * 여러 탭이 같이 쓰는 것이면 탭의 동작 버튼(예: 위치 추가)을 actions로 오른쪽 끝에 둔다.
 */
export function FilterBar({
  label = "검색 조건",
  onSubmit,
  onClear,
  actions,
  children,
}: {
  label?: string;
  onSubmit?: () => void;
  onClear?: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit?.();
  }
  return (
    <Stack
      component="form"
      role="search"
      aria-label={label}
      onSubmit={submit}
      direction="row"
      sx={{ mb: 2, gap: 2, flexWrap: "wrap", alignItems: "center" }}
    >
      {children}
      {onSubmit && (
        <Button type="submit" variant="outlined">
          검색
        </Button>
      )}
      {onClear && <Button onClick={onClear}>조건 지우기</Button>}
      {actions && <Box sx={{ ml: "auto", display: "flex", gap: 1 }}>{actions}</Box>}
    </Stack>
  );
}

export interface ListColumn {
  label: ReactNode;
  /** 정렬할 수 있으면 API의 정렬 항목 이름. */
  sort?: string;
  /** 숫자 열은 오른쪽 정렬. 칸(TableCell)에도 align="right"를 준다. */
  numeric?: boolean;
  /** 같은 이름의 열이 있으면 key. */
  key?: string;
}

/** 조회 상태. TanStack Query 결과를 그대로 넘긴다. */
interface QueryLike {
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
}

/**
 * 목록 표 (docs/screens/components.md). 정렬 머리, 불러오는 중 막대(이전 줄은 남김), 오류, 빈 목록 문구,
 * 서버 페이지 넘기기(API 명세서 1.7)를 맡는다. 줄은 children으로 받는다(ListRow). 좁은 화면에서는
 * 가로로 스크롤한다.
 */
export function ListTable({
  label,
  columns,
  query,
  rowCount,
  empty,
  sort,
  pagination,
  children,
}: {
  label: string;
  columns: ListColumn[];
  query?: QueryLike;
  rowCount: number;
  empty: ReactNode;
  sort?: { field?: string; dir: "asc" | "desc"; onSort: (field: string) => void };
  pagination?: {
    count: number;
    page: number;
    size: number;
    onChange: (changes: { page?: string; size?: string }) => void;
  };
  children: ReactNode;
}) {
  return (
    <Box>
      {query?.isError && (
        <Alert severity="error" sx={{ mb: 1 }}>
          {errorMessage(query.error)}
        </Alert>
      )}
      <Box sx={{ height: 4 }}>{query?.isFetching && <LinearProgress />}</Box>
      <TableContainer>
        <Table aria-label={label} sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {columns.map((col, i) => (
                <TableCell
                  key={col.key ?? (typeof col.label === "string" ? col.label : i)}
                  align={col.numeric ? "right" : undefined}
                  sortDirection={sort && sort.field === col.sort ? sort.dir : false}
                >
                  {sort && col.sort ? (
                    <TableSortLabel
                      active={sort.field === col.sort}
                      direction={sort.field === col.sort ? sort.dir : "asc"}
                      onClick={() => sort.onSort(col.sort!)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {children}
            {!query?.isPending && rowCount === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length} sx={{ color: "text.secondary", py: 3 }}>
                  {empty}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {pagination && (
        <TablePagination
          component="div"
          count={pagination.count}
          page={Math.max(0, pagination.page - 1)}
          rowsPerPage={pagination.size}
          rowsPerPageOptions={PAGE_SIZES}
          labelRowsPerPage="한 페이지"
          onPageChange={(_, page) => pagination.onChange({ page: String(page + 1) })}
          onRowsPerPageChange={(e) => pagination.onChange({ size: e.target.value })}
        />
      )}
    </Box>
  );
}

/**
 * 목록의 한 줄. to가 있으면 줄 어디를 눌러도 상세로 간다. 첫 칸에는 진짜 링크를 둬서 Ctrl+클릭·
 * 키보드 이동이 되게 한다. 줄 안의 버튼·링크·입력칸을 누르거나 글자를 고르는 중이면 넘어가지 않는다.
 */
export function ListRow({ to, children, ...props }: { to?: string } & TableRowProps) {
  const navigate = useNavigate();
  function open(event: MouseEvent<HTMLTableRowElement>) {
    if (!to) return;
    const target = event.target as HTMLElement;
    if (target.closest("a, button, input, select, textarea, label, [role=button]")) return;
    if (window.getSelection()?.toString()) return;
    void navigate(to);
  }
  return (
    <TableRow hover onClick={open} sx={to ? { cursor: "pointer" } : undefined} {...props}>
      {children}
    </TableRow>
  );
}
