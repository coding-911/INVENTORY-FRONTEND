import { STOCK_HUB } from "../common/menu";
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
  ToggleButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  ToggleButtonGroup,
  TextField,
} from "@mui/material";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage } from "../../api/errors";
import {
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  nextSearch,
  hasFilters,
  clearedSearch,
} from "../common/lists";
import { serialLabel } from "../equipment/equipment";
import {
  conditionLabel,
  signed,
  STOCK_PATH,
  toTransactionQuery,
  TRANSACTION_TYPES,
  TRANSACTIONS_PATH,
  transactionStatusLabel,
  transactionTypeLabel,
  useTransactionLines,
  useTransactionList,
} from "./inventory";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { FilterBar, ListPager, ListTotal } from "../common/ListTable";

type View = "transaction" | "line";

const TRANSACTION_COLUMNS = [
  { label: "처리 번호", sort: "transactionNo" },
  { label: "유형" },
  { label: "처리 날짜", sort: "businessDate" },
  { label: "상태" },
  { label: "메모" },
  { label: "처리한 사람" },
  { label: "처리한 때", sort: "createdAt" },
];
const LINE_COLUMNS = [
  { label: "처리 번호", sort: "transactionNo" },
  { label: "유형" },
  { label: "처리 날짜", sort: "businessDate" },
  { label: "Item Code", sort: "itemCode" },
  { label: "제품명" },
  { label: "위치" },
  { label: "상태" },
  { label: "수량" },
  { label: "시리얼" },
  { label: "취소" },
];

/** 주소에서 넘어온 제품·위치·장비 조건. 이름은 모르므로 "적용 중"으로만 보이고 지울 수 있다. */
const ID_FILTERS = [
  { key: "productId", label: "제품" },
  { key: "locationId", label: "위치" },
  { key: "equipmentId", label: "장비" },
  { key: "sourceId", label: "출처 문서" },
];

/**
 * S-48 처리 이력. 처리 묶음별(view 없음)과 품목별 줄(view=line)로 본다. 조건은 둘이 같고 주소에
 * 담는다. 기본 정렬은 처리 날짜 최신순. 장비 상세(S-46)에서 equipmentId, 대차 상세(S-72)에서 sourceId(출처 문서) 조건으로 들어온다.
 */
export function TransactionListScreen() {
  const [search, setSearch] = useSearchParams();
  const view: View = search.get("view") === "line" ? "line" : "transaction";
  const query = toTransactionQuery(search);
  const transactions = useTransactionList(query, view === "transaction");
  const lines = useTransactionLines(query, view === "line");
  const list = view === "line" ? lines : transactions;
  const columns = view === "line" ? LINE_COLUMNS : TRANSACTION_COLUMNS;
  const [transactionNo, setTransactionNo] = useState(query.transactionNo ?? "");
  const types = query.transactionType ?? [];
  const [sortField, sortDir] = (query.sort?.[0] ?? "businessDate,desc").split(",");

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  function submit() {
    update({ transactionNo: transactionNo.trim() || undefined });
  }

  function sortBy(field: string) {
    const dir = sortField === field && sortDir !== "desc" ? "desc" : "asc";
    update({ sort: `${field},${dir}` });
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
      <HubTabs hub={STOCK_HUB} />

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
        onSubmit={submit}
        onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
      >
        <TextField
          label="처리 번호"
          value={transactionNo}
          onChange={(e) => setTransactionNo(e.target.value)}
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
        <TextField
          type="date"
          label="처리 날짜부터"
          value={query.businessDateFrom ?? ""}
          onChange={(e) => update({ businessDateFrom: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          label="처리 날짜까지"
          value={query.businessDateTo ?? ""}
          onChange={(e) => update({ businessDateTo: e.target.value || undefined })}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        {ID_FILTERS.filter((f) => search.get(f.key)).map((f) => (
          <Chip
            key={f.key}
            label={`${f.label} 조건 적용 중`}
            onDelete={() => update({ [f.key]: undefined })}
          />
        ))}
      </FilterBar>

      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}

      {list.data && <ListTotal count={list.data.totalCount ?? 0} />}
      <TableContainer>
        <Table
          aria-label={view === "line" ? "처리 줄 목록" : "처리 묶음 목록"}
          sx={{ whiteSpace: "nowrap" }}
        >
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
            {view === "transaction" &&
              transactions.data?.items?.map((t) => (
                <TableRow key={t.id} hover>
                  <TableCell>
                    <Link to={`${TRANSACTIONS_PATH}/${t.id}`}>{t.transactionNo}</Link>
                  </TableCell>
                  <TableCell>{transactionTypeLabel(t.transactionType)}</TableCell>
                  <TableCell>{t.businessDate}</TableCell>
                  <TableCell>{transactionStatusLabel(t.status)}</TableCell>
                  <TableCell>{t.note ?? ""}</TableCell>
                  <TableCell>{t.createdBy?.name}</TableCell>
                  <TableCell>{formatDateTime(t.createdAt)}</TableCell>
                </TableRow>
              ))}
            {view === "line" &&
              lines.data?.items?.map(({ transaction, line, reversedByTransactionId }) => (
                <TableRow key={line?.id} hover>
                  <TableCell>
                    <Link to={`${TRANSACTIONS_PATH}/${transaction?.id}`}>
                      {transaction?.transactionNo}
                    </Link>
                  </TableCell>
                  <TableCell>{transactionTypeLabel(transaction?.transactionType)}</TableCell>
                  <TableCell>{transaction?.businessDate}</TableCell>
                  <TableCell>{line?.itemCodeSnapshot}</TableCell>
                  <TableCell>{line?.productNameSnapshot}</TableCell>
                  <TableCell>{line?.location?.locationCode}</TableCell>
                  <TableCell>{conditionLabel(line?.stockCondition)}</TableCell>
                  <TableCell>{signed(line?.quantityDelta)}</TableCell>
                  <TableCell>
                    {line?.equipment ? serialLabel(line.equipment.serialNo) : ""}
                  </TableCell>
                  <TableCell>
                    {reversedByTransactionId && (
                      <Link to={`${TRANSACTIONS_PATH}/${reversedByTransactionId}`}>취소됨</Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length}>조건에 맞는 처리가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <ListPager
        count={list.data?.totalCount ?? 0}
        page={query.page ?? 1}
        size={query.size ?? DEFAULT_PAGE_SIZE}
        onChange={(changes) => update(changes, !!changes.page)}
      />
    </Box>
  );
}
