import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  ToggleButton,
  TableCell,
  ToggleButtonGroup,
  TextField,
} from "@mui/material";
import { Link, useSearchParams } from "react-router";
import { StatusChip } from "../common/DetailList";
import { DateFilter } from "../common/DateFilter";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
  useListSort,
  type ListColumn,
  useSearchText,
} from "../common/lists";
import { MoreFilters } from "../common/MoreFilters";
import { serialLabel, useEquipment, useLocationOf } from "../equipment/equipment";
import { EquipmentSearchPicker } from "../equipment/EquipmentSearchPicker";
import { ProductPicker } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { LocationPicker } from "../warehouse/LocationPicker";
import {
  conditionLabel,
  CORRECTED_LABEL,
  correctedLinkLabel,
  signed,
  STOCK_PATH,
  toTransactionQuery,
  TRANSACTION_TYPES,
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionStatusTone,
  transactionTypeLabel,
  useTransaction,
  useTransactionLines,
  useTransactionList,
  type StockTransaction,
} from "./inventory";
import { ExportButton } from "../common/ExportButton";
import { PageHeader } from "../common/PageHeader";
import { sourcePath, sourceText, transactionQuantityText } from "./transactionSource";
import { FilterBar, ListRow, ListTable, LongCell } from "../common/ListTable";

type View = "transaction" | "line";

const TRANSACTION_COLUMNS: ListColumn[] = [
  { label: "처리 번호", sort: "transactionNo" },
  { label: "상태" },
  { label: "유형" },
  { label: "처리 날짜", sort: "businessDate" },
  { label: "출처" },
  { label: "수량", numeric: true },
  { label: "메모" },
  { label: "처리한 사람" },
  { label: "처리한 때", sort: "createdAt" },
];
const LINE_COLUMNS: ListColumn[] = [
  { label: "처리 번호", sort: "transactionNo" },
  { label: "유형" },
  { label: "처리 날짜", sort: "businessDate" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명" },
  { label: "위치" },
  { label: "상태" },
  { label: "수량", numeric: true },
  { label: "시리얼" },
  { label: "취소" },
];

/**
 * S-48 처리 이력. 처리 묶음별(view 없음)과 품목별 줄(view=line)로 본다. 조건은 둘이 같고 주소에
 * 담는다. 기본 정렬은 처리 날짜 최신순. 제품·위치·장비는 고르기 칸으로 걸고(위치·장비는 "조건 더 보기" 안), 장비 상세(S-46)에서
 * equipmentId, 대차 상세(S-72)에서 sourceId(출처 문서) 조건으로 들어온다. 출처는 종류가 여럿이라 고르기 칸 없이 그 번호를
 * 칩으로 보이고 지울 수 있다.
 */
export function TransactionListScreen() {
  const [search, setSearch] = useSearchParams();
  const view: View = search.get("view") === "line" ? "line" : "transaction";
  const query = toTransactionQuery(search);
  const transactions = useTransactionList(query, view === "transaction");
  const lines = useTransactionLines(query, view === "line");
  const list = view === "line" ? lines : transactions;
  const columns = view === "line" ? LINE_COLUMNS : TRANSACTION_COLUMNS;
  const transactionNo = useSearchText("transactionNo");
  // 주소의 id로 고르기 칸에 보일 이름을 가져온다.
  const product = useProduct(query.productId ?? "", !!query.productId);
  const location = useLocationOf(query.locationId);
  const equipment = useEquipment(query.equipmentId ?? "");
  // 시리얼을 모르는 장비("미확인")로 보이지 않게, 읽기 전과 못 읽었을 때를 따로 적는다.
  const chosenEquipment = query.equipmentId
    ? (equipment.data ?? {
        id: query.equipmentId,
        serialNo: equipment.isError ? "찾지 못한 장비" : "읽는 중",
      })
    : null;
  // 출처 번호는 그 출처의 처리 한 건에서 읽는다(품목별 줄에는 출처가 없고, 다른 조건 때문에 목록이 빌 수 있다).
  const sourced = useTransactionList({ sourceId: query.sourceId, size: 1 }, !!query.sourceId);
  const sourceName = sourceText(sourced.data?.items?.[0]?.source);
  const types = query.transactionType ?? [];
  const sort = useListSort(columns, "businessDate,desc", transactionNo.changes);

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(
      nextSearch(search, keepPage ? changes : { ...transactionNo.changes, ...changes }, keepPage),
      { flushSync: true },
    );
  }

  return (
    <Box>
      <PageHeader
        title="처리 이력"
        actions={
          <Button component={Link} to={STOCK_PATH}>
            재고
          </Button>
        }
      />

      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="보기"
        value={view}
        onChange={(_, next: View | null) => {
          if (next) update({ view: next === "line" ? "line" : undefined, sort: undefined });
        }}
        sx={{ mb: 2 }}
      >
        <ToggleButton value="transaction">처리 묶음</ToggleButton>
        <ToggleButton value="line">품목별</ToggleButton>
      </ToggleButtonGroup>

      <FilterBar
        onSubmit={() => update({})}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
        actions={
          view === "line" && (
            <ExportButton
              path="/api/v1/inventory/stock-transaction/line/export"
              query={query}
              fileName="처리 이력_품목별.csv"
              disabled={lines.isPending}
            />
          )
        }
      >
        <TextField
          label="처리 번호"
          value={transactionNo.text}
          onChange={(e) => transactionNo.setText(e.target.value)}
        />
        <FormControl sx={{ minWidth: 180, maxWidth: 360 }}>
          <InputLabel id="type-filter">유형</InputLabel>
          <Select<string[]>
            multiple
            labelId="type-filter"
            label="유형"
            value={types}
            onChange={(e) => {
              const value = e.target.value;
              update({ transactionType: typeof value === "string" ? value.split(",") : value });
            }}
            renderValue={(values) => values.map(transactionTypeLabel).join(", ")}
          >
            {TRANSACTION_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                <Checkbox size="small" checked={types.includes(t.value)} />
                <ListItemText primary={t.label} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <ProductPicker
          includeInactive
          value={query.productId ? (product.data ?? { id: query.productId }) : null}
          onChange={(p) => update({ productId: p?.id })}
        />
        <DateFilter
          label="처리 날짜부터"
          value={query.businessDateFrom}
          onChange={(date) => update({ businessDateFrom: date || undefined })}
        />
        <DateFilter
          label="처리 날짜까지"
          value={query.businessDateTo}
          onChange={(date) => update({ businessDateTo: date || undefined })}
        />
        {query.sourceId && (
          <Chip
            label={sourceName ? `출처: ${sourceName}` : "출처 문서 조건 적용 중"}
            onDelete={() => update({ sourceId: undefined })}
          />
        )}
        <MoreFilters count={[query.locationId, query.equipmentId].filter(Boolean).length}>
          <LocationPicker
            label="위치"
            value={query.locationId ? (location.data ?? { id: query.locationId }) : null}
            onChange={(l) => update({ locationId: l?.id })}
          />
          <EquipmentSearchPicker
            label="장비"
            query={{}}
            value={chosenEquipment}
            onChange={(e) => update({ equipmentId: e?.id })}
          />
        </MoreFilters>
      </FilterBar>

      <ListTable
        label={view === "line" ? "처리 줄 목록" : "처리 묶음 목록"}
        columns={columns}
        query={list}
        rowCount={list.data?.items?.length ?? 0}
        empty="조건에 맞는 처리가 없습니다."
        sort={sort}
        pagination={{
          count: list.data?.totalCount ?? 0,
          page: query.page ?? 1,
          size: query.size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {view === "transaction" &&
          transactions.data?.items?.map((t) => (
            <ListRow key={t.id} to={`${TRANSACTIONS_PATH}/${t.id}`}>
              <TableCell>
                <Link to={`${TRANSACTIONS_PATH}/${t.id}`}>{t.transactionNo}</Link>
              </TableCell>
              <TableCell>
                <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
                  <StatusChip
                    label={transactionStatusLabel(t.status)}
                    tone={transactionStatusTone(t.status)}
                  />
                  <ReversedMark transaction={t} />
                </Stack>
              </TableCell>
              <TableCell>{transactionTypeLabel(t.transactionType)}</TableCell>
              <TableCell>{t.businessDate}</TableCell>
              <TableCell>
                {sourcePath(t.source) ? (
                  <Link to={sourcePath(t.source)}>{sourceText(t.source)}</Link>
                ) : (
                  sourceText(t.source)
                )}
              </TableCell>
              <TableCell align="right">{transactionQuantityText(t.quantity)}</TableCell>
              <LongCell text={t.note} />
              <TableCell>{t.createdBy?.name}</TableCell>
              <TableCell>{formatDateTime(t.createdAt)}</TableCell>
            </ListRow>
          ))}
        {view === "line" &&
          lines.data?.items?.map(
            ({ transaction, line, reversedByTransactionId, correctedByTransactionId }) => (
              <ListRow key={line?.id} to={`${TRANSACTIONS_PATH}/${transaction?.id}`}>
                <TableCell>
                  <Link to={`${TRANSACTIONS_PATH}/${transaction?.id}`}>
                    {transaction?.transactionNo}
                  </Link>
                </TableCell>
                <TableCell>{transactionTypeLabel(transaction?.transactionType)}</TableCell>
                <TableCell>{transaction?.businessDate}</TableCell>
                <TableCell>{line?.itemCodeSnapshot}</TableCell>
                <LongCell text={line?.productNameSnapshot} maxWidth={200} />
                <TableCell>{line?.location?.locationCode}</TableCell>
                <TableCell>{conditionLabel(line?.stockCondition)}</TableCell>
                <TableCell>{signed(line?.quantityDelta)}</TableCell>
                <TableCell>{line?.equipment ? serialLabel(line.equipment.serialNo) : ""}</TableCell>
                <TableCell>
                  {/* 정정으로 취소된 줄은 취소한 처리가 아니라 정정한 처리로 간다. */}
                  {correctedByTransactionId ? (
                    <Link to={`${TRANSACTIONS_PATH}/${correctedByTransactionId}`}>
                      {CORRECTED_LABEL}
                    </Link>
                  ) : (
                    reversedByTransactionId && (
                      <Link to={`${TRANSACTIONS_PATH}/${reversedByTransactionId}`}>취소됨</Link>
                    )
                  )}
                </TableCell>
              </ListRow>
            ),
          )}
      </ListTable>
    </Box>
  );
}

/**
 * 묶음 보기의 취소 표시(U5-11). 줄 전부가 취소됐으면 "취소됨", 일부면 "일부 취소"이고 취소한 처리로 간다. 목록 응답에는
 * 줄이 없어, 취소가 있는 묶음만 처리 상세를 읽어 줄 수와 맞춘다(처리 상세 화면과 같은 캐시). 정정된 묶음은 "정정됨"이고
 * 정정한 처리로 간다(남은 줄이 모두 취소된 것이라 줄 수를 읽지 않는다).
 */
function ReversedMark({ transaction: t }: { transaction: StockTransaction }) {
  const reversed = t.reversedBy ?? [];
  const corrected = t.correctedBy;
  const detail = useTransaction(t.id ?? "", reversed.length > 0 && !corrected);
  if (corrected?.transactionId) {
    return (
      <>
        <StatusChip label={CORRECTED_LABEL} tone="neutral" />
        <Link
          to={`${TRANSACTIONS_PATH}/${corrected.transactionId}`}
          aria-label={correctedLinkLabel(corrected.transactionNo)}
        >
          {corrected.transactionNo ?? "정정한 처리"}
        </Link>
      </>
    );
  }
  if (reversed.length === 0) return null;
  const lines = detail.data?.lines;
  const all = lines && lines.every((l) => reversed.some((r) => r.lineNo === l.lineNo));
  const label = lines === undefined ? "취소 있음" : all ? "취소됨" : "일부 취소";
  const reversals = [...new Set(reversed.map((r) => r.transactionId))];
  return (
    <>
      <StatusChip label={label} tone={all ? "negative" : "warning"} />
      {reversals.map((id, i) => (
        <Link key={id} to={`${TRANSACTIONS_PATH}/${id}`}>
          {reversals.length > 1 ? `취소 처리 ${i + 1}` : "취소 처리"}
        </Link>
      ))}
    </>
  );
}
