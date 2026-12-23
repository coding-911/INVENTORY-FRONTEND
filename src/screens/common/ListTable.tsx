import {
  Alert,
  Box,
  Button,
  Checkbox,
  LinearProgress,
  MenuItem,
  Pagination,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  Typography,
  type TableCellProps,
  type TableRowProps,
  type Theme,
} from "@mui/material";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate, useNavigationType, useSearchParams } from "react-router";
import { FoldedMark } from "./Logo";
import { HiddenText } from "./HiddenText";
import { HintLabel, HINT_UNDERLINE } from "./HintLabel";
import { nextSearch, PAGE_SIZES, type ListColumn, type ListSort, type PickAll } from "./lists";
import { QueryNotice } from "./QueryState";
import { isLoadingNew } from "./reading";

export type { ListColumn, PickAll } from "./lists";

/**
 * 목록 위 검색 줄 (docs/screens/components.md). 칸은 넘치면 다음 줄로 간다. 글자 검색이 있으면 onSubmit을
 * 주고 "검색" 버튼이 생긴다. 고르는 칸은 바로 반영한다. 조건이 있으면 "조건 지우기"를 준다. 화면 머리가
 * 여러 탭이 같이 쓰는 것이면 탭의 동작 버튼(예: 위치 등록)을 actions로 오른쪽 끝에 둔다.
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
      sx={{
        mb: 1.5,
        columnGap: 1.5,
        rowGap: 1,
        flexWrap: "wrap",
        alignItems: "flex-end",
        // 체크 칸은 옆 입력 칸과 높이를 맞춘다.
        "& > .MuiFormControlLabel-root": {
          height: 32,
          mr: 0.5,
          whiteSpace: "nowrap",
          "@media (pointer: coarse)": { height: 44 },
        },
      }}
    >
      {children}
      {onSubmit && (
        <Button type="submit" variant="contained">
          검색
        </Button>
      )}
      {onClear && <Button onClick={onClear}>조건 지우기</Button>}
      {actions && <Box sx={{ ml: "auto", display: "flex", gap: 1 }}>{actions}</Box>}
    </Stack>
  );
}

/** 화면 위에 고정된 막대(AppLayout의 dense Toolbar)의 높이. 표 머리는 그 바로 아래에 붙는다. */
const APP_BAR_HEIGHT = 48;

/**
 * 표를 자리 폭에 맞춘다. 모두 한 줄로 들어가면 그대로 두고, 안 들어가면 글자를 접는다: 1은 이름과 시각만, 2는 긴 번호까지
 * (foldedCells). 2로도 안 들어가면 1로 두고 가로로 스크롤한다. 표가 바뀔 때마다 한 줄부터 다시 재므로, 단계는 그리는 값이
 * 아니라 표의 data-fold에 바로 적는다.
 *
 * 다 들어가는지를 돌려준다. 가로로 스크롤하는 상자 안에서는 머리를 화면에 붙일 수 없어, 다 들어갈 때만 상자를 풀고 머리를
 * 고정한다.
 */
function useFits(box: RefObject<HTMLElement | null>) {
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const table = box.current?.querySelector("table");
    if (!box.current || !table) return;
    const outer = box.current;
    const fitsAt = (fold: string) => {
      table.dataset.fold = fold;
      return table.offsetWidth <= outer.clientWidth;
    };
    const measure = () => {
      const found = ["0", "1", "2"].some(fitsAt);
      if (!found) table.dataset.fold = "1";
      setFits(found);
    };
    measure();
    // 화면 테스트(jsdom)에는 없다.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(table);
    return () => observer.disconnect();
  }, [box]);
  return fits;
}

const FOLDED = '&:is([data-fold="1"], [data-fold="2"])';
/** 접힌 표에서 날짜가 줄표에서 끊기지 않는 폭(칸의 좌우 여백 포함, theme의 sizeSmall). */
const DATE_WIDTH = { minWidth: 90, "@media (max-width: 899.95px)": { minWidth: 82 } };

/** 접힌 표(useFits)의 칸. 펼친 안쪽 표처럼 여러 열에 걸친 칸은 빼 둔다. 상태 표시는 스스로 한 줄을 지킨다. */
function foldedCells(columns: ListColumn[]) {
  const cells = (kind: ListColumn["kind"]) =>
    columns
      .flatMap((col, i) =>
        col.kind === kind ? [`& > tbody > tr > td:nth-of-type(${i + 1}):not([colspan])`] : [],
      )
      .join(", ");
  const code = cells("code");
  const date = cells("date");
  return {
    [FOLDED]: {
      wordBreak: "keep-all",
      "& > thead > tr > th": { whiteSpace: "normal", lineHeight: 1.35 },
      "& > tbody > tr > td:not([colspan])": { whiteSpace: "normal", overflowWrap: "break-word" },
      "& > tbody > tr > td > .MuiStack-root": { flexWrap: "wrap" },
      ...(date && { [date]: DATE_WIDTH }),
    },
    '&[data-fold="1"]': {
      "& > tbody > tr > td[data-long]": { minWidth: 130 },
      ...(code && { [code]: { whiteSpace: "nowrap" } }),
    },
  };
}

/** 숫자 열의 본문 칸을 오른쪽으로 맞춘다. 펼친 안쪽 표와 여러 열에 걸친 칸은 빼 둔다. */
function numericCells(columns: ListColumn[]) {
  return Object.fromEntries(
    columns.flatMap((col, i) =>
      col.numeric
        ? [[`& > tbody > tr > td:nth-of-type(${i + 1}):not([colspan])`, { textAlign: "right" }]]
        : [],
    ),
  );
}

/**
 * 보던 쪽의 마지막 줄을 처리했거나 다른 사람이 처리해 쪽이 없어졌으면 마지막 쪽으로 옮긴다(목록 표·대기열이 함께 쓴다).
 * 다 읽은 뒤에만 정한다. 옮기는 중(없어진 쪽)이면 true라 빈 목록 문구를 감출 수 있다.
 */
export function useLastPageWhenGone({
  query,
  rowCount,
  pagination,
}: {
  query?: QueryLike;
  rowCount: number;
  pagination?: {
    count: number;
    page: number;
    size: number;
    onChange: (changes: { page?: string }) => void;
  };
}): boolean {
  const [search, setSearch] = useSearchParams();
  const known = !query || (!query.isPending && query.data !== undefined);
  const settled = known && !query?.isFetching && !query?.isError && !query?.isPlaceholderData;

  const lastPage = pagination ? Math.ceil(pagination.count / pagination.size) : 0;
  const pastEnd = !!pagination && rowCount === 0 && lastPage > 0 && pagination.page > lastPage;
  useEffect(() => {
    if (!settled || !pastEnd) return;
    const page = String(lastPage);
    // 기록을 쌓으면 뒤로 가기가 없어진 쪽과 마지막 쪽 사이에 갇힌다. 쪽을 주소에 두지 않는 작은 목록만 onChange로 옮긴다.
    if (search.has("page")) setSearch(nextSearch(search, { page }, true), { replace: true });
    else pagination?.onChange({ page });
  }, [settled, pastEnd, lastPage, search, setSearch, pagination]);
  return pastEnd;
}

/** 조회 상태. TanStack Query 결과를 그대로 넘긴다. */
interface QueryLike {
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  data: unknown;
  refetch: () => unknown;
  /** 인터넷이 끊겨 보내지 못하고 멈춰 있다. */
  isPaused?: boolean;
  /** 조건을 바꿔 새로 읽는 동안 앞 조건의 결과를 보이고 있다. */
  isPlaceholderData?: boolean;
}

/**
 * 목록 표 (docs/screens/components.md). 정렬 머리, 불러오는 중 막대(처음 읽거나 조건을 바꿀 때만, 이전 줄은 남김), 오류, 빈 목록 문구,
 * 서버 페이지 넘기기(API 명세서 1.7)를 맡는다. 줄은 children으로 받는다(ListRow). 표가 폭에 안 들어가면
 * 글자를 두 줄로 접고, 그래도 안 들어가면 가로로 스크롤한다. 세로로는 표 안이 아니라 화면 전체가 스크롤되고, 표가 폭에 다 들어가면 머리가 위에 남는다.
 *
 * 읽지 못했으면 건수와 빈 목록 문구를 보이지 않는다(자료가 없는 것으로 읽히지 않게). 앞서 읽은 줄이 있으면 그대로 두고
 * 최신이 아니라고 알린다. 보던 쪽의 마지막 줄을 처리해 쪽이 없어졌으면 마지막 쪽으로 옮긴다.
 */
export function ListTable({
  label,
  columns,
  query,
  rowCount,
  empty,
  pagination,
  emptyMark = !!pagination && pagination.sizes?.length !== 0,
  actions,
  sort,
  children,
}: {
  label: string;
  columns: ListColumn[];
  query?: QueryLike;
  rowCount: number;
  empty: ReactNode;
  /** 빈 목록에 접힌 종이 표시를 둔다. 쪽을 넘기는 목록이면 기본으로 두고, 상세 화면의 한 구역이면 false를 준다. */
  emptyMark?: boolean;
  /** 건수 줄 오른쪽의 동작(목록 내보내기). */
  actions?: ReactNode;
  /** useListSort의 결과. */
  sort?: ListSort;
  pagination?: {
    count: number;
    page: number;
    size: number;
    onChange: (changes: { page?: string; size?: string }) => void;
    /** 고를 수 있는 한 페이지 건수. 비운 배열이면 고르는 칸이 없다. */
    sizes?: number[];
  };
  children: ReactNode;
}) {
  const [search] = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const known = !query || (!query.isPending && query.data !== undefined);
  const pastEnd = useLastPageWhenGone({ query, rowCount, pagination });

  const fits = useFits(box);

  // 표 아래의 쪽 번호를 누르거나 고정된 머리로 정렬하면 처음 줄부터 보인다. 뒤로 가기는 브라우저가 보던 자리로 돌려놓는다.
  const back = useNavigationType() === "POP";
  const view = `${search}/${pagination?.page}/${pagination?.size}`;
  const address = String(search);
  const shown = useRef({ view, address });
  useEffect(() => {
    const last = shown.current;
    if (last.view === view) return;
    shown.current = { view, address };
    // 쪽을 주소에 두지 않는 작은 목록은 주소가 그대로라 뒤로 가기일 수 없다.
    const returned = back && last.address !== address;
    const top = box.current?.getBoundingClientRect().top ?? 0;
    if (!returned && top < APP_BAR_HEIGHT) box.current?.scrollIntoView?.({ block: "start" });
  }, [view, address, back]);

  return (
    <Box>
      {query && (
        <Box sx={{ "&:not(:empty)": { mb: 1 } }}>
          <QueryNotice query={query} />
        </Box>
      )}
      {query?.isPaused && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          인터넷이 끊겨 목록을 새로 불러오지 못했습니다. 다시 연결되면 저절로 불러옵니다.
        </Alert>
      )}
      {actions ? (
        <Stack
          direction="row"
          sx={{ gap: 1, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
        >
          {pagination && known ? <ListTotal count={pagination.count} /> : <span />}
          {actions}
        </Stack>
      ) : (
        pagination && known && <ListTotal count={pagination.count} />
      )}
      <Box sx={{ height: 4 }}>
        {query && isLoadingNew(query) && <LinearProgress aria-label="목록 불러오는 중" />}
      </Box>
      <TableContainer ref={box} sx={{ overflowX: fits ? "visible" : "auto" }}>
        <Table
          stickyHeader
          aria-label={label}
          sx={{
            whiteSpace: "nowrap",
            "& > thead > tr > th": { top: fits ? APP_BAR_HEIGHT : 0 },
            ...numericCells(columns),
            ...foldedCells(columns),
          }}
        >
          <TableHead>
            <TableRow>
              {columns.map((col, i) => {
                const key = col.key ?? (typeof col.label === "string" ? col.label : i);
                return col.pick ? (
                  <PickCell key={key} {...col.pick} />
                ) : (
                  <TableCell
                    key={key}
                    align={col.numeric ? "right" : undefined}
                    sortDirection={sort && sort.field === col.sort ? sort.dir : false}
                    sx={col.sticky ? stickyActionHead : undefined}
                  >
                    <HeadLabel column={col} sort={sort} />
                  </TableCell>
                );
              })}
            </TableRow>
          </TableHead>
          <TableBody>
            {children}
            {known && rowCount === 0 && !pastEnd && (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  sx={{
                    color: "text.secondary",
                    py: 3,
                    ...(emptyMark && {
                      py: 6,
                      textAlign: "center",
                      "& > .MuiBox-root": { justifyContent: "center" },
                    }),
                  }}
                >
                  {emptyMark && <FoldedMark />}
                  {empty}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {pagination && known && <ListPager {...pagination} />}
    </Box>
  );
}

/**
 * 열 머리 글자. 뜻(hint)은 이름이 글자인 열에만 그린다(이름을 직접 그린 열은 뜻도 스스로 그린다). 정렬 머리면 정렬 단추
 * 자체가 뜻을 설명으로 갖는다. 단추 안에 포커스 받는 것을 하나 더 두지 않는다.
 */
function HeadLabel({ column: col, sort }: { column: ListColumn; sort?: ListSort }) {
  const hint = typeof col.label === "string" ? col.hint : undefined;
  if (!sort || !col.sort) {
    if (hint) return <HintLabel label={col.label} hint={hint} />;
    return col.label || <HiddenText>동작</HiddenText>;
  }
  const label = (
    <TableSortLabel
      active={sort.field === col.sort}
      direction={sort.field === col.sort ? sort.dir : "asc"}
      onClick={() => sort.onSort(col.sort!)}
    >
      {hint ? (
        <Box component="span" sx={HINT_UNDERLINE}>
          {col.label}
        </Box>
      ) : (
        col.label
      )}
    </TableSortLabel>
  );
  return hint ? (
    <Tooltip title={hint} describeChild>
      {label}
    </Tooltip>
  ) : (
    label
  );
}

/** 목록 위 전체 건수. 스크롤하지 않아도 몇 건인지 보인다. */
export function ListTotal({ count }: { count: number }) {
  return (
    <Typography variant="body2" color="text.secondary" aria-live="polite" sx={{ mb: 0.5 }}>
      총 {count.toLocaleString("ko-KR")}건
    </Typography>
  );
}

const PAGE_ITEM_LABELS: Record<string, string> = {
  first: "첫 쪽",
  last: "마지막 쪽",
  next: "다음 쪽",
  previous: "이전 쪽",
};

/**
 * 목록 아래 쪽 번호(서버 페이지, API 명세서 1.7). 가운데에 처음·이전·번호·다음·마지막, 오른쪽에 한 페이지
 * 건수. 쪽은 주소의 page·size로 남는다(onChange가 주소를 바꾼다). 한 쪽뿐이면 번호를 그리지 않는다.
 */
export function ListPager({
  count,
  page,
  size,
  sizes = PAGE_SIZES,
  onChange,
}: {
  count: number;
  page: number;
  size: number;
  /** 고를 수 있는 한 페이지 건수. 비우면 고르는 칸이 없다(건수가 정해진 작은 목록). */
  sizes?: number[];
  onChange: (changes: { page?: string; size?: string }) => void;
}) {
  if (count === 0) return null;
  const pages = Math.ceil(count / size);
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "1fr auto 1fr",
        alignItems: "center",
        gap: 1,
        mt: 1.5,
      }}
    >
      <Box />
      {pages > 1 ? (
        <Pagination
          count={pages}
          page={Math.min(page, pages)}
          onChange={(_, next) => onChange({ page: String(next) })}
          showFirstButton
          showLastButton
          siblingCount={2}
          shape="rounded"
          aria-label="쪽 이동"
          getItemAriaLabel={(type, item, selected) =>
            type === "page" ? `${item}쪽${selected ? " (지금 쪽)" : ""}` : PAGE_ITEM_LABELS[type]!
          }
        />
      ) : (
        <Box />
      )}
      {sizes.length > 0 ? (
        <TextField
          select
          label="한 페이지"
          value={size}
          onChange={(e) => onChange({ size: String(e.target.value) })}
          sx={{ justifySelf: "end", minWidth: 110 }}
        >
          {sizes.map((n) => (
            <MenuItem key={n} value={n}>
              {n}건
            </MenuItem>
          ))}
        </TextField>
      ) : (
        <Box />
      )}
    </Box>
  );
}

/**
 * 목록의 한 줄. to가 있으면 줄 어디를 눌러도 상세로 간다. 첫 칸에는 진짜 링크를 둬서 Ctrl+클릭·
 * 키보드 이동이 되게 한다. 줄 안의 버튼·링크·입력칸이나 줄에서 연 대화상자를 누르거나, 글자를 고르는 중이면 넘어가지 않는다. 누를 수 있는 줄만
 * 마우스를 올리면 색이 바뀐다.
 */
export function ListRow({ to, children, ...props }: { to?: string } & TableRowProps) {
  const navigate = useNavigate();
  function open(event: MouseEvent<HTMLTableRowElement>) {
    if (!to) return;
    const target = event.target as HTMLElement;
    // 줄 안에서 연 대화상자의 누름도 React에서는 줄로 올라온다.
    if (!event.currentTarget.contains(target)) return;
    if (target.closest("a, button, input, select, textarea, label, [role=button]")) return;
    if (window.getSelection()?.toString()) return;
    void navigate(to);
  }
  return (
    <TableRow hover={!!to} onClick={open} sx={to ? { cursor: "pointer" } : undefined} {...props}>
      {children}
    </TableRow>
  );
}

/**
 * 길어질 수 있는 글(메모·사유·이름들)의 칸. 넘치면 줄이고, 마우스를 올리면 전체를 보인다. 링크를 넣으려면 children으로
 * 준다. 끝까지 읽어야 하는 글(반려 사유 등)은 이것 대신 줄을 바꿔 보인다(whiteSpace: "normal").
 *
 * wrap이면 줄이지 않고 그 폭 안에서 줄을 바꿔 다 보인다. 줄을 구분하는 이름(품목 표의 제품)에 쓴다: 터치 화면에서는 마우스를
 * 올릴 수 없어 줄인 이름의 끝을 볼 길이 없다. 좁은 화면에서는 칸이 더 좁아져(minWidth까지) 표가 덜 넘친다.
 */
export function LongCell({
  text,
  maxWidth = 320,
  wrap = false,
  children,
  sx,
  ...props
}: { text?: string; maxWidth?: number; wrap?: boolean } & TableCellProps) {
  return (
    <TableCell
      data-long=""
      title={wrap ? undefined : text}
      sx={[
        wrap
          ? {
              maxWidth,
              minWidth: Math.min(maxWidth, WRAP_MIN_WIDTH),
              whiteSpace: "normal",
              overflowWrap: "anywhere",
            }
          : { maxWidth, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...props}
    >
      {children ?? (text || "—")}
    </TableCell>
  );
}

/** 줄을 바꾸는 칸이 좁은 화면에서 줄어드는 한도. 한글 여덟 자쯤은 한 줄에 든다. */
const WRAP_MIN_WIDTH = 120;

/** 표(Table)에 주는 sx. 오른쪽에 맞춘 숫자 바로 다음의 글자 칸을 띄워 둘이 붙어 읽히지 않게 한다. */
export const gapAfterNumber = {
  "& .MuiTableCell-alignRight + .MuiTableCell-root:not(.MuiTableCell-alignRight)": {
    pl: 3.25,
  },
};

/**
 * 동작 칸(마지막 칸)을 오른쪽에 붙여 두는 sx. 태블릿 폭(왼쪽 메뉴를 뺀 본문이 표보다 좁다)에서 표가 가로로 스크롤돼도
 * 버튼이 보인다. 터치 기기는 스크롤 막대가 안 보여 옆으로 밀어야 버튼이 나온다는 것을 알 수 없다. 표가 다 들어가는 넓은
 * 화면은 그대로 둔다. ListTable은 머리 칸을 `ListColumn.sticky`로, 손으로 짠 표는 머리 칸에 `stickyActionHead`를 준다.
 */
export const stickyActionCell = (theme: Theme) => ({
  [theme.breakpoints.down("lg")]: {
    position: "sticky",
    right: 0,
    zIndex: 1,
    backgroundColor: theme.palette.background.paper,
    boxShadow: `inset 1px 0 0 ${theme.palette.divider}`,
  },
});

/** 붙여 둔 동작 열의 머리 칸. 위에 붙는 머리(stickyHeader)와 겹쳐도 본문 칸 위에 온다. */
export const stickyActionHead = (theme: Theme) => ({
  [theme.breakpoints.down("lg")]: {
    position: "sticky",
    right: 0,
    zIndex: 3,
    backgroundColor: theme.palette.background.paper,
    boxShadow: `inset 1px 0 0 ${theme.palette.divider}`,
  },
});

/**
 * 고르기 칸. 체크박스를 살짝 빗겨 칸의 빈 자리를 눌러도 바뀌고, 줄을 누른 것으로 보지 않는다(ListRow의 상세 이동을 막는다).
 * 머리의 "모두 고르기"(`ListColumn.pick`)와 줄의 고르기 칸이 같이 쓴다.
 */
export function PickCell({
  label,
  checked,
  indeterminate,
  disabled,
  onChange,
  ...props
}: PickAll & Omit<TableCellProps, "onChange" | "padding" | "onClick">) {
  return (
    <TableCell
      padding="checkbox"
      onClick={(event) => {
        event.stopPropagation();
        // 체크박스를 누른 것은 onChange가 바꾼다.
        if (disabled || event.target instanceof HTMLInputElement) return;
        onChange(!checked);
      }}
      {...props}
    >
      <Checkbox
        size="small"
        checked={checked}
        indeterminate={indeterminate}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        slotProps={{ input: { "aria-label": label } }}
      />
    </TableCell>
  );
}
