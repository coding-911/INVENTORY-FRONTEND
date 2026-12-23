import { Box, TableCell, TextField } from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { StatusChip } from "../common/DetailList";
import { ListEmpty } from "../common/ListEmpty";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  hasFilters,
  nextSearch,
  useListSort,
  useSearchText,
} from "../common/lists";
import { STOCK_CONDITIONS, toWarehouseStockQuery, useWarehouseStockList } from "./inventory";
import { StockQuantity } from "./StockQuantity";
import { CONDITION_HINTS, warehouseStockPath } from "./stockRows";

/** 정렬할 수 있는 항목은 API "창고별 재고". 수량 열은 다른 보기와 같은 순서다. */
const COLUMNS: { label: string; hint?: string; sort?: string; numeric?: boolean }[] = [
  { label: "창고 코드", sort: "warehouseCode" },
  { label: "창고 이름", sort: "warehouseName" },
  { label: "상태" },
  { label: "주소" },
  ...STOCK_CONDITIONS.map((c) => ({
    label: c.label,
    hint: CONDITION_HINTS[c.value],
    numeric: true,
  })),
  { label: "합계", sort: "quantity", numeric: true },
];

/** S-40 재고의 창고별 보기에서 창고를 고르는 목록. 창고마다 상태별 수량과 합계를 보이고, 줄을 누르면 그 창고에 있는 재고를 보인다. */
export function StockWarehouses() {
  const [search, setSearch] = useSearchParams();
  const query = toWarehouseStockQuery(search);
  const list = useWarehouseStockList(query);
  const keyword = useSearchText("keyword");
  const sort = useListSort(COLUMNS, "warehouseCode,asc", keyword.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  return (
    <Box>
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="창고 코드·이름"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
      </FilterBar>
      <ListTable
        label="창고 목록"
        columns={COLUMNS}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty={<ListEmpty subject="창고가" />}
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((row) => {
          const to = warehouseStockPath(row.warehouse!.id!);
          return (
            <ListRow key={row.warehouse!.id} to={to}>
              <TableCell>
                <Link to={to}>{row.warehouse?.warehouseCode}</Link>
              </TableCell>
              <LongCell text={row.warehouse?.warehouseName} maxWidth={200} wrap />
              <TableCell>
                <StatusChip
                  label={row.isActive ? "사용" : "사용 중지"}
                  tone={row.isActive ? "positive" : "neutral"}
                />
              </TableCell>
              {/* 태블릿에서도 합계까지 옆으로 밀지 않고 보이게 주소를 더 줄인다. */}
              <LongCell text={row.address} sx={{ maxWidth: { xs: 100, lg: 200 } }} />
              {STOCK_CONDITIONS.map((c) => (
                <TableCell key={c.value} align="right">
                  <StockQuantity
                    value={row.conditionQuantities?.[c.value] ?? 0}
                    condition={c.value}
                  />
                </TableCell>
              ))}
              <TableCell align="right">
                <StockQuantity value={row.quantity} strong />
              </TableCell>
            </ListRow>
          );
        })}
      </ListTable>
    </Box>
  );
}
