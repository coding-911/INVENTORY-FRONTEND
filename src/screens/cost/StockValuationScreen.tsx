import {
  Alert,
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TableCell,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { STOCK_HUB } from "../common/menu";
import { DEFAULT_PAGE_SIZE, clearedSearch, hasFilters, nextSearch } from "../common/lists";
import { FilterBar, ListTable } from "../common/ListTable";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { today } from "../common/work";
import { useCategories } from "../product/categories";
import { PRODUCTS_PATH } from "../product/products";
import { useWarehouseOptions } from "../warehouse/warehouses";
import { formatAmount } from "./prices";
import { toValuationQuery, useStockValuation } from "./valuation";

const COLUMNS = [
  { label: "Item Code" },
  { label: "제품명" },
  { label: "품목군" },
  { label: "수량", numeric: true },
  { label: "이동평균 단가", numeric: true },
  { label: "평가액", numeric: true },
  { label: "단가 모름", numeric: true },
];

/**
 * S-86 창고 재고 평가액 (COST_VIEW, 가이드 K3, 재고 원장 처리 규칙 14절). 자사 소유 재고(대여처·수리처 포함, 빌려 온
 * 재고 제외)를 제품별 이동평균 단가로 평가한다. 단가를 모르는 수량은 평가액에 넣지 않고 따로 센다. 창고를 고르면 그
 * 창고 수량만 회사 전체 평균으로 평가한다. 합계는 모든 페이지의 것이다.
 */
export function StockValuationScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toValuationQuery(search);
  // 날짜 칸에 직접 치면 max를 넘을 수 있다. 미래 기준일은 부르지 않고 칸에 알린다.
  const future = !!query.asOfDate && query.asOfDate > today();
  const valuation = useStockValuation(query, !future);
  const categories = useCategories();
  const warehouses = useWarehouseOptions();
  const [keyword, setKeyword] = useState(query.keyword ?? "");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  const data = future ? undefined : valuation.data;
  const items = data?.items ?? [];
  const unknown = data?.unknownQuantity ?? 0;
  return (
    <Box>
      <PageHeader title="재고 평가액" />
      <HubTabs hub={STOCK_HUB} />
      <FilterBar
        onSubmit={() => update({ keyword: keyword.trim() || undefined })}
        onClear={
          hasFilters(search)
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search));
              }
            : undefined
        }
      >
        <TextField
          label="기준일"
          type="date"
          value={query.asOfDate ?? today()}
          onChange={(e) =>
            update({
              asOfDate: e.target.value && e.target.value !== today() ? e.target.value : undefined,
            })
          }
          error={future}
          helperText={future ? "기준일은 오늘까지 고릅니다" : undefined}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }}
        />
        <TextField
          label="Item Code·제품명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="valuation-category">품목군</InputLabel>
          <Select
            labelId="valuation-category"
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
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="valuation-warehouse">창고</InputLabel>
          <Select
            labelId="valuation-warehouse"
            label="창고"
            value={query.warehouseId ?? ""}
            onChange={(e) => update({ warehouseId: e.target.value || undefined })}
          >
            <MenuItem value="">전체 (대여·수리 포함)</MenuItem>
            {warehouses.data?.map((w) => (
              <MenuItem key={w.id} value={w.id}>
                {w.warehouseName}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </FilterBar>

      {query.productId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => update({ productId: undefined })}>
              모든 제품 보기
            </Button>
          }
        >
          한 제품만 봅니다.
        </Alert>
      )}

      {data && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="h6" component="p">
            {data.asOfDate} 평가액 합계 {formatAmount(data.totalKrw)}원
          </Typography>
          <Typography variant="body2" color="text.secondary">
            자사 소유 재고 × 제품별 이동평균 단가. 빌려 온 재고는 넣지 않습니다.
          </Typography>
          {unknown > 0 && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              단가를 모르는 재고 {unknown}개는 평가액에 넣지 않았습니다. 발주 품목 단가·초기 재고
              단가를 넣으면 반영됩니다.
            </Alert>
          )}
        </Box>
      )}

      <ListTable
        label="재고 평가액"
        columns={COLUMNS}
        query={valuation}
        rowCount={items.length}
        empty="조건에 맞는 자사 재고가 없습니다."
        pagination={{
          count: data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {items.map((item) => (
          <TableRow key={item.product?.id} hover>
            <TableCell>
              <Link to={`${PRODUCTS_PATH}/${item.product?.id}`}>{item.product?.itemCode}</Link>
            </TableCell>
            <TableCell>{item.product?.productName}</TableCell>
            <TableCell>{item.product?.categoryName}</TableCell>
            <TableCell align="right">{item.quantity}</TableCell>
            <TableCell align="right">
              {item.movingAverageKrw ? formatAmount(item.movingAverageKrw) : "—"}
            </TableCell>
            {/* 단가를 아는 재고가 없으면 평가액도 없다(0원으로 보이지 않게). */}
            <TableCell align="right">
              {item.movingAverageKrw ? formatAmount(item.amountKrw) : "—"}
            </TableCell>
            <TableCell align="right">{item.unknownQuantity || ""}</TableCell>
          </TableRow>
        ))}
      </ListTable>
    </Box>
  );
}
