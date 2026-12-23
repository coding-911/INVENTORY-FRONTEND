import {
  Alert,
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
  Typography,
  type Theme,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { GLOSSARY } from "../common/glossary";
import {
  DEFAULT_PAGE_SIZE,
  nextSearch,
  hasFilters,
  clearedSearch,
  formatQuantity,
  useListSort,
  useSearchText,
} from "../common/lists";
import { CategoryPicker } from "../product/CategoryPicker";
import { productLabel } from "../product/ProductPicker";
import { PRODUCTS_PATH, useProduct } from "../product/products";
import { WarehousePicker } from "../warehouse/WarehousePicker";
import { useWarehouse, warehouseLabel } from "../warehouse/warehouses";
import { QueryNotice } from "../common/QueryState";
import { TOUCH_LINKS } from "../../theme";
import {
  conditionLabel,
  STOCK_CONDITIONS,
  toStockQuery,
  useStockList,
  type StockBalance,
  type StockGrouping,
  type StockQuery,
} from "./inventory";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";
import { ExportButton } from "../common/ExportButton";
import { PageHeader } from "../common/PageHeader";
import { StockProductRow } from "./StockExpandRows";
import { StockQuantity } from "./StockQuantity";
import { BY_WAREHOUSE, narrowsQuantities, STOCK_WAREHOUSES_PATH } from "./stockRows";
import { StockWarehouses } from "./StockWarehouses";

/**
 * 화면이 보이는 세 보기. 주소에 묶는 방식이 없거나 옛 "재고 줄"(NONE)이면 제품별이다. 창고별은 창고를 고르면 그 창고의 재고를
 * 제품별로 보인다.
 */
type View = Exclude<StockGrouping, "NONE"> | typeof BY_WAREHOUSE;

type Column = {
  label: string;
  /** 머리에 마우스를 올리거나 포커스를 두면 보이는 뜻(ListColumn.hint). */
  hint?: string;
  sort?: string;
  numeric?: boolean;
  minWidth?: number;
} & (
  | { long?: undefined; cell: (row: StockBalance) => React.ReactNode }
  /** 길어질 수 있는 이름. 이 폭(px)까지 보이고 줄인다. 노트북 폭에서도 수량이 보이게 정한다. */
  | { long: number; cell: (row: StockBalance) => string | undefined }
);

/** 상태 열의 뜻. 검수 대기만 뜻이 필요하다. */
const CONDITION_HINTS: Partial<Record<string, string>> = { INSPECTION: GLOSSARY.received };

const productCell = (row: StockBalance) => (
  <Link to={`${PRODUCTS_PATH}/${row.product?.id}`}>{row.product?.itemCode}</Link>
);
const conditionCells: Column[] = STOCK_CONDITIONS.map((c) => ({
  label: c.label,
  hint: CONDITION_HINTS[c.value],
  numeric: true,
  cell: (row) => (
    <StockQuantity value={row.conditionQuantities?.[c.value] ?? 0} condition={c.value} />
  ),
}));

const TOTAL_COLUMN: Column = {
  label: "합계",
  sort: "quantity",
  numeric: true,
  // 펼친 줄의 "장비 보기"가 이 열에 들어간다.
  minWidth: 88,
  cell: (r) => <StockQuantity value={r.quantity} strong />,
};

/**
 * 보기마다 보이는 열과 정렬할 수 있는 항목 (API "재고 목록"). 제품별은 결론인 배정·배정 가능을 제품 바로 뒤에 두고 제품명을
 * 200px로 줄여, 왼쪽 메뉴가 있는 1280 폭에서 모든 열이, 1024 폭에서도 배정 가능까지 가로 스크롤 없이 보이게 한다.
 */
const COLUMNS: Record<View, Column[]> = {
  PRODUCT: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", long: 200, cell: (r) => r.product?.productName },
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
          <StockQuantity value={r.allocatedQuantity} />
        ),
    },
    {
      label: "배정 가능",
      hint: "자사 창고의 정상 재고에서 보유 배정을 뺀 수량으로, 배정하기 화면과 같습니다. 위치·상태 필터와 상관없이 제품 전체를 셉니다.",
      numeric: true,
      cell: (r) => <StockQuantity value={r.allocatableQuantity} strong />,
    },
    ...conditionCells,
    TOTAL_COLUMN,
  ],
  // 배정·배정 가능은 창고와 상관없는 제품 전체 값이라 두지 않는다.
  WAREHOUSE: [
    { label: "Item Code", sort: "itemCode", cell: productCell },
    { label: "제품명", sort: "productName", long: 320, cell: (r) => r.product?.productName },
    ...conditionCells,
    TOTAL_COLUMN,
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
    TOTAL_COLUMN,
  ],
};

/**
 * 검색 조건 칸의 폭. PC에서는 1280 폭에서 조건이 모두 한 줄에 들도록 좁아지고 max까지만 넓어진다. 태블릿에서는 네 칸이 한 줄을
 * 나눠 채운다.
 */
const filterWidth = (max: number) => ({
  minWidth: 0,
  flex: { xs: "1 1 130px", sm: "1 1 22%", md: "1 1 108px" },
  maxWidth: { md: max },
});

/** 표 한 줄의 key. 제품별은 제품, 위치별은 위치가 한 줄이다. */
function rowKey(row: StockBalance): string {
  return [row.product?.id, row.location?.id].join("|");
}

/** 태블릿 폭에서는 이름이 남는 자리만 쓰고 줄어, 수량 열이 모두 보이게 한다. */
const shrinkOnTablet = (columns: Column[]) => (theme: Theme) => ({
  [theme.breakpoints.down("md")]: {
    width: `${100 / columns.filter((c) => c.long).length}%`,
    minWidth: 80,
    maxWidth: 80,
  },
});

function cellsOf(columns: Column[], row: StockBalance) {
  return columns.map((col) =>
    col.long ? (
      <LongCell
        key={col.label}
        text={col.cell(row)}
        maxWidth={col.long}
        sx={shrinkOnTablet(columns)}
      />
    ) : (
      <TableCell key={col.label} sx={{ minWidth: col.minWidth }}>
        {col.cell(row)}
      </TableCell>
    ),
  );
}

function viewOf(search: URLSearchParams): View {
  const groupBy = search.get("groupBy");
  return groupBy === "LOCATION" || groupBy === BY_WAREHOUSE ? groupBy : "PRODUCT";
}

/** 제목과 보기 전환. onChange의 값이 없으면 지금 보기를 다시 누른 것이다. */
function StockHeader({
  view,
  onChange,
}: {
  view: View;
  onChange: (next: View | undefined) => void;
}) {
  return (
    <PageHeader
      title="재고"
      views={
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="보기"
          value={view}
          onChange={(_, next: View | null) => onChange(next ?? undefined)}
        >
          <ToggleButton value="PRODUCT">제품별</ToggleButton>
          <ToggleButton value={BY_WAREHOUSE}>창고별</ToggleButton>
          <ToggleButton value="LOCATION">위치별</ToggleButton>
        </ToggleButtonGroup>
      }
    />
  );
}

/**
 * S-40 재고 목록. 제품별(기본)과 창고별, 위치별로 본다. 창고별은 창고 목록에서 하나를 고르면 그 창고의 재고를 보인다. 검색
 * 조건·보기·고른 창고·페이지·정렬은 주소에 담는다.
 */
export function StockListScreen() {
  const [search, setSearch] = useSearchParams();
  if (viewOf(search) !== BY_WAREHOUSE || search.get("warehouseId")) return <StockList />;
  return (
    <Box>
      {/* 창고를 찾던 검색어와 정렬은 재고의 것이 아니라 두고 간다. */}
      <StockHeader
        view={BY_WAREHOUSE}
        onChange={(next) => next && setSearch(next === "PRODUCT" ? {} : { groupBy: next })}
      />
      <StockWarehouses />
    </Box>
  );
}

/**
 * 재고 표. 제품 행을 펼치면 같은 필터의 그 제품 재고를 위치별로 보인다(U5-9). 제품별의 배정·배정 가능은 필터와 상관없이 제품
 * 전체 기준이고, 배정 가능은 배정하기(S-51)와 같은 값이다(API 명세서 StockBalance).
 */
function StockList() {
  const [search, setSearch] = useSearchParams();
  const query = toStockQuery(search);
  const view = viewOf(search);
  const inWarehouse = view === BY_WAREHOUSE;
  const warehouse = useWarehouse(inWarehouse ? query.warehouseId : undefined);
  const columns = COLUMNS[view];
  const listColumns = [
    // 제품이 한 줄이면 맨 앞에 펼침 단추 열을 둔다(ExpandableRow).
    ...(view !== "LOCATION" ? [{ label: "", key: "expand" }] : []),
    ...columns.map(({ label, hint, sort, numeric }) => ({ label, hint, sort, numeric })),
  ];
  const stockQuery: StockQuery = { ...query, groupBy: inWarehouse ? "PRODUCT" : view };
  const list = useStockList(stockQuery);
  const keyword = useSearchText("keyword");
  // 제품 상세의 사용 현황·펼친 행의 "위치별 보기에서 모두 보기"가 거는 제품 조건. 필터 칸이 없어 표 위에 알린다.
  const product = useProduct(query.productId ?? "", !!query.productId);
  const conditions = query.stockCondition ?? [];
  // 칸의 글자를 주소에 거는 변경. 검색어를 바꿔 찾으면(검색·필터·정렬 머리 모두) 다른 제품을 찾는 것이라 보이지 않는
  // 제품 조건을 뺀다. 두면 있는 재고를 없다고 보인다.
  const searchesAnother = keyword.changes.keyword !== (query.keyword || undefined);
  const keywordChanges = searchesAnother
    ? { ...keyword.changes, productId: undefined }
    : keyword.changes;
  const sort = useListSort(
    columns,
    view === "LOCATION" ? "locationCode,asc" : "itemCode,asc",
    keywordChanges,
  );

  // 창고별에서 고른 창고는 조건이 아니라 보는 곳이다. 조건을 지워도 남는다.
  const chosenWarehouse = { warehouseId: inWarehouse ? query.warehouseId : undefined };
  const filters = inWarehouse ? nextSearch(search, { warehouseId: undefined }) : search;

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    // 쪽을 넘길 때는 치던 글자를 걸지 않으므로 제품 조건도 그대로 둔다.
    setSearch(nextSearch(search, keepPage ? changes : { ...keywordChanges, ...changes }, keepPage));
  }

  return (
    <Box>
      <StockHeader
        view={view}
        onChange={(next) => {
          // 창고별은 늘 창고 목록에서 시작한다. 창고 안에서 다시 눌러도 목록으로 돌아간다.
          if (next === BY_WAREHOUSE || (!next && inWarehouse)) setSearch({ groupBy: BY_WAREHOUSE });
          else if (next)
            update({ groupBy: next === "PRODUCT" ? undefined : next, sort: undefined });
        }}
      />

      {inWarehouse && (
        <Box sx={{ mb: 2, ...TOUCH_LINKS }}>
          <Link to={STOCK_WAREHOUSES_PATH}>← 창고 목록</Link>
          <Typography variant="h6" component="h2" sx={{ mt: 0.5 }}>
            {warehouseLabel(warehouse.data ?? null) || "창고"}
          </Typography>
          <QueryNotice query={warehouse} />
        </Box>
      )}

      {query.productId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => update({ productId: undefined })}>
              조건 빼기
            </Button>
          }
        >
          {product.data ? `한 제품(${productLabel(product.data)})만` : "한 제품만"} 보고 있습니다.
        </Alert>
      )}

      <FilterBar
        onSubmit={() => update({})}
        onClear={
          hasFilters(filters)
            ? () => setSearch(nextSearch(clearedSearch(search), chosenWarehouse))
            : undefined
        }
      >
        <TextField
          label="Item Code·제품명"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
          sx={filterWidth(168)}
        />
        <CategoryPicker
          value={query.categoryId}
          onChange={(categoryId) => update({ categoryId })}
          sx={filterWidth(148)}
        />
        {!inWarehouse && (
          <WarehousePicker
            value={query.warehouseId}
            onChange={(warehouseId) => update({ warehouseId })}
            sx={filterWidth(160)}
          />
        )}
        <FormControl sx={filterWidth(140)}>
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
        {!inWarehouse && (
          <FormControlLabel
            control={
              <Checkbox
                checked={query.internalOnly === true}
                onChange={(e) => update({ internalOnly: e.target.checked ? "true" : undefined })}
              />
            }
            label="자사 창고만"
          />
        )}
      </FilterBar>

      {/* 필터로 상태별 수량은 줄었는데 배정·배정 가능은 그대로라 서로 맞지 않아 보인다(N0-3). */}
      {view === "PRODUCT" && narrowsQuantities(query) && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          배정·배정 가능은 필터와 상관없이 제품 전체 값입니다.
        </Typography>
      )}

      <ListTable
        label="재고 목록"
        columns={listColumns}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty={
          inWarehouse && !hasFilters(filters)
            ? "이 창고에 재고가 없습니다."
            : "조건에 맞는 재고가 없습니다."
        }
        actions={
          <ExportButton
            path="/api/v1/inventory/stock/export"
            query={stockQuery}
            fileName="재고.csv"
            disabled={list.isPending}
          />
        }
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {list.data?.items?.map((row) =>
          view !== "LOCATION" ? (
            <StockProductRow
              key={rowKey(row)}
              row={row}
              query={query}
              cells={cellsOf(columns, row)}
              colSpan={listColumns.length}
              leadColumns={listColumns.length - STOCK_CONDITIONS.length - 1}
            />
          ) : (
            <ListRow key={rowKey(row)}>{cellsOf(columns, row)}</ListRow>
          ),
        )}
      </ListTable>
    </Box>
  );
}
