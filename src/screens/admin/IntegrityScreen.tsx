import { ADMIN_HUB } from "../common/menu";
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
import {
  CHECK_CODES,
  type IntegrityResult,
  runSummary,
  toIntegrityQuery,
  useIntegrityResults,
  useIntegrityRun,
} from "./integrity";
import { targetPath } from "./reviews";
import { FilterBar, ListTable } from "../common/ListTable";
import { HubTabs, PageHeader } from "../common/PageHeader";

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

/**
 * S-95 정합성 점검 (AUDIT_VIEW, 불변 조건 목록 10절). 매일 04:00에 C1~C16을 돌린 결과를 본다. 기본은 해결
 * 안 된 결과만. 다음 점검에서 더 걸리지 않으면 해결 시각이 채워진다. "지금 실행"으로 바로 다시 돌린다.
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
      <HubTabs hub={ADMIN_HUB} />
      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <FormControl sx={{ minWidth: 120 }}>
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
                {c}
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
            <TableCell sx={WRAP}>{r.summary}</TableCell>
            <TableCell>{formatDateTime(r.firstFoundAt)}</TableCell>
            <TableCell>{formatDateTime(r.lastFoundAt)}</TableCell>
            <TableCell>{r.resolvedAt ? formatDateTime(r.resolvedAt) : "해결 안 됨"}</TableCell>
          </TableRow>
        ))}
      </ListTable>
    </Box>
  );
}
