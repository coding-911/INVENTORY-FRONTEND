import {
  Box,
  Button,
  Checkbox,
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
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import { DateFilter } from "../common/DateFilter";
import { MoreFilters } from "../common/MoreFilters";
import { useLocationOf } from "../equipment/equipment";
import { CategoryPicker } from "../product/CategoryPicker";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { StockOperatorPicker, useStockOperators } from "../user/StockOperatorPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import { WarehousePicker } from "../warehouse/WarehousePicker";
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
import { PageHeader } from "../common/PageHeader";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListTable, ListRow, LongCell } from "../common/ListTable";

const COLUMNS: ListColumn[] = [
  { label: "실사 번호", sort: "countNo", kind: "code" },
  { label: "상태", sort: "status" },
  { label: "기준일", sort: "baseDate", kind: "date" },
  { label: "범위" },
  { label: "담당자" },
  { label: "메모" },
];

/**
 * S-80 실사 목록 (기능별 가이드 J1). 기본은 기준일 최신순. 창고·위치·품목군·제품 조건은 범위가 그것과 겹치는
 * 실사다. 이 넷은 "조건 더 보기" 안에 접어 둔다. 준비는 STOCK_OPERATE.
 */
export function StockCountListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toStockCountQuery(search);
  const list = useStockCountList(query);
  const operators = useStockOperators();
  const countNo = useSearchText("countNo");
  const [prepare, setPrepare] = useState({ open: false, key: 0 });
  const statuses = query.status ?? [];
  const sort = useListSort(COLUMNS, "baseDate,desc", countNo.changes);
  const assignee = (operators.data ?? []).find((o) => o.id === query.assigneeId) ?? null;
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const location = useLocationOf(query.locationId);
  const product = useProduct(query.productId ?? "", !!query.productId);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...countNo.changes, ...changes }, keepPage),
      { flushSync: true },
    );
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

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="실사 번호"
          value={countNo.text}
          onChange={(e) => countNo.setText(e.target.value)}
        />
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
        <DateFilter
          label="기준일부터"
          value={query.baseDateFrom}
          onChange={(date) => update({ baseDateFrom: date || undefined })}
        />
        <DateFilter
          label="기준일까지"
          value={query.baseDateTo}
          onChange={(date) => update({ baseDateTo: date || undefined })}
        />
        <MoreFilters
          count={
            [query.warehouseId, query.categoryId, query.locationId, query.productId].filter(Boolean)
              .length
          }
        >
          <WarehousePicker
            value={query.warehouseId}
            onChange={(warehouseId) => update({ warehouseId })}
          />
          <CategoryPicker
            value={query.categoryId}
            onChange={(categoryId) => update({ categoryId })}
            sx={{ minWidth: 200 }}
          />
          <LocationPicker
            label="위치"
            types={["INTERNAL"]}
            value={query.locationId ? (location.data ?? { id: query.locationId }) : null}
            onChange={(next) => update({ locationId: next?.id })}
          />
          <ProductPicker
            includeInactive
            value={query.productId ? (product.data ?? { id: query.productId }) : null}
            onChange={(next) => update({ productId: next?.id })}
          />
        </MoreFilters>
      </FilterBar>

      <ListTable
        label="실사 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 실사가 없습니다."
        sort={sort}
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
            <TableCell>
              <StatusChip
                label={stockCountStatusLabel(c.status)}
                tone={stockCountStatusTone(c.status)}
              />
            </TableCell>
            <TableCell>{c.baseDate}</TableCell>
            <TableCell sx={{ whiteSpace: "normal" }}>
              {(c.scopes ?? []).map(scopeLabel).join(", ")}
            </TableCell>
            <TableCell>{c.assignee?.name}</TableCell>
            <LongCell text={c.note} />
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
