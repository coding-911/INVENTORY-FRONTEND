import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, hasFilters, clearedSearch } from "../common/lists";
import { useCategories } from "../product/categories";
import { ProductPicker } from "../product/ProductPicker";
import { StockOperatorPicker, useStockOperators } from "../user/StockOperatorPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import { useWarehouseOptions } from "../warehouse/warehouses";
import { StockCountPrepareDialog } from "./StockCountPrepareDialog";
import {
  scopeLabel,
  STOCK_COUNT_STATUSES,
  STOCK_COUNTS_PATH,
  stockCountStatusLabel,
  stockCountStatusTone,
  toStockCountQuery,
  useStockCountList,
} from "./stockCounts";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListTable, ListRow } from "../common/ListTable";
import { STOCK_HUB } from "../common/menu";

const COLUMNS = [
  { label: "실사 번호", sort: "countNo" },
  { label: "기준일", sort: "baseDate" },
  { label: "범위" },
  { label: "담당자" },
  { label: "상태", sort: "status" },
  { label: "메모" },
];

/**
 * S-80 실사 목록 (기능별 가이드 J1). 기본은 기준일 최신순. 창고·위치·품목군·제품 조건은 범위가 그것과 겹치는
 * 실사다. 준비는 STOCK_OPERATE.
 */
export function StockCountListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toStockCountQuery(search);
  const list = useStockCountList(query);
  const operators = useStockOperators();
  const warehouses = useWarehouseOptions();
  const categories = useCategories();
  const [countNo, setCountNo] = useState(query.countNo ?? "");
  const [prepare, setPrepare] = useState({ open: false, key: 0 });
  const statuses = query.status ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "baseDate,desc").split(",");
  const assignee = (operators.data ?? []).find((o) => o.id === query.assigneeId) ?? null;

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }
  function submit() {
    update({ countNo: countNo.trim() || undefined });
  }
  function sortBy(field: string) {
    const dir = sortField === field && sortDir === "desc" ? "asc" : "desc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <PageHeader
        title="재고 실사"
        actions={
          <Can need="STOCK_OPERATE">
            <Button
              variant="contained"
              onClick={() => setPrepare((p) => ({ open: true, key: p.key + 1 }))}
            >
              실사 준비
            </Button>
          </Can>
        }
      />
      <HubTabs hub={STOCK_HUB} />

      <FilterBar
        onSubmit={submit}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField label="실사 번호" value={countNo} onChange={(e) => setCountNo(e.target.value)} />
        <FormControl sx={{ minWidth: 150, maxWidth: 320 }}>
          <InputLabel id="count-status-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="count-status-filter"
            label="상태"
            value={statuses}
            onChange={(e) => {
              const value = e.target.value;
              update({ status: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(stockCountStatusLabel).join(", ")}
          >
            {STOCK_COUNT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                <Checkbox size="small" checked={statuses.includes(s.value)} />
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <StockOperatorPicker
          size="small"
          value={assignee}
          onChange={(next) => update({ assigneeId: next?.id })}
        />
        <TextField
          type="date"
          label="기준일부터"
          value={query.baseDateFrom ?? ""}
          onChange={(e) => update({ baseDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          label="기준일까지"
          value={query.baseDateTo ?? ""}
          onChange={(e) => update({ baseDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <FormControl sx={{ minWidth: 150 }}>
          <InputLabel id="count-warehouse-filter">창고</InputLabel>
          <Select
            labelId="count-warehouse-filter"
            label="창고"
            value={query.warehouseId ?? ""}
            onChange={(e) => update({ warehouseId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {(warehouses.data ?? []).map((w) => (
              <MenuItem key={w.id} value={w.id}>
                {w.warehouseName}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl sx={{ minWidth: 150 }}>
          <InputLabel id="count-category-filter">품목군</InputLabel>
          <Select
            labelId="count-category-filter"
            label="품목군"
            value={query.categoryId ?? ""}
            onChange={(e) => update({ categoryId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {(categories.data ?? []).map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {/* 위치·제품은 이름을 주소에 넣지 않으므로 고른 뒤에는 "적용 중"으로만 보이고 지울 수 있다. */}
        {query.locationId ? (
          <Chip label="위치 조건 적용 중" onDelete={() => update({ locationId: undefined })} />
        ) : (
          <LocationPicker
            label="위치"
            types={["INTERNAL"]}
            value={null}
            onChange={(next) => update({ locationId: next?.id })}
          />
        )}
        {query.productId ? (
          <Chip label="제품 조건 적용 중" onDelete={() => update({ productId: undefined })} />
        ) : (
          <ProductPicker
            includeInactive
            value={null}
            onChange={(next) => update({ productId: next?.id })}
          />
        )}
      </FilterBar>

      <ListTable
        label="실사 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 실사가 없습니다."
        sort={{
          field: sortField,
          dir: sortDir === "desc" ? "desc" : "asc",
          onSort: sortBy,
        }}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((c) => (
          <ListRow key={c.id} to={`${STOCK_COUNTS_PATH}/${c.id}`}>
            <TableCell>
              <Link to={`${STOCK_COUNTS_PATH}/${c.id}`}>{c.countNo}</Link>
            </TableCell>
            <TableCell>{c.baseDate}</TableCell>
            <TableCell sx={{ whiteSpace: "normal" }}>
              {(c.scopes ?? []).map(scopeLabel).join(", ")}
            </TableCell>
            <TableCell>{c.assignee?.name}</TableCell>
            <TableCell>
              <StatusChip
                label={stockCountStatusLabel(c.status)}
                tone={stockCountStatusTone(c.status)}
              />
            </TableCell>
            <TableCell>{c.note ?? ""}</TableCell>
          </ListRow>
        ))}
      </ListTable>
      {prepare.key > 0 && (
        <StockCountPrepareDialog
          key={prepare.key}
          open={prepare.open}
          onClose={() => setPrepare((p) => ({ ...p, open: false }))}
        />
      )}
    </Box>
  );
}
