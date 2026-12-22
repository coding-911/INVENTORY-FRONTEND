import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TableRow,
  TextField,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { CHANGE_TABS } from "../common/menu";
import { DateFilter } from "../common/DateFilter";
import {
  DEFAULT_PAGE_SIZE,
  clearedSearch,
  formatDateTime,
  hasFilters,
  nextSearch,
  useSearchText,
} from "../common/lists";
import { FilterBar, ListTable } from "../common/ListTable";
import { usePermissions } from "../user/roles";
import { PageHeader, PageTabs } from "../common/PageHeader";
import {
  type ChangeHistory,
  TARGET_TYPES,
  changeTargetPath,
  describeChange,
  targetTypeLabel,
  toChangeQuery,
  useChangeHistory,
} from "./changes";

const COLUMNS = [
  { label: "바꾼 때" },
  { label: "대상" },
  { label: "항목" },
  { label: "전" },
  { label: "후" },
  { label: "사유" },
  { label: "바꾼 사람" },
];

/** 대상 종류와 이름. 열 화면이 있으면 링크. */
function TargetCell({ change }: { change: ChangeHistory }) {
  const path = changeTargetPath(change);
  const label = change.targetLabel ?? "";
  return (
    <>
      {targetTypeLabel(change.targetType)} · {path ? <Link to={path}>{label}</Link> : label}
    </>
  );
}

/**
 * S-94 변경 이력 (AUDIT_VIEW, 가이드 O4). 거래 문서·대차·배정·장비·보증·제품·마감·계정·역할에서 사람이 바꾼 기록을
 * 최근 것부터 본다. 재고 처리는 처리 이력(S-48)에서 본다. 대상 화면에서 오면 그 대상(`targetId`)만, 프로젝트 상세에서
 * 오면 그 프로젝트의 거래 문서·대차 문서·배정(`projectId`)만 보인다.
 */
export function ChangeHistoryScreen() {
  // 역할의 권한 변경을 이름으로 보인다. 못 읽으면 권한 코드 그대로다.
  const permissions = usePermissions();
  const permissionNames = new Map(
    (permissions.data ?? []).map((p) => [p.code ?? "", p.name ?? p.code ?? ""]),
  );
  const [search, setSearch] = useSearchParams();
  const query = toChangeQuery(search);
  const list = useChangeHistory(query);
  const keyword = useSearchText("keyword");
  const types = query.targetType ?? [];

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
      { flushSync: true },
    );
  }

  const items = list.data?.items ?? [];
  return (
    <Box>
      <PageHeader title="변경 이력" />
      <PageTabs label="변경 이력" tabs={CHANGE_TABS} />
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <FormControl sx={{ minWidth: 160, maxWidth: 360 }}>
          <InputLabel id="change-target-filter">대상</InputLabel>
          <Select<string[]>
            multiple
            labelId="change-target-filter"
            label="대상"
            value={types}
            onChange={(e) => {
              const value = e.target.value;
              update({ targetType: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) =>
              values.map((v) => targetTypeLabel(v as ChangeHistory["targetType"])).join(", ")
            }
          >
            {TARGET_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                <Checkbox size="small" checked={types.includes(t.value)} />
                <ListItemText primary={t.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <TextField
          label="문서·대차 번호, 제품, 시리얼, 달"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
          sx={{ minWidth: 260 }}
        />
        <DateFilter
          label="바꾼 날부터"
          value={query.changedFrom}
          onChange={(date) => update({ changedFrom: date || undefined })}
        />
        <DateFilter
          label="바꾼 날까지"
          value={query.changedTo}
          onChange={(date) => update({ changedTo: date || undefined })}
        />
      </FilterBar>

      {query.targetId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => update({ targetId: undefined })}>
              모든 대상 보기
            </Button>
          }
        >
          {items[0]?.targetLabel
            ? `${targetTypeLabel(items[0].targetType)} ${items[0].targetLabel}의 변경 이력만 봅니다.`
            : "한 대상의 변경 이력만 봅니다."}
        </Alert>
      )}

      {query.projectId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => update({ projectId: undefined })}>
              모든 대상 보기
            </Button>
          }
        >
          한 프로젝트의 거래 문서·대차 문서·배정 변경 이력만 봅니다.
        </Alert>
      )}

      <ListTable
        label="변경 이력"
        columns={COLUMNS}
        query={list}
        rowCount={items.length}
        empty="조건에 맞는 변경 이력이 없습니다."
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {items.map((change) => {
          const row = describeChange(change, permissionNames);
          return (
            <TableRow key={change.id}>
              <TableCell>{formatDateTime(change.changedAt)}</TableCell>
              <TableCell>
                <TargetCell change={change} />
              </TableCell>
              <TableCell>{row.item}</TableCell>
              <TableCell sx={{ whiteSpace: "normal" }}>{row.before}</TableCell>
              <TableCell sx={{ whiteSpace: "normal" }}>{row.after}</TableCell>
              <TableCell sx={{ whiteSpace: "normal", minWidth: 160 }}>
                {change.reason ?? "—"}
              </TableCell>
              <TableCell>{change.changedBy?.name ?? "—"}</TableCell>
            </TableRow>
          );
        })}
      </ListTable>
    </Box>
  );
}
