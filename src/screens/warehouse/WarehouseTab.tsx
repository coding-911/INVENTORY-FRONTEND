import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can, useCan } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, formatDateTime, nextSearch, PAGE_SIZES } from "../common/lists";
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

const COLUMNS: { label: string; sort?: WarehouseSortField }[] = [
  { label: "코드", sort: "warehouseCode" },
  { label: "이름", sort: "warehouseName" },
  { label: "주소" },
  { label: "상태" },
  { label: "등록한 때", sort: "createdAt" },
  { label: "" },
];

type Action = "form" | ConfirmAction;

/** S-25 창고 탭. 삭제된 창고는 나오지 않는다. */
export function WarehouseTab() {
  const [search, setSearch] = useSearchParams();
  const query = toWarehouseQuery(search);
  const list = useWarehouseList(query);
  const canManage = useCan("MASTER_MANAGE");
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const [sortField, sortDir] = (query.sort?.[0] ?? "warehouseCode,asc").split(",");
  // 대상은 닫힌 뒤에도 남겨 둔다. 닫히는 동안 대화상자 내용이 비지 않게.
  const [target, setTarget] = useState<Warehouse>();
  const [action, setAction] = useState<Action>();
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>();

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: WarehouseSortField) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  function start(next: Action, warehouse?: Warehouse) {
    setTarget(warehouse);
    setAction(next);
    if (next !== "form") setConfirmAction(next);
  }

  return (
    <Box>
      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="창고 코드·이름"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 140 }}>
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
        <Button type="submit" variant="outlined">
          검색
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Can need="MASTER_MANAGE">
          <Button variant="contained" onClick={() => start("form")}>
            창고 추가
          </Button>
        </Can>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="창고 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "desc" ? "desc" : "asc"}
                      onClick={() => sortBy(col.sort!)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((warehouse) => (
              <TableRow key={warehouse.id} hover>
                <TableCell>{warehouse.warehouseCode}</TableCell>
                <TableCell>{warehouse.warehouseName}</TableCell>
                <TableCell>{warehouse.address ?? ""}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={warehouse.isActive ? "사용" : "사용 중지"}
                    color={warehouse.isActive ? "success" : "default"}
                  />
                </TableCell>
                <TableCell>{formatDateTime(warehouse.createdAt)}</TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                    <Button
                      size="small"
                      component={Link}
                      to={`${WAREHOUSES_PATH}?tab=location&warehouseId=${warehouse.id}`}
                      aria-label={`${warehouse.warehouseCode} 위치 보기`}
                    >
                      위치 보기
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          size="small"
                          aria-label={`${warehouse.warehouseCode} 고치기`}
                          onClick={() => start("form", warehouse)}
                        >
                          고치기
                        </Button>
                        <Button
                          size="small"
                          aria-label={`${warehouse.warehouseCode} ${warehouse.isActive ? "사용 중지" : "다시 사용"}`}
                          onClick={() => start("toggle", warehouse)}
                        >
                          {warehouse.isActive ? "사용 중지" : "다시 사용"}
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          aria-label={`${warehouse.warehouseCode} 삭제`}
                          onClick={() => start("delete", warehouse)}
                        >
                          삭제
                        </Button>
                      </>
                    )}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 창고가 없습니다.</TableCell>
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
