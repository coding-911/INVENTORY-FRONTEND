import { STOCK_HUB } from "../common/menu";
import { CUSTOMER_RETURN_PATH } from "../delivery/returns";
import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TableCell,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
} from "@mui/material";
import { useState } from "react";
import { Can } from "../../auth/can";
import { Link, useSearchParams } from "react-router";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  formatQuantity,
  useListSort,
} from "../common/lists";
import { CategoryPicker } from "../product/CategoryPicker";
import { PRODUCTS_PATH } from "../product/products";
import { WarehousePicker } from "../warehouse/WarehousePicker";
import {
  conditionLabel,
  DISPOSAL_PATH,
  INSPECTION_PATH,
  ISSUE_PATH,
  ownerLabel,
  RECEIPT_PATH,
  STOCK_CONDITIONS,
  toStockQuery,
  REPAIR_OUT_PATH,
  TRANSFER_PATH,
  useStockList,
  type StockBalance,
  type StockGrouping,
} from "./inventory";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { HubTabs, PageHeader } from "../common/PageHeader";

type Column = {
  label: string;
  /** 머리에 마우스를 올리거나 초점을 두면 보이는 뜻. */
  hint?: string;
  sort?: string;
  numeric?: boolean;
} & (
  | { long?: undefined; cell: (row: StockBalance) => React.ReactNode }
  /** 길어질 수 있는 이름. 이 폭(px)까지 보이고 줄인다. 노트북 폭에서도 수량이 보이게 정한다. */
  | { long: number; cell: (row: StockBalance) => string | undefined }
);

/** 뜻이 있는 열 머리. 열 이름은 그대로 두고(aria-describedby) 점선 밑줄로 뜻이 있음을 보인다. */
function HintLabel({ label, hint }: { label: string; hint: string }) {
  return (
    <Tooltip title={hint} describeChild>
      <Box
        component="span"
        tabIndex={0}
        sx={{ textDecoration: "underline dotted", textUnderlineOffset: 3, cursor: "help" }}
      >
        {label}
      </Box>
    </Tooltip>
  );
}

const productCell = (row: StockBalance) => (
  <Link to={`${PRODUCTS_PATH}/${row.product?.id}`}>{row.product?.itemCode}</Link>
);
const conditionCells: Column[] = STOCK_CONDITIONS.map((c) => ({
  label: c.label,
  numeric: true,
  cell: (row) => formatQuantity(row.conditionQuantities?.[c.value] ?? 0),
}));

/** 묶는 방식마다 보이는 열과 정렬할 수 있는 항목 (API "재고 목록"). */
const COLUMNS: Record<StockGrouping, Column[]> = {
  NONE: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", long: 220, cell: (r) => r.product?.productName },
    { label: "위치", sort: "locationCode", cell: (r) => r.location?.locationCode },
    { label: "위치 이름", long: 180, cell: (r) => r.location?.locationName },
    { label: "창고", long: 160, cell: (r) => r.warehouse?.warehouseName },
    { label: "상태", sort: "stockCondition", cell: (r) => conditionLabel(r.stockCondition) },
    { label: "소유", cell: (r) => ownerLabel(r.ownerType, r.ownerPartner?.partnerName) },
    { label: "수량", sort: "quantity", numeric: true, cell: (r) => formatQuantity(r.quantity) },
  ],
  PRODUCT: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", long: 320, cell: (r) => r.product?.productName },
    ...conditionCells,
    { label: "합계", sort: "quantity", numeric: true, cell: (r) => formatQuantity(r.quantity) },
    {
      label: "배정",
      hint: "아직 나가지 않은 보유 배정 수량입니다. 위치·상태 필터와 상관없이 제품 전체를 셉니다.",
      numeric: true,
      cell: (r) =>
        r.allocatedQuantity ? (
          <Link to={`${ALLOCATIONS_PATH}?productId=${r.product?.id}`}>
            {formatQuantity(r.allocatedQuantity)}
          </Link>
        ) : (
          formatQuantity(r.allocatedQuantity)
        ),
    },
    {
      label: "배정 가능",
      hint: "자사 창고의 정상 재고에서 보유 배정을 뺀 수량으로, 배정하기 화면과 같습니다. 위치·상태 필터와 상관없이 제품 전체를 셉니다.",
      numeric: true,
      cell: (r) => formatQuantity(r.allocatableQuantity),
    },
  ],
  LOCATION: [
    { label: "위치", sort: "locationCode", cell: (r) => r.location?.locationCode },
    {
      label: "위치 이름",
      sort: "locationName",
      long: 240,
      cell: (r) => r.location?.locationName,
    },
    { label: "창고", long: 160, cell: (r) => r.warehouse?.warehouseName },
    ...conditionCells,
    { label: "합계", sort: "quantity", numeric: true, cell: (r) => formatQuantity(r.quantity) },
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
 * 제품별의 배정·배정 가능은 필터와 상관없이 제품 전체 기준이고, 배정 가능은 배정하기(S-51)와 같은 값이다(API 명세서 StockBalance).
 */
export function StockListScreen() {
  const [search, setSearch] = useSearchParams();
  const query = toStockQuery(search);
  const grouping: StockGrouping = query.groupBy ?? "NONE";
  const columns = COLUMNS[grouping];
  const list = useStockList(query);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const conditions = query.stockCondition ?? [];
  const sort = useListSort(columns, grouping === "LOCATION" ? "locationCode,asc" : "itemCode,asc");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submitKeyword() {
    update({ keyword: keyword.trim() || undefined });
  }

  return (
    <Box>
      <PageHeader
        title="재고"
        actions={
          <Can need="STOCK_OPERATE">
            <StockActions />
          </Can>
        }
      />
      <HubTabs hub={STOCK_HUB} />

      {/* 위의 탭(재고 | 장비 …)과 헷갈리지 않게 보기 전환은 단추 묶음이다. */}
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="보기"
        value={grouping}
        onChange={(_, value: StockGrouping | null) =>
          value && update({ groupBy: value === "NONE" ? undefined : value, sort: undefined })
        }
        sx={{ mb: 2 }}
      >
        <ToggleButton value="NONE">재고 줄</ToggleButton>
        <ToggleButton value="PRODUCT">제품별</ToggleButton>
        <ToggleButton value="LOCATION">위치별</ToggleButton>
      </ToggleButtonGroup>

      <FilterBar
        onSubmit={submitKeyword}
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
          label="Item Code·제품명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <CategoryPicker
          value={query.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          sx={{ minWidth: 200 }}
        />
        <WarehousePicker
          value={query.warehouseId}
          onChange={(warehouseId) => update({ warehouseId })}
        />
        <FormControl sx={{ minWidth: 160 }}>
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
        {/* 창고 재고(자사 창고 위치만). 홈 품목군 카드가 이 조건으로 연다. */}
        <FormControlLabel
          control={
            <Checkbox
              checked={query.internalOnly === true}
              onChange={(e) => update({ internalOnly: e.target.checked ? "true" : undefined })}
            />
          }
          label="자사 창고만"
        />
      </FilterBar>

      <ListTable
        label="재고 목록"
        columns={columns.map((c) => ({
          ...c,
          key: c.label,
          label: c.hint ? <HintLabel label={c.label} hint={c.hint} /> : c.label,
        }))}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 재고가 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((row) => (
          <ListRow
            key={rowKey(row)}
            to={row.product?.id ? `${PRODUCTS_PATH}/${row.product.id}` : undefined}
          >
            {columns.map((col) =>
              col.long ? (
                <LongCell key={col.label} text={col.cell(row)} maxWidth={col.long} />
              ) : (
                <TableCell key={col.label}>{col.cell(row)}</TableCell>
              ),
            )}
          </ListRow>
        ))}
      </ListTable>
    </Box>
  );
}

/** 재고 머리의 처리 버튼 (STOCK_OPERATE). 처리 화면은 메뉴에 두지 않고 여기·바로가기·문서 상세에서 연다. */
function StockActions() {
  return (
    <>
      <Button variant="outlined" component={Link} to={RECEIPT_PATH}>
        입고
      </Button>
      <Button variant="outlined" component={Link} to={ISSUE_PATH}>
        출고
      </Button>
      <Button variant="outlined" component={Link} to={TRANSFER_PATH}>
        위치 옮기기
      </Button>
      <Button variant="outlined" component={Link} to={INSPECTION_PATH}>
        검수
      </Button>
      <Button variant="outlined" component={Link} to={REPAIR_OUT_PATH}>
        수리
      </Button>
      <Button variant="outlined" component={Link} to={DISPOSAL_PATH}>
        폐기 요청
      </Button>
      <Button variant="outlined" component={Link} to={CUSTOMER_RETURN_PATH}>
        반품·교체
      </Button>
    </>
  );
}
