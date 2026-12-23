import { Alert, Box, Button, MenuItem, TableCell, TableRow, TextField } from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { CHANGE_TABS } from "../common/menu";
import { DateFilter } from "../common/DateFilter";
import {
  DEFAULT_PAGE_SIZE,
  clearedSearch,
  formatDateTime,
  hasFilters,
  nextSearch,
  type ListColumn,
} from "../common/lists";
import { FilterBar, ListTable } from "../common/ListTable";
import { PageHeader, PageTabs } from "../common/PageHeader";
import {
  type CostChange,
  COST_TARGET_TYPES,
  costChangePath,
  costTargetLabel,
  describeCostChange,
  toCostChangeQuery,
  useCostChanges,
} from "./costChanges";

const COLUMNS: ListColumn[] = [
  { label: "바꾼 때", kind: "date" },
  { label: "대상" },
  { label: "항목" },
  { label: "전" },
  { label: "후" },
  { label: "사유" },
  { label: "바꾼 사람" },
];

function TargetCell({ change }: { change: CostChange }) {
  const path = costChangePath(change);
  const label = change.targetLabel ?? "";
  return (
    <>
      {costTargetLabel(change.targetType)} · {path ? <Link to={path}>{label}</Link> : label}
    </>
  );
}

/** 한 프로젝트·문서·대상만 볼 때의 안내. */
const SCOPE_TEXT: Record<string, string> = {
  projectId: "이 프로젝트의 단가·부대비용·대여료",
  tradeDocumentId: "이 거래 문서의 품목 단가와 연결한 부대비용",
  targetId: "한 대상",
};

/**
 * S-87 금액 변경 이력 (COST_VIEW, 가이드 K1·O4). 품목 단가·부대비용·대여료·초기 재고 단가·발주 없이 입고 단가를 누가
 * 언제 바꿨는지 최근 것부터 본다. 한 번에 바꾼 항목들은 한 건으로 묶어 보이고(바꾼 때·대상·사유·바꾼 사람은 한 번만),
 * 단가·금액에는 그때의 통화를 붙인다(CO10). 통합 변경 이력(S-94)에는 섞지 않는다(금액은 COST_VIEW만 본다, INV-83). 프로젝트(S-31)·거래 문서(S-34)·
 * 대차(S-72)에서 오면 그것만 보인다.
 */
export function CostChangeScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toCostChangeQuery(search);
  const list = useCostChanges(query);
  const scope = (["projectId", "tradeDocumentId", "targetId"] as const).find((key) => query[key]);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage), { flushSync: true });
  }

  const items = list.data?.items ?? [];
  return (
    <Box>
      <PageHeader
        title="금액 변경 이력"
        views={<PageTabs label="변경 이력" tabs={CHANGE_TABS} />}
      />
      <FilterBar onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}>
        <TextField
          select
          label="대상"
          value={query.targetType ?? ""}
          onChange={(e) => update({ targetType: e.target.value || undefined })}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="">전체</MenuItem>
          {COST_TARGET_TYPES.map((t) => (
            <MenuItem key={t.value} value={t.value}>
              {t.label}
            </MenuItem>
          ))}
        </TextField>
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

      {scope && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() =>
                update({ projectId: undefined, tradeDocumentId: undefined, targetId: undefined })
              }
            >
              모든 이력 보기
            </Button>
          }
        >
          {scope === "targetId" && items[0]?.targetLabel
            ? `${costTargetLabel(items[0].targetType)} ${items[0].targetLabel}의 변경 이력만 봅니다.`
            : `${SCOPE_TEXT[scope]}의 변경 이력만 봅니다.`}
        </Alert>
      )}

      <ListTable
        label="금액 변경 이력"
        columns={COLUMNS}
        query={list}
        rowCount={items.length}
        empty="조건에 맞는 금액 변경 이력이 없습니다."
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {items.flatMap((change) => {
          const rows = describeCostChange(change);
          const span = rows.length || 1;
          // 묶음의 첫 줄에만 바꾼 때·대상·사유·바꾼 사람을 두고 아래 줄까지 합친다.
          return (rows.length ? rows : [{ item: "—", before: "—", after: "—" }]).map((row, i) => (
            <TableRow key={`${change.id}-${i}`}>
              {i === 0 && (
                <>
                  <TableCell rowSpan={span}>{formatDateTime(change.changedAt)}</TableCell>
                  <TableCell rowSpan={span}>
                    <TargetCell change={change} />
                  </TableCell>
                </>
              )}
              <TableCell>{row.item}</TableCell>
              <TableCell sx={{ whiteSpace: "normal" }}>{row.before}</TableCell>
              <TableCell sx={{ whiteSpace: "normal" }}>{row.after}</TableCell>
              {i === 0 && (
                <>
                  <TableCell rowSpan={span} sx={{ whiteSpace: "normal", minWidth: 160 }}>
                    {change.reason ?? "—"}
                  </TableCell>
                  <TableCell rowSpan={span}>{change.changedBy?.name ?? "—"}</TableCell>
                </>
              )}
            </TableRow>
          ));
        })}
      </ListTable>
    </Box>
  );
}
