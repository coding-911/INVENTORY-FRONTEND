import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  LinearProgress,
  ListItemText,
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
  Typography,
} from "@mui/material";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES } from "../common/lists";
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
  toStockCountQuery,
  useStockCountList,
} from "./stockCounts";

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
  function submit(event: FormEvent) {
    event.preventDefault();
    update({ countNo: countNo.trim() || undefined });
  }
  function sortBy(field: string) {
    const dir = sortField === field && sortDir === "desc" ? "asc" : "desc";
    update({ sort: `${field},${dir}` });
  }

  return (
    <Box>
      <Stack direction="row" sx={{ mb: 2, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          재고 실사
        </Typography>
        <Can need="STOCK_OPERATE">
          <Button
            variant="contained"
            onClick={() => setPrepare((p) => ({ open: true, key: p.key + 1 }))}
          >
            실사 준비
          </Button>
        </Can>
      </Stack>

      <Stack
        direction="row"
        spacing={2}
        sx={{ mb: 2, flexWrap: "wrap", alignItems: "center", rowGap: 1 }}
        component="form"
        role="search"
        onSubmit={submit}
      >
        <TextField
          label="실사 번호"
          size="small"
          value={countNo}
          onChange={(e) => setCountNo(e.target.value)}
        />
        <FormControl size="small" sx={{ minWidth: 150, maxWidth: 320 }}>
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
          size="small"
          value={query.baseDateFrom ?? ""}
          onChange={(e) => update({ baseDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          label="기준일까지"
          size="small"
          value={query.baseDateTo ?? ""}
          onChange={(e) => update({ baseDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <FormControl size="small" sx={{ minWidth: 150 }}>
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
        <FormControl size="small" sx={{ minWidth: 150 }}>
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
        <Button type="submit" variant="outlined">
          검색
        </Button>
      </Stack>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      <TableContainer>
        <Table size="small" aria-label="실사 목록" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((col) => (
                <TableCell key={col.label}>
                  {col.sort ? (
                    <TableSortLabel
                      active={sortField === col.sort}
                      direction={sortField === col.sort && sortDir === "asc" ? "asc" : "desc"}
                      onClick={() => sortBy(col.sort)}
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
            {list.data?.items?.map((c) => (
              <TableRow key={c.id} hover>
                <TableCell>
                  <Link to={`${STOCK_COUNTS_PATH}/${c.id}`}>{c.countNo}</Link>
                </TableCell>
                <TableCell>{c.baseDate}</TableCell>
                <TableCell sx={{ whiteSpace: "normal" }}>
                  {(c.scopes ?? []).map(scopeLabel).join(", ")}
                </TableCell>
                <TableCell>{c.assignee?.name}</TableCell>
                <TableCell>{stockCountStatusLabel(c.status)}</TableCell>
                <TableCell>{c.note ?? ""}</TableCell>
              </TableRow>
            ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>조건에 맞는 실사가 없습니다.</TableCell>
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
