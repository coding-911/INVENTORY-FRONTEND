import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Menu,
  MenuItem,
  Stack,
  TableCell,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  DEFAULT_PAGE_SIZE,
  clearedSearch,
  formatQuantity,
  hasFilters,
  nextSearch,
  useListSort,
  useSearchText,
} from "../common/lists";
import { DateFilter } from "../common/DateFilter";
import { FilterBar, ListRow, ListTable, type ListColumn } from "../common/ListTable";
import { ExportButton } from "../common/ExportButton";
import { PageHeader } from "../common/PageHeader";
import { daysBefore, today } from "../common/work";
import { periodStatusLabel, usePeriodClosing } from "../inventory/closing";
import { CategoryPicker } from "../product/CategoryPicker";
import { PRODUCTS_PATH } from "../product/products";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import { WarehousePicker } from "../warehouse/WarehousePicker";
import { formatAmount, OPENING_COSTS_PATH, UNPLANNED_COSTS_PATH } from "./prices";
import { toValuationQuery, useStockValuation, type ValuationItem } from "./valuation";

const COLUMNS: ListColumn[] = [
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명", sort: "productName" },
  { label: "품목군" },
  { label: "수량", numeric: true, sort: "quantity" },
  { label: "이동평균 단가", numeric: true, sort: "movingAverageKrw" },
  { label: "평가액", numeric: true, sort: "amountKrw" },
  { label: "단가 모름", numeric: true, sort: "unknownQuantity" },
];

/**
 * S-86 창고 재고 평가액 (COST_VIEW, 가이드 K3, 재고 원장 처리 규칙 14절). 자사 소유 재고(대여처·수리처 포함, 빌려 온
 * 재고 제외)를 제품별 이동평균 단가로 평가한다. 단가를 모르는 수량은 평가액에 넣지 않고 따로 센다. 창고를 고르면 그
 * 창고 수량만 회사 전체 평균으로 평가한다. 합계는 모든 페이지의 것이다.
 *
 * 기준일 옆에 그 달이 마감됐는지와 "오늘·지난달 말" 빠른 버튼을 둔다. 기준일이 마감된 달의 말일이면 마감 때 저장한 값을
 * 보인다(뒤에 단가를 넣어도 마감한 숫자는 그대로다, CO7). 단가 모름 수량을 누르면 단가를 넣을 곳(초기 단가, 발주 없이 입고
 * 단가, 이 제품의 발주 문서)으로 간다. "단가 모름만"으로 단가를 넣어야 할 제품만 본다(CO3).
 */
export function StockValuationScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toValuationQuery(search);
  // 날짜 칸에 직접 치면 max를 넘을 수 있다. 미래 기준일은 부르지 않고 칸에 알린다.
  const future = !!query.asOfDate && query.asOfDate > today();
  const valuation = useStockValuation(query, !future);
  const keyword = useSearchText("keyword");
  const sort = useListSort(COLUMNS, "itemCode,asc", keyword.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
      { flushSync: true },
    );
  }

  const asOfDate = query.asOfDate ?? today();
  // 지난달 말: 이번 달 1일의 하루 전.
  const lastMonthEnd = daysBefore(`${today().slice(0, 8)}01`, 1);
  const data = future ? undefined : valuation.data;
  const items = data?.items ?? [];
  const unknown = data?.unknownQuantity ?? 0;
  return (
    <Box>
      <PageHeader title="재고 평가액" />
      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <DateFilter
          label="기준일"
          value={query.asOfDate ?? today()}
          onChange={(date) => update({ asOfDate: date === today() ? undefined : date })}
          whenEmpty={today()}
          max={today()}
          error={future}
          helperText={future ? "기준일은 오늘까지 고릅니다" : undefined}
        />
        <Stack direction="row" sx={{ alignItems: "center", gap: 1 }}>
          {!future && <MonthChip date={asOfDate} />}
          <Button
            size="small"
            onClick={() => update({ asOfDate: undefined })}
            aria-label="기준일 오늘"
          >
            오늘
          </Button>
          <Button
            size="small"
            onClick={() => update({ asOfDate: lastMonthEnd })}
            aria-label="기준일 지난달 말"
          >
            지난달 말
          </Button>
        </Stack>
        <TextField
          label="Item Code·제품명"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
        <CategoryPicker
          value={query.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          sx={{ minWidth: 200 }}
        />
        <WarehousePicker
          value={query.warehouseId}
          onChange={(warehouseId) => update({ warehouseId })}
          placeholder="전체 (대여·수리 포함)"
        />
        <FormControlLabel
          label="단가 모름만"
          control={
            <Checkbox
              checked={!!query.unknownOnly}
              onChange={(e) => update({ unknownOnly: e.target.checked ? "true" : undefined })}
            />
          }
        />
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
          {data.closedPeriod && (
            <Alert severity="info" sx={{ mt: 1 }}>
              {data.closedPeriod} 마감 때 저장한 값입니다. 마감 뒤에 넣은 단가는 들어가지 않습니다.
            </Alert>
          )}
          {unknown > 0 && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              단가를 모르는 재고 {formatQuantity(unknown)}개는 평가액에 넣지 않았습니다. 발주 품목
              단가·초기 단가·발주 없이 입고 단가를 넣으면 반영됩니다.
            </Alert>
          )}
        </Box>
      )}

      <ListTable
        label="재고 평가액"
        columns={COLUMNS}
        actions={
          <ExportButton
            path="/api/v1/cost/stock-valuation/export"
            query={query}
            fileName="재고 평가액.csv"
            disabled={future || valuation.isPending}
          />
        }
        sort={sort}
        // 미래 기준일은 부르지 않는다. 앞 조건의 조회 상태로 "총 0건"이라 하지 않게 한다.
        query={future ? undefined : valuation}
        rowCount={items.length}
        empty={
          future ? "기준일을 오늘까지로 고르면 보입니다." : "조건에 맞는 자사 재고가 없습니다."
        }
        pagination={
          future
            ? undefined
            : {
                count: data?.totalCount ?? 0,
                page: query.page ?? 1,
                size: query.size ?? DEFAULT_PAGE_SIZE,
                onChange: (changes) => update(changes, !!changes.page),
              }
        }
      >
        {items.map((item) => (
          <ListRow key={item.product?.id} to={`${PRODUCTS_PATH}/${item.product?.id}`}>
            <TableCell>
              <Link to={`${PRODUCTS_PATH}/${item.product?.id}`}>{item.product?.itemCode}</Link>
            </TableCell>
            <TableCell>{item.product?.productName}</TableCell>
            <TableCell>{item.product?.categoryName}</TableCell>
            <TableCell align="right">{formatQuantity(item.quantity)}</TableCell>
            <TableCell align="right">
              {item.movingAverageKrw ? formatAmount(item.movingAverageKrw) : "—"}
            </TableCell>
            {/* 단가를 아는 재고가 없으면 평가액도 없다(0원으로 보이지 않게). */}
            <TableCell align="right">
              {item.movingAverageKrw ? formatAmount(item.amountKrw) : "—"}
            </TableCell>
            <TableCell align="right">
              {item.unknownQuantity ? <UnknownMenu item={item} /> : ""}
            </TableCell>
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}

/** 기준일이 든 달이 마감됐는지("2026-11 마감"/"2026-11 열림"). 범위 밖 달(기준일 전)이거나 못 읽으면 보이지 않는다. */
function MonthChip({ date }: { date: string }) {
  const period = date.slice(0, 7);
  const closing = usePeriodClosing(period);
  if (!closing.data) return null;
  const closed = closing.data.status === "CLOSED";
  return (
    <Chip
      size="small"
      color={closed ? "default" : "info"}
      variant="outlined"
      label={`${period} ${periodStatusLabel(closing.data.status)}`}
      aria-label={`기준일의 달 ${period} ${closed ? "마감됨" : "열림"}`}
    />
  );
}

/**
 * 단가 모름 수량. 누르면 단가를 넣을 곳을 고른다: 초기 단가·발주 없이 입고 단가(그 제품의 단가 없는 줄), 이 제품의 발주
 * 문서(품목 단가).
 */
function UnknownMenu({ item }: { item: ValuationItem }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const product = item.product;
  const openings = new URLSearchParams({ keyword: product?.itemCode ?? "", missing: "true" });
  const documents = new URLSearchParams({ tradeType: "PURCHASE", productId: product?.id ?? "" });
  return (
    <>
      <Button
        size="small"
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={anchor ? "true" : undefined}
        aria-label={`${product?.itemCode ?? ""} 단가 모름 ${formatQuantity(item.unknownQuantity)}개 단가 넣을 곳`}
      >
        {formatQuantity(item.unknownQuantity)}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem component={Link} to={`${OPENING_COSTS_PATH}?${openings}`}>
          초기 단가
        </MenuItem>
        <MenuItem component={Link} to={`${UNPLANNED_COSTS_PATH}?${openings}`}>
          발주 없이 입고 단가
        </MenuItem>
        <MenuItem component={Link} to={`${TRADE_DOCUMENTS_PATH}?${documents}`}>
          이 제품의 발주 문서
        </MenuItem>
      </Menu>
    </>
  );
}
