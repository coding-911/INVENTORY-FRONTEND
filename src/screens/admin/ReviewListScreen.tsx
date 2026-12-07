import {
  Alert,
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Typography,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { useCan } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
import {
  REQUEST_TYPES,
  requestTypeLabel,
  REVIEW_KINDS,
  REVIEW_STATUSES,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStatusLabel,
  toReviewQuery,
  useReviewList,
} from "./reviews";

const COLUMNS = [
  { label: "요청 시각", sort: "requestedAt" },
  { label: "구분" },
  { label: "요청 유형" },
  { label: "내용" },
  { label: "요청한 사람" },
  { label: "승인자" },
  { label: "상태" },
  { label: "처리한 사람" },
  { label: "처리 시각", sort: "decidedAt" },
];

/**
 * S-90 승인·확인 대기함 목록 (기능별 가이드 O1). 기본은 대기 중인 요청, 최근 요청이 위. APPROVE가 없으면
 * 서버가 자기가 낸 요청만 준다. "나에게 온 요청만"은 요청자가 나를 승인자로 고른 것이다(처리는 APPROVE
 * 권한자 누구나 한다).
 */
export function ReviewListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toReviewQuery(search);
  const list = useReviewList(query);
  const canApprove = useCan("APPROVE");
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "requestedAt,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }
  function sortBy(field: string) {
    const dir = sortField === field && sortDir === "desc" ? "asc" : "desc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>
        승인·확인 대기함
      </Typography>
      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
        role="search"
      >
        <FormControl size="small" sx={{ minWidth: 160, maxWidth: 320 }}>
          <InputLabel id="review-status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="review-status-filter"
            label="상태"
            value={statuses.length ? statuses : ["PENDING"]}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(reviewStatusLabel).join(", ")}
          >
            {REVIEW_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox
                  size="small"
                  checked={(statuses.length ? statuses : ["PENDING"]).includes(s.value)}
                />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 130 }}>
          <InputLabel id="review-kind-filter">구분</InputLabel>
          <Select
            labelId="review-kind-filter"
            label="구분"
            value={query.kind ?? ""}
            onChange={(e) => update({ kind: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {REVIEW_KINDS.map((k) => (
              <MenuItem key={k.value} value={k.value}>
                {k.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 170 }}>
          <InputLabel id="review-type-filter">요청 유형</InputLabel>
          <Select
            labelId="review-type-filter"
            label="요청 유형"
            value={query.requestType ?? ""}
            onChange={(e) => update({ requestType: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {REQUEST_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                {t.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {canApprove && (
          <FormControlLabel
            label="나에게 온 요청만"
            control={
              <Checkbox
                checked={query.assignedToMe === true}
                onChange={(e) => update({ assignedToMe: e.target.checked ? "true" : undefined })}
              />
            }
          />
        )}
        {canApprove && (
          <FormControlLabel
            label="내가 낸 요청만"
            control={
              <Checkbox
                checked={query.mine === true}
                onChange={(e) => update({ mine: e.target.checked ? "true" : undefined })}
              />
            }
          />
        )}
      </Stack>
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      <TableContainer>
        <Table size="small" aria-label="승인·확인 요청 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "asc" ? "asc" : "desc"}
                      onClick={() => sortBy(col.sort)}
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
            {list.data?.items?.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell>{formatDateTime(r.requestedAt)}</TableCell>
                <TableCell>{reviewKindLabel(r.kind)}</TableCell>
                <TableCell>{requestTypeLabel(r.requestType)}</TableCell>
                <TableCell>
                  <Link to={`${REVIEWS_PATH}/${r.id}`}>{r.summary || "요청 보기"}</Link>
                </TableCell>
                <TableCell>{r.requestedBy?.name}</TableCell>
                <TableCell>{r.reviewer?.name ?? ""}</TableCell>
                <TableCell>{reviewStatusLabel(r.status)}</TableCell>
                <TableCell>{r.decidedBy?.name ?? ""}</TableCell>
                <TableCell>{r.decidedAt ? formatDateTime(r.decidedAt) : ""}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 요청이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={(query.page ?? 1) - 1}
        rowsPerPage={query.size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, page) => update({ page: String(page + 1) }, true)}
        onRowsPerPageChange={(e) => update({ size: e.target.value })}
      />
    </Box>
  );
}
