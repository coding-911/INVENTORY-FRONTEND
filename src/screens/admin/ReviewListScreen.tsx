import {
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { useCan } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
} from "../common/lists";
import {
  REQUEST_TYPES,
  requestTypeLabel,
  REVIEW_KINDS,
  REVIEW_STATUSES,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStatusLabel,
  reviewStatusTone,
  toReviewQuery,
  useReviewList,
} from "./reviews";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { StatusChip } from "../common/DetailList";
import { PageHeader } from "../common/PageHeader";

const COLUMNS = [
  { label: "요청한 때", sort: "requestedAt" },
  { label: "상태" },
  { label: "구분" },
  { label: "요청 유형" },
  { label: "내용" },
  { label: "요청한 사람" },
  { label: "승인자" },
  { label: "처리한 사람" },
  { label: "처리한 때", sort: "decidedAt" },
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
  const sort = useListSort(COLUMNS, "requestedAt,desc");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  return (
    <Box>
      <PageHeader title="승인·확인 대기함" />
      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <FormControl sx={{ minWidth: 160, maxWidth: 320 }}>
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
        <FormControl sx={{ minWidth: 130 }}>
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
        <FormControl sx={{ minWidth: 170 }}>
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
      </FilterBar>
      <ListTable
        label="승인·확인 요청 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 요청이 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((r) => (
          <ListRow key={r.id} to={`${REVIEWS_PATH}/${r.id}`}>
            <TableCell>{formatDateTime(r.requestedAt)}</TableCell>
            <TableCell>
              <StatusChip label={reviewStatusLabel(r.status)} tone={reviewStatusTone(r.status)} />
            </TableCell>
            <TableCell>{reviewKindLabel(r.kind)}</TableCell>
            <TableCell>{requestTypeLabel(r.requestType)}</TableCell>
            <LongCell text={r.summary} maxWidth={360}>
              <Link to={`${REVIEWS_PATH}/${r.id}`}>{r.summary || "요청 보기"}</Link>
            </LongCell>
            <TableCell>{r.requestedBy?.name}</TableCell>
            <TableCell>{r.reviewer?.name ?? ""}</TableCell>
            <TableCell>{r.decidedBy?.name ?? ""}</TableCell>
            <TableCell>{r.decidedAt ? formatDateTime(r.decidedAt) : ""}</TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}
