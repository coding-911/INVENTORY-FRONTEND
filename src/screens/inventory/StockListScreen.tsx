import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES } from "../common/lists";
import { useCategories } from "../product/categories";
import { PRODUCTS_PATH } from "../product/products";
import { useWarehouseOptions } from "../warehouse/warehouses";
import {
  conditionLabel,
  ownerLabel,
  STOCK_CONDITIONS,
  toStockQuery,
  TRANSACTIONS_PATH,
  TRANSFER_PATH,
  UNPLANNED_RECEIPT_PATH,
  INSPECTION_PATH,
  ISSUE_PATH,
  RECEIPT_PATH,
  useStockList,
  type StockBalance,
  type StockGrouping,
} from "./inventory";

interface Column {
  label: string;
  sort?: string;
  cell: (row: StockBalance) => React.ReactNode;
}

const productCell = (row: StockBalance) => (
  <Link to={`${PRODUCTS_PATH}/${row.product?.id}`}>{row.product?.itemCode}</Link>
);
const conditionCells: Column[] = STOCK_CONDITIONS.map((c) => ({
  label: c.label,
  cell: (row) => row.conditionQuantities?.[c.value] ?? 0,
}));

/** 묶는 방식마다 보이는 열과 정렬할 수 있는 항목 (API "재고 목록"). */
const COLUMNS: Record<StockGrouping, Column[]> = {
  NONE: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", cell: (r) => r.product?.productName },
    { label: "위치", sort: "locationCode", cell: (r) => r.location?.locationCode },
    { label: "위치 이름", cell: (r) => r.location?.locationName },
    { label: "창고", cell: (r) => r.warehouse?.warehouseName ?? "" },
    { label: "상태", sort: "stockCondition", cell: (r) => conditionLabel(r.stockCondition) },
    { label: "소유", cell: (r) => ownerLabel(r.ownerType, r.ownerPartner?.partnerName) },
    { label: "수량", sort: "quantity", cell: (r) => r.quantity },
  ],
  PRODUCT: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", cell: (r) => r.product?.productName },
    ...conditionCells,
    { label: "합계", sort: "quantity", cell: (r) => r.quantity },
    {
      label: "배정",
      cell: (r) =>
        r.allocatedQuantity ? (
          <Link to={`${ALLOCATIONS_PATH}?productId=${r.product?.id}`}>{r.allocatedQuantity}</Link>
        ) : (
          r.allocatedQuantity
        ),
    },
    { label: "배정 가능", cell: (r) => r.allocatableQuantity },
  ],
  LOCATION: [
    { label: "위치", sort: "locationCode", cell: (r) => r.location?.locationCode },
    { label: "위치 이름", sort: "locationName", cell: (r) => r.location?.locationName },
    { label: "창고", cell: (r) => r.warehouse?.warehouseName ?? "" },
    ...conditionCells,
    { label: "합계", sort: "quantity", cell: (r) => r.quantity },
  ],
};

/** 표 한 줄의 key. 묶지 않으면 재고 키 전체가 한 줄이다. */
function rowKey(row: StockBalance): string {
  return [
    row.product?.id,
    row.location?.id,
    row.stockCondition,
    row.ownerType,
    row.ownerPartner?.id,
  ].join("|");
}

/**
 * S-40 재고 목록. 재고 줄·제품별·위치별로 본다. 검색 조건·묶는 방식·페이지·정렬은 주소에 담는다.
 * 제품별의 배정 가능 = 정상 수량 − 배정 수량(배정 기능 전에는 배정 0).
 */
export function StockListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toStockQuery(search);
  const grouping: StockGrouping = query.groupBy ?? "NONE";
  const columns = COLUMNS[grouping];
  const list = useStockList(query);
  const categories = useCategories();
  const warehouses = useWarehouseOptions();
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const conditions = query.stockCondition ?? [];
  const defaultSort = grouping === "LOCATION" ? "locationCode" : "itemCode";
  const [sortField, sortDir] = (query.sort?.[0] ?? `${defaultSort},asc`).split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword(event: FormEvent) {
    event.preventDefault();
    update({ keyword: keyword.trim() || undefined });
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center", gap: 1 }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          재고
        </Typography>
        <Button component={Link} to={TRANSACTIONS_PATH}>
          처리 이력
        </Button>
        <Can need="STOCK_OPERATE">
          <Button variant="outlined" component={Link} to={INSPECTION_PATH}>
            검수 판정
          </Button>
          <Button variant="outlined" component={Link} to={TRANSFER_PATH}>
            위치 옮기기
          </Button>
          <Button variant="contained" component={Link} to={RECEIPT_PATH}>
            발주 입고
          </Button>
          <Button variant="outlined" component={Link} to={UNPLANNED_RECEIPT_PATH}>
            발주 없이 입고
          </Button>
          <Button variant="contained" component={Link} to={ISSUE_PATH}>
            창고 출고
          </Button>
        </Can>
      </Stack>

      <Tabs
        value={grouping}
        onChange={(_, value: StockGrouping) =>
          update({ groupBy: value === "NONE" ? undefined : value, sort: undefined })
        }
        sx={{ mb: 2 }}
      >
        <Tab value="NONE" label="재고 줄" />
        <Tab value="PRODUCT" label="제품별" />
        <Tab value="LOCATION" label="위치별" />
      </Tabs>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}
        component="form"
        role="search"
        onSubmit={submitKeyword}
      >
        <TextField
          label="Item Code·제품명"
          size="small"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="category-filter">품목군</InputLabel>
          <Select
            labelId="category-filter"
            label="품목군"
            value={query.categoryId ?? ""}
            onChange={(e) => update({ categoryId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {categories.data?.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="warehouse-filter">창고</InputLabel>
          <Select
            labelId="warehouse-filter"
            label="창고"
            value={query.warehouseId ?? ""}
            onChange={(e) => update({ warehouseId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {warehouses.data?.map((w) => (
              <MenuItem key={w.id} value={w.id}>
                {w.warehouseName}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="condition-filter">상태</InputLabel>
          <Select<string[]>
            multiple
            labelId="condition-filter"
            label="상태"
            value={conditions}
            onChange={(e) => {
              const value = e.target.value;
              update({ stockCondition: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(conditionLabel).join(", ")}
          >
            {STOCK_CONDITIONS.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                <Checkbox size="small" checked={conditions.includes(c.value)} />
                <ListItemText primary={c.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel
          control={
            <Checkbox
              checked={query.includeZero === true}
              onChange={(e) => update({ includeZero: e.target.checked ? "true" : undefined })}
            />
          }
          label="0개도 보기"
        />
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="재고 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {columns.map((col) => (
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
            {list.data?.items?.map((row) => (
              <TableRow key={rowKey(row)} hover>
                {columns.map((col) => (
                  <TableCell key={col.label}>{col.cell(row)}</TableCell>
                ))}
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length}>조건에 맞는 재고가 없습니다.</TableCell>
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
