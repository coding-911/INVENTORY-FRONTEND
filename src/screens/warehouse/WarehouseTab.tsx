import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TableRow,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCan } from "../../auth/can";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  useSearchText,
  type ListColumn,
} from "../common/lists";
import {
  WarehouseConfirmDialog,
  WarehouseFormDialog,
  type ConfirmAction,
} from "./WarehouseDialogs";
import {
  toWarehouseQuery,
  useWarehouseList,
  WAREHOUSES_PATH,
  type Warehouse,
  type WarehouseSortField,
} from "./warehouses";
import { FilterBar, ListTable, LongCell } from "../common/ListTable";
import { ListEmpty } from "../common/ListEmpty";
import { MoreActions } from "../common/MoreActions";
import { StatusChip } from "../common/DetailList";

const COLUMNS: (ListColumn & { sort?: WarehouseSortField })[] = [
  { label: "코드", sort: "warehouseCode", kind: "code" },
  { label: "이름", sort: "warehouseName" },
  { label: "상태" },
  { label: "주소" },
  { label: "등록한 때", sort: "createdAt", kind: "date" },
  { label: "" },
];

type Action = "form" | ConfirmAction;

/** S-25 창고 탭. 삭제된 창고는 나오지 않는다. */
export function WarehouseTab() {
  const [search, setSearch] = useSearchParams();
  const query = toWarehouseQuery(search);
  const list = useWarehouseList(query);
  const canManage = useCan("MASTER_MANAGE");
  const keyword = useSearchText("keyword");
  const sort = useListSort(COLUMNS, "warehouseCode,asc", keyword.changes);
  // 대상은 닫힌 뒤에도 남겨 둔다. 닫히는 동안 대화상자 내용이 비지 않게.
  const [target, setTarget] = useState<Warehouse>();
  const [action, setAction] = useState<Action>();
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>();

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
    );
  }

  function start(next: Action, warehouse: Warehouse) {
    setTarget(warehouse);
    setAction(next);
    if (next !== "form") setConfirmAction(next);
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
        <FormControl sx={{ minWidth: 140 }}>
          <InputLabel id="warehouse-active-filter">상태</InputLabel>
          <Select
            labelId="warehouse-active-filter"
            label="상태"
            value={query.isActive === undefined ? "" : String(query.isActive)}
            onChange={(e) => update({ isActive: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            <MenuItem value="true">사용</MenuItem>
            <MenuItem value="false">사용 중지</MenuItem>
          </Select>
        </FormControl>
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
        {list.data?.items?.map((warehouse) => (
          <TableRow key={warehouse.id}>
            <TableCell>{warehouse.warehouseCode}</TableCell>
            <LongCell text={warehouse.warehouseName} maxWidth={240} />
            <TableCell>
              <StatusChip
                label={warehouse.isActive ? "사용" : "사용 중지"}
                tone={warehouse.isActive ? "positive" : "neutral"}
              />
            </TableCell>
            <LongCell text={warehouse.address} />
            <TableCell>{formatDateTime(warehouse.createdAt)}</TableCell>
            <TableCell align="right">
              <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                <Button
                  component={Link}
                  to={`${WAREHOUSES_PATH}?tab=location&warehouseId=${warehouse.id}`}
                  aria-label={`${warehouse.warehouseCode} 위치 보기`}
                >
                  위치 보기
                </Button>
                {canManage && (
                  <>
                    <Button
                      aria-label={`${warehouse.warehouseCode} 고치기`}
                      onClick={() => start("form", warehouse)}
                    >
                      고치기
                    </Button>
                    <MoreActions
                      variant="text"
                      ariaLabel={`${warehouse.warehouseCode} 더 보기`}
                      items={[
                        {
                          label: warehouse.isActive ? "사용 중지" : "다시 사용",
                          onClick: () => start("toggle", warehouse),
                        },
                        {
                          label: "삭제",
                          danger: true,
                          onClick: () => start("delete", warehouse),
                          disabledReason: warehouse.hasLocations
                            ? "위치가 있어 지울 수 없습니다. 사용 중지하세요"
                            : undefined,
                        },
                      ]}
                    />
                  </>
                )}
              </Stack>
            </TableCell>
          </TableRow>
        ))}
      </ListTable>

      <WarehouseFormDialog
        open={action === "form"}
        warehouse={target}
        onClose={() => setAction(undefined)}
      />
      <WarehouseConfirmDialog
        open={action === "toggle" || action === "delete"}
        action={confirmAction}
        warehouse={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
