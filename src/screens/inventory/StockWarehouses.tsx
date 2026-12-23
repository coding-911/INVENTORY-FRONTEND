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
import {
  toWarehouseQuery,
  useWarehouseList,
  type WarehouseSortField,
} from "../warehouse/warehouses";
import { warehouseStockPath } from "./stockRows";

const COLUMNS: { label: string; sort?: WarehouseSortField }[] = [
  { label: "창고 코드", sort: "warehouseCode" },
  { label: "창고 이름", sort: "warehouseName" },
  { label: "상태" },
  { label: "주소" },
];

/** S-40 재고의 창고별 보기에서 창고를 고르는 목록. 줄을 누르면 그 창고에 있는 재고를 보인다. */
export function StockWarehouses() {
  const [search, setSearch] = useSearchParams();
  const query = toWarehouseQuery(search);
  const list = useWarehouseList(query);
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
        {list.data?.items?.map((warehouse) => {
          const to = warehouseStockPath(warehouse.id!);
          return (
            <ListRow key={warehouse.id} to={to}>
              <TableCell>
                <Link to={to}>{warehouse.warehouseCode}</Link>
              </TableCell>
              <LongCell text={warehouse.warehouseName} />
              <TableCell>
                <StatusChip
                  label={warehouse.isActive ? "사용" : "사용 중지"}
                  tone={warehouse.isActive ? "positive" : "neutral"}
                />
              </TableCell>
              <LongCell text={warehouse.address} />
            </ListRow>
          );
        })}
      </ListTable>
    </Box>
  );
}
