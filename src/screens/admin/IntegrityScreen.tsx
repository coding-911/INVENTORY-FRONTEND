import { ADMIN_HUB } from "../common/menu";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  PAGE_SIZES,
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
import { FilterBar } from "../common/ListTable";
import { HubTabs, PageHeader } from "../common/PageHeader";

const COLUMNS = ["점검", "대상", "내용", "처음 발견", "마지막 발견", "해결"];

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
      <PageHeader title="정합성 점검" />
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
        <Button variant="outlined" onClick={() => run.mutate()} disabled={run.isPending}>
          지금 실행
        </Button>
      </FilterBar>
      {run.isSuccess && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {runSummary(run.data)}
        </Alert>
      )}
      {run.isError && <WorkError error={run.error} />}
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      <TableContainer>
        <Table aria-label="정합성 점검 결과">
          <TableHead>
            <TableRow>
              {COLUMNS.map((c) => (
                <TableCell key={c} sx={{ whiteSpace: "nowrap" }}>
                  {c}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  {r.checkCode} {r.checkName}
                </TableCell>
                <TableCell>
                  <TargetCell result={r} />
                </TableCell>
                <TableCell>{r.summary}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {formatDateTime(r.firstFoundAt)}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{formatDateTime(r.lastFoundAt)}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {r.resolvedAt ? formatDateTime(r.resolvedAt) : "해결 안 됨"}
                </TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>
                  {query.openOnly !== false
                    ? "해결 안 된 결과가 없습니다."
                    : "점검 결과가 없습니다."}
                </TableCell>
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
