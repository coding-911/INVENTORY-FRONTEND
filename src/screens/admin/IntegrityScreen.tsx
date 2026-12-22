import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  TableCell,
  TableRow,
  Typography,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
} from "../common/lists";
import { WorkError } from "../common/work";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import {
  CHECK_CODES,
  checkGuide,
  checkLabel,
  type IntegrityResult,
  runSummary,
  toIntegrityQuery,
  useIntegrityResults,
  useIntegrityRun,
} from "./integrity";
import { targetPath } from "./reviews";
import { FilterBar, ListTable } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";

const COLUMNS = [
  { label: "점검" },
  { label: "대상" },
  { label: "내용" },
  { label: "처음 발견" },
  { label: "마지막 발견" },
  { label: "해결" },
];

/** 끝까지 읽어야 어긋난 것을 알 수 있는 칸. 줄이지 않고 줄을 바꾼다. */
const WRAP = { whiteSpace: "normal" } as const;

/** 대상 이름. 열 화면이 있으면 링크. */
function TargetCell({ result }: { result: IntegrityResult }) {
  const path = targetPath(result.target);
  const label = result.targetLabel ?? `${result.targetType} ${result.targetKey}`;
  return path ? <Link to={path}>{label}</Link> : label;
}

/** 배정 초과(C5 보유 재고, C14 검수 대기)를 고칠 배정 현황: 그 제품·출처의 배정 중인 배정. */
const FIX_SOURCE: Record<string, string> = { C5: "STOCK", C14: "RECEIVED" };

/** 결과 한 줄의 안내. 사용자가 고칠 수 있는 점검은 고칠 곳(배정 현황)으로 잇는다. */
function GuideLine({ result }: { result: IntegrityResult }) {
  const { guide, fixable } = checkGuide(result.checkCode);
  const source = FIX_SOURCE[result.checkCode ?? ""];
  const productId = result.target?.type === "PRODUCT" ? result.target.id : undefined;
  return (
    <Typography variant="body2" color="text.secondary">
      {guide}
      {fixable && source && productId && (
        <>
          {" "}
          <Link
            to={`${ALLOCATIONS_PATH}?${new URLSearchParams({ productId, sourceType: source })}`}
          >
            배정 현황
          </Link>
        </>
      )}
    </Typography>
  );
}

/**
 * S-95 정합성 점검 (AUDIT_VIEW, 불변 조건 목록 10절). 매일 04:00에 C1~C16을 돌린 결과를 본다. 기본은 해결
 * 안 된 결과만. 다음 점검에서 더 걸리지 않으면 해결 시각이 채워진다. "지금 실행"으로 바로 다시 돌린다. 해결 안 된
 * 결과가 있으면 월 마감을 못 하므로 맨 위에 늘 알리고, 결과마다 고칠 방법(직접 고침 또는 개발 담당자에게 알림)을 한 줄 보인다.
 */
export function IntegrityScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toIntegrityQuery(search);
  const list = useIntegrityResults(query);
  const run = useIntegrityRun();

  function update(changes: Record<string, string | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  return (
    <Box>
      <PageHeader
        title="정합성 점검"
        actions={
          <Button variant="contained" onClick={() => run.mutate()} disabled={run.isPending}>
            지금 실행
          </Button>
        }
      />
      <Alert severity="info" sx={{ mb: 2 }}>
        고친 뒤 지금 실행을 누르면 해결로 바뀝니다. 해결 안 된 결과가 있으면 월 마감을 할 수
        없습니다.
      </Alert>
      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <FormControl sx={{ minWidth: 160, maxWidth: 360 }}>
          <InputLabel id="integrity-check-filter">점검</InputLabel>
          <Select
            labelId="integrity-check-filter"
            label="점검"
            value={query.checkCode ?? ""}
            onChange={(e) => update({ checkCode: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {CHECK_CODES.map((c) => (
              <MenuItem key={c} value={c}>
                {checkLabel(c)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel
          label="해결 안 된 것만"
          control={
            <Checkbox
              checked={query.openOnly !== false}
              onChange={(e) => update({ openOnly: e.target.checked ? undefined : "false" })}
            />
          }
        />
      </FilterBar>
      {run.isSuccess && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {runSummary(run.data)}
        </Alert>
      )}
      {run.isError && <WorkError error={run.error} />}
      <ListTable
        label="정합성 점검 결과"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty={query.openOnly !== false ? "해결 안 된 결과가 없습니다." : "점검 결과가 없습니다."}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((r) => (
          <TableRow key={r.id}>
            <TableCell sx={WRAP}>
              {r.checkCode} {r.checkName}
            </TableCell>
            <TableCell sx={WRAP}>
              <TargetCell result={r} />
            </TableCell>
            <TableCell sx={WRAP}>
              {r.summary}
              <GuideLine result={r} />
            </TableCell>
            <TableCell>{formatDateTime(r.firstFoundAt)}</TableCell>
            <TableCell>{formatDateTime(r.lastFoundAt)}</TableCell>
            <TableCell>{r.resolvedAt ? formatDateTime(r.resolvedAt) : "해결 안 됨"}</TableCell>
          </TableRow>
        ))}
      </ListTable>
    </Box>
  );
}
