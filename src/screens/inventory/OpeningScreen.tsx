import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { LineEntryTable, type EntryLine, type LineColumn } from "../common/LineEntryTable";
import { doneState } from "../common/NextSteps";
import { removeColumn, RemoveLineButton } from "../common/lineParts";
import { useClosedMonth } from "./closing";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import {
  afterCutoverChange,
  afterReversal,
  afterStockMove,
  inventoryKeys,
  loanKeys,
  productKeys,
} from "../../api/invalidation";
import { loanTitle, LOANS_PATH, movableQuantity, useLoan, type Loan } from "../loan/loans";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime, formatQuantity, formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  MIN_DATE,
  preventEnterSubmit,
  sentLineLabel,
  SubmitButton,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location, LocationType } from "../warehouse/warehouses";
import { CorrectionHeader, openingPrefill, useCorrectionReason } from "./correction";
import { ConfirmDialog } from "../common/ConfirmDialog";
import {
  conditionLabel,
  ownerLabel,
  STOCK_CONDITIONS,
  TRANSACTIONS_PATH,
  useCutover,
  type Cutover,
  type StockCondition,
  type StockTransaction,
  type StockTransactionLine,
  type TransactionQuery,
} from "./inventory";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryNotice, QueryState, useOpened } from "../common/QueryState";
import { START_TABS } from "../common/menu";
import { dialogClose } from "../common/dialog";

const lineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    location: z.custom<Location | null>(),
    stockCondition: z.enum(["AVAILABLE", "INSPECTION", "DEFECTIVE", "IN_REPAIR"]),
    quantity: z.string(),
    serials: z.string(),
    /** 대차에 연결해 넣을 때 고른 대차 품목. 제품은 그 품목의 제품이다. */
    loanLineId: z.string(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
    const problem = quantityProblem(line.quantity, { serial: line.product?.serialManaged });
    if (problem) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: problem });
      return;
    }
    if (line.product?.serialManaged) {
      const message = serialProblem(serialsOf(line.serials), Number(line.quantity));
      if (message) ctx.addIssue({ code: "custom", path: ["serials"], message });
    }
  });

const openingSchema = z.object({
  note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
  lines: z.array(lineSchema).min(1),
});
type OpeningForm = z.infer<typeof openingSchema>;
type LineForm = OpeningForm["lines"][number];

/** 같은 제품·위치·상태·소유로 이미 넣은 초기 재고(취소된 것 빼고). 또 넣으면 수량이 더해진다(서버는 막지 않는다). */
interface AlreadyOpened {
  quantity: number;
  transactionNos: string[];
}

interface Owner {
  ownerType: "OWN" | "THIRD_PARTY";
  ownerPartnerId?: string;
}

/** 그 조건의 처리 줄을 끝 쪽까지 모두 읽는다. 읽는 사이 쪽이 밀리지 않게 넣은 순서로 정렬한다. */
async function allLinesOf(query: TransactionQuery) {
  const items: StockTransactionLine[] = [];
  for (let page = 1; ; page++) {
    const data = unwrap(
      await api.GET("/api/v1/inventory/stock-transaction/line", {
        params: { query: { ...query, page, size: ALREADY_SIZE, sort: ["createdAt,ASC"] } },
      }),
    );
    const read = data.items ?? [];
    items.push(...read);
    if (read.length === 0 || items.length >= (data.totalCount ?? 0)) return items;
  }
}

/**
 * 넣을 줄마다 같은 제품·위치로 이미 넣은 초기 재고를 찾는다. 줄마다 그 제품·위치의 초기 재고 줄을 모두 읽어
 * 상태·소유·취소는 화면에서 필터한다. 이전 결과를 잠깐 보여 주지 않게 keepPreviousData를 쓰지 않는다.
 * 못 읽으면 그 줄을 failed로 알리고(넣기는 막지 않는다) retry로 다시 읽는다.
 */
function useAlreadyOpened(
  lines: readonly Pick<LineForm, "product" | "location" | "stockCondition">[],
  owner: Owner,
  enabled: boolean,
) {
  const results = useQueries({
    queries: lines.map((line) => {
      const query: TransactionQuery = {
        transactionType: ["OPENING"],
        productId: line.product?.id,
        locationId: line.location?.id,
      };
      return {
        queryKey: inventoryKeys.transactionLines(query),
        queryFn: () => allLinesOf(query),
        enabled: enabled && !!line.product && !!line.location,
        // 못 읽으면 바로 알리고 "다시 확인"으로 다시 읽는다.
        retry: false,
      };
    }),
  });
  // 꺼 두어도(정정) 같은 열쇠로 읽어 둔 결과·오류가 남아 있어 enabled일 때만 쓴다.
  const already = lines.map((line, i): AlreadyOpened | undefined => {
    const items = results[i]?.data;
    if (!enabled || !items || !line.product || !line.location) return undefined;
    const same = items.filter(
      ({ line: l, reversedByTransactionId }) =>
        l &&
        !reversedByTransactionId &&
        l.stockCondition === line.stockCondition &&
        (l.ownerType ?? "OWN") === owner.ownerType &&
        l.ownerPartner?.id === owner.ownerPartnerId,
    );
    if (same.length === 0) return undefined;
    return {
      quantity: same.reduce((n, { line: l }) => n + (l?.quantityDelta ?? 0), 0),
      transactionNos: [...new Set(same.map(({ transaction }) => transaction?.transactionNo ?? ""))],
    };
  });
  const checking = results.some((r) => r.isFetching);
  // 다시 읽는 중인 줄은 "확인하는 중"으로 보인다.
  const failed = results.map((r) => enabled && r.isError && !r.isFetching);
  const retry = () => {
    for (const r of results) if (r.isError) void r.refetch();
  };
  return { already, checking, failed, retry };
}

/**
 * 이번에 넣는 줄마다 제품·위치·상태가 같은 다른 줄의 번호. 한 줄을 두 번 친 것일 수 있어 알리기만 한다. 대차에
 * 연결하면 품목이 다른 줄은 제품·위치가 같아도 따로 넣는 것이 맞아 보지 않는다.
 */
function sameLinesOf(
  lines: readonly Pick<LineForm, "product" | "location" | "stockCondition" | "loanLineId">[],
): number[][] {
  const keys = lines.map(
    (l) =>
      l.product &&
      l.location &&
      [l.product.id, l.location.id, l.stockCondition, l.loanLineId].join("|"),
  );
  return keys.map((key, i) =>
    key ? keys.flatMap((other, j) => (j !== i && other === key ? [j + 1] : [])) : [],
  );
}

const ALREADY_SIZE = 200;
/** 최근 목록처럼 넣은 순서의 반대로 연다. 초기 재고는 처리 날짜가 모두 기준일이라 처리 번호로 정렬한다. */
const ALL_OPENINGS = `${TRANSACTIONS_PATH}?view=line&transactionType=OPENING&sort=transactionNo,desc`;

/** 최근 목록에 보일 묶은 줄 수. 방금 넣은 것을 확인하는 자리라 짧게 두고, 표 안에서 따로 스크롤하지 않는다. */
const RECENT_GROUPS = 5;
/**
 * 원장 줄은 장비마다 한 줄이라(시리얼 제품 205대면 205줄) 묶은 줄 5개를 채울 만큼 읽는다. 한 번에 목록 최대 크기(200줄)씩
 * 읽고, 보통은 첫 쪽에서 찬다. 장비를 아주 많이 넣은 처리 때문에 끝없이 읽지 않게 5쪽(1,000줄)까지만 읽고, 그 처리의
 * 다 읽지 못한 묶음은 "이상"으로 보인다.
 */
const RECENT_PAGE_SIZE = 200;
const RECENT_PAGES = 5;

/** 처리 × 제품 × 위치 × 상태 × 소유로 묶은 초기 재고 한 줄. */
interface OpeningGroup {
  key: string;
  transaction: StockTransactionLine["transaction"];
  line: NonNullable<StockTransactionLine["line"]>;
  quantity: number;
  serial: boolean;
  /** 묶은 원장 줄 수와 그중 취소된 것. */
  lines: number;
  reversed: number;
  /** 이 처리의 원장 줄을 끝까지 읽지 못했다(수량이 더 있을 수 있다). */
  partial: boolean;
}

/** 읽은 원장 줄(넣은 시각의 반대 순, 처리마다 줄이 붙어 온다)을 묶는다. 다 읽지 않았으면 마지막 처리는 덜 읽었을 수 있다. */
function groupOpenings(rows: StockTransactionLine[], all: boolean): OpeningGroup[] {
  const last = rows.at(-1)?.transaction?.id;
  const groups = new Map<string, OpeningGroup>();
  for (const { transaction, line, reversedByTransactionId } of rows) {
    if (!line) continue;
    const key = [
      transaction?.id,
      line.product?.id,
      line.location?.id,
      line.stockCondition,
      line.ownerType,
      line.ownerPartner?.id,
    ].join("|");
    const group = groups.get(key) ?? {
      key,
      transaction,
      line,
      quantity: 0,
      serial: false,
      lines: 0,
      reversed: 0,
      partial: !all && transaction?.id === last,
    };
    group.quantity += line.quantityDelta ?? 0;
    group.serial ||= !!line.equipment;
    group.lines += 1;
    if (reversedByTransactionId) group.reversed += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** 최근에 넣은 초기 재고를 묶은 줄 5개가 찰 때까지(또는 끝까지) 읽는다. all이면 모두 읽은 것이다. */
async function recentOpenings(): Promise<{ groups: OpeningGroup[]; all: boolean }> {
  const rows: StockTransactionLine[] = [];
  for (let page = 1; page <= RECENT_PAGES; page++) {
    const data = unwrap(
      await api.GET("/api/v1/inventory/stock-transaction/line", {
        params: {
          query: {
            transactionType: ["OPENING"],
            page,
            size: RECENT_PAGE_SIZE,
            sort: ["createdAt,DESC"],
          },
        },
      }),
    );
    const read = data.items ?? [];
    rows.push(...read);
    const all = read.length === 0 || rows.length >= (data.totalCount ?? 0);
    const groups = groupOpenings(rows, all);
    if (all || groups.filter((g) => !g.partial).length >= RECENT_GROUPS) return { groups, all };
  }
  return { groups: groupOpenings(rows, false), all: false };
}

/**
 * 최근에 넣은 초기 재고(넣은 시각 순). 처리 × 제품 × 위치 × 상태로 묶어 한 줄이라, 장비를 많이 넣어도 다른 품목이 밀려나지
 * 않는다. 모두는 처리 이력에서 초기 재고로 필터해 본다. 아래에서 넣던 줄이 사라지지 않게 링크는 새 탭으로 연다.
 */
function RecentOpeningTable() {
  const recent = useQuery({
    // 처리 이력 조회 열쇠 아래에 두어 넣은 뒤·다시 확인할 때 함께 다시 읽는다.
    queryKey: inventoryKeys.transactionLines({ transactionType: ["OPENING"], grouped: true }),
    queryFn: recentOpenings,
  });
  const groups = recent.data?.groups ?? [];
  const shown = groups.slice(0, RECENT_GROUPS);
  // 못 읽었거나 다시 읽다 실패하고 있으면 줄 수가 없거나 옛것이라 말하지 않는다.
  const known = recent.isSuccess && recent.failureCount === 0;
  const failed = recent.isError && !recent.isFetching;
  const counted = known && recent.data.all;
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2 }} aria-labelledby="recent-opening">
      <Stack direction="row" spacing={2} sx={{ mb: 1, alignItems: "baseline" }}>
        <Typography id="recent-opening" variant="subtitle1" component="h2">
          {counted ? `넣은 초기 재고 ${formatQuantity(groups.length)}줄` : "넣은 초기 재고"}
        </Typography>
        {groups.length > 0 && (
          <Link to={ALL_OPENINGS} target="_blank" rel="noreferrer">
            처리 이력에서 모두 보기
          </Link>
        )}
      </Stack>
      {failed && (
        <Alert severity="error" action={<RecheckButton onClick={() => void recent.refetch()} />}>
          {errorMessage(recent.error)}
        </Alert>
      )}
      {!known && !failed && <Typography color="text.secondary">불러오는 중입니다.</Typography>}
      {counted && groups.length === 0 && (
        <Typography color="text.secondary">아직 넣은 초기 재고가 없습니다.</Typography>
      )}
      {shown.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="넣은 초기 재고">
            <TableHead>
              <TableRow>
                <TableCell>처리 번호</TableCell>
                <TableCell>제품</TableCell>
                <TableCell>위치</TableCell>
                <TableCell>상태</TableCell>
                <TableCell>소유</TableCell>
                <TableCell align="right">수량</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((g) => (
                <TableRow key={g.key}>
                  <TableCell>
                    <Link
                      to={`${TRANSACTIONS_PATH}/${g.transaction?.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {g.transaction?.transactionNo}
                    </Link>
                    {g.reversed > 0 && (
                      <Typography component="span" variant="body2" color="text.secondary">
                        {g.reversed === g.lines ? " (취소됨)" : " (일부 취소됨)"}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>{productLabel(g.line.product)}</TableCell>
                  <TableCell>{g.line.location?.locationCode}</TableCell>
                  <TableCell>{conditionLabel(g.line.stockCondition)}</TableCell>
                  <TableCell>
                    {ownerLabel(g.line.ownerType, g.line.ownerPartner?.partnerName)}
                  </TableCell>
                  <TableCell align="right">
                    {g.serial
                      ? `장비 ${formatQuantity(g.quantity)}대`
                      : formatQuantityUnit(g.quantity, g.line.product?.unit)}
                    {g.partial && " 이상"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {recent.data && (groups.length > shown.length || !recent.data.all) && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          최근 {formatQuantity(shown.length)}줄을 보입니다.
        </Typography>
      )}
    </Paper>
  );
}

const EMPTY_LINE: LineForm = {
  product: null,
  location: null,
  stockCondition: "AVAILABLE",
  quantity: "1",
  serials: "",
  loanLineId: "",
};

/**
 * S-84 초기 재고 넣기. 기준일을 정하고(STOCK_ADJUST), 기준일 날짜로 자사 재고를 넣는다(확정 사항 #53,
 * INV-58). 초기 재고를 넣으면 기준일은 잠긴다. 타사 소유·대여처·고객사 현장 재고는 기준일 전 대차 문서 상세(S-72)의
 * "초기 재고 넣기"로 열어(?loanId=) 그 대차 품목에 연결해 넣는다(대차 문서 하나씩, INV-60). 초기 단가는 COST_VIEW에게
 * "초기 단가"(S-84-cost)로 보인다.
 */
export function OpeningScreen() {
  const cutover = useCutover();
  const [search] = useSearchParams();
  const loanId = search.get("loanId") ?? "";
  // key를 바꿔 열 때마다 기준일 대화상자를 새로 만든다.
  const [editing, setEditing] = useState({ open: false, key: 0 });
  const date = cutover.data?.cutoverDate;
  // 달은 차례로만 마감하고 마지막에 마감한 달만 풀 수 있어, 마감된 달이 있으면 기준일이 속한 달도 마감돼 있다. 그 달 하나만
  // 본다(서버 INV-58과 같은 규칙). 못 읽으면 막지 않고 서버가 본다.
  const firstMonth = useClosedMonth(date);
  const closed = firstMonth.closed;
  // 넣는 사이 기준일이 앞날로 바뀌어도 넣던 줄을 지우지 않는다. 날짜는 새로 읽은 것을 쓰므로 다시 읽기를 기다리지 않고 연다.
  const entering = useOpened(
    loanId,
    date && date <= today() && !closed ? date : undefined,
    !firstMonth.isPending,
  );

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader title="초기 재고" />
      <PageTabs label="처음 시작" tabs={START_TABS} />

      {cutover.data && (
        <Paper component="section" variant="outlined" sx={{ p: 2, mb: 3 }} aria-label="기준일">
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <Typography sx={{ flexGrow: 1 }}>
              기준일: <b>{date ?? "정하지 않음"}</b>
              {cutover.data.locked && " (잠김)"}
              {cutover.data.setBy &&
                ` · ${cutover.data.setBy.name}, ${formatDateTime(cutover.data.setAt)}`}
            </Typography>
            <Button
              variant="outlined"
              disabled={cutover.data.locked}
              onClick={() => setEditing((e) => ({ open: true, key: e.key + 1 }))}
            >
              기준일 정하기
            </Button>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            기준일은 보통 달의 마지막 날로 정합니다. 초기 재고는 모두 이 날짜로 들어가고, 초기
            재고를 넣거나 달을 마감하면 기준일을 바꿀 수 없습니다.
          </Typography>
        </Paper>
      )}
      {cutover.data && (
        <CutoverDialog
          key={editing.key}
          open={editing.open}
          current={cutover.data}
          onClose={() => setEditing((e) => ({ ...e, open: false }))}
        />
      )}

      {cutover.data && !date && <Alert severity="info">기준일을 먼저 정해 주세요.</Alert>}
      {date && date > today() && (
        <Alert severity="info">기준일({date})이 지나야 초기 재고를 넣을 수 있습니다.</Alert>
      )}
      {closed && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            // 재고 조정은 마감된 달의 처리 상세에서 연다.
            <Button color="inherit" size="small" component={Link} to={ALL_OPENINGS}>
              넣은 초기 재고 보기
            </Button>
          }
        >
          첫 월 마감 뒤에는 초기 재고를 넣을 수 없습니다. 재고 조정을 쓰세요.
        </Alert>
      )}
      {cutover.isPending && <CircularProgress size={24} />}
      <QueryNotice query={cutover}>
        {entering && !loanId && <OpeningEntry businessDate={date ?? entering} />}
        {entering && loanId && <LoanOpening businessDate={date ?? entering} loanId={loanId} />}
      </QueryNotice>
    </Box>
  );
}

function CutoverDialog({
  open,
  current,
  onClose,
}: {
  open: boolean;
  current: Cutover;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 연 때의 기준일로 채우고 그 version을 보낸다. 열려 있는 동안 다시 읽어 와도 다른 사람이 정한 것을 덮어쓰지 않는다.
  const [cutover] = useState(current);
  const [value, setValue] = useState(cutover.cutoverDate ?? "");
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/inventory/cutover", {
          body: { cutoverDate: value, version: cutover.version ?? 0 },
        }),
      ),
    onSuccess: async () => {
      await afterCutoverChange(queryClient);
      notify({ message: `기준일(${value})을 저장했습니다` });
      onClose();
    },
  });
  const conflict = save.error instanceof ApiError && save.error.code === "VERSION_CONFLICT";

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있다. 닫으면 뒤의 기준일을 다시 읽는다.
    if (save.isError) void afterCutoverChange(queryClient);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        dirty: value !== (cutover.cutoverDate ?? ""),
        pending: save.isPending,
      })}
      aria-labelledby="cutover-title"
    >
      <DialogTitle id="cutover-title">기준일 정하기</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {save.isError && <WorkError error={save.error} fieldLabel={() => "기준일"} />}
          <TextField
            type="date"
            label="기준일"
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
            helperText="미래 날짜도 정할 수 있습니다. 그날이 지나야 초기 재고를 넣습니다"
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        {conflict ? (
          <Button variant="contained" onClick={close}>
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button
            variant="contained"
            disabled={!value || save.isPending}
            onClick={() => save.mutate()}
          >
            저장
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/**
 * 초기 재고 정정. 날짜는 원래 처리 날짜(기준일)이고, 원래 값으로 채운 입력 칸을 연다. 같은 시리얼은 원래
 * 장비를 이어 쓴다(재고 원장 처리 규칙 10절).
 */
export function OpeningCorrection({
  correcting,
  product,
}: {
  correcting: StockTransaction;
  product: (id: string) => ProductChoice | null;
}) {
  return (
    <Box sx={{ maxWidth: 1100 }}>
      <CorrectionHeader transaction={correcting} title="초기 재고" />
      <OpeningEntry
        businessDate={correcting.businessDate ?? ""}
        correcting={correcting}
        product={product}
      />
    </Box>
  );
}

/** 기준일 전 대차의 재고를 그 대차 품목에 연결해 넣는다. 품목 제품의 시리얼 관리 여부는 제품 상세에서 읽는다. */
function LoanOpening({ businessDate, loanId }: { businessDate: string; loanId: string }) {
  const loan = useLoan(loanId);
  const ids = [...new Set((loan.data?.lines ?? []).map((l) => l.product?.id ?? ""))];
  const products = useQueries({
    queries: ids.map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });
  const productOf = (id?: string) => products.find((p) => p.data?.id === id)?.data ?? null;
  const open = loan.data?.preCutover && loan.data.status === "OPEN" && !loan.data.deletedAt;
  // 넣고 나서도 이 화면에서 이어 넣으므로 문서는 새로 읽은 것(남은 수량)을 쓰고, 폼이 열린 것만 붙잡는다.
  const opened = useOpened(
    loanId,
    (open && products.every((p) => p.data !== undefined)) || undefined,
    !loan.isFetching,
  );
  return (
    <QueryState
      query={loan}
      others={products}
      opened={!!opened}
      notFound="없는 대차 문서입니다."
      back={{ to: LOANS_PATH, label: "대차 목록" }}
    >
      {(doc) => {
        const link = <Link to={`${LOANS_PATH}/${doc.id}`}>{loanTitle(doc)}</Link>;
        return (
          <>
            <Alert severity="info" sx={{ mb: 2 }}>
              {open ? (
                <>
                  {link} · {doc.partner?.partnerName}의 재고를 넣습니다.{" "}
                  {doc.direction === "IN"
                    ? "그 업체 소유로 자사 창고·수리처에 넣습니다(원물 반환이면 고객사 현장도)."
                    : "자사 소유로 그 업체의 대여처 위치에 넣습니다."}{" "}
                  대차 품목의 {doc.direction === "IN" ? "받은" : "내보낸"} 수량이 오릅니다.
                </>
              ) : (
                <>{link}은(는) 진행 중인 기준일 전 대차가 아니라 초기 재고를 연결할 수 없습니다.</>
              )}
            </Alert>
            {opened && (
              <OpeningEntry
                key={doc.id}
                businessDate={businessDate}
                loan={doc}
                product={productOf}
              />
            )}
          </>
        );
      }}
    </QueryState>
  );
}

/** 대차에 연결해 넣을 수 있는 위치 종류. 차입은 자사 창고·수리처(③은 고객사 현장도), 대여는 대여처. */
function loanLocationTypes(loan: Loan): LocationType[] {
  if (loan.direction === "OUT") return ["LOAN_OUT"];
  return loan.settlementMethod === "RETURN_ORIGINAL"
    ? ["INTERNAL", "REPAIR", "CUSTOMER_SITE"]
    : ["INTERNAL", "REPAIR"];
}

function defaultsOf(
  correcting: StockTransaction | undefined,
  product: (id: string) => ProductChoice | null,
): OpeningForm {
  if (!correcting) return { note: "", lines: [EMPTY_LINE] };
  return {
    note: correcting.note ?? "",
    lines: openingPrefill(correcting).map((line) => ({
      product: product(line.productId),
      location: line.location,
      stockCondition: line.stockCondition,
      quantity: String(line.quantity),
      serials: line.serials.join("\n"),
      loanLineId: "",
    })),
  };
}

function OpeningEntry({
  businessDate,
  correcting,
  loan,
  product = () => null,
}: {
  businessDate: string;
  correcting?: StockTransaction;
  loan?: Loan;
  product?: (id: string) => ProductChoice | null;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const form = useForm<OpeningForm>({
    resolver: zodResolver(openingSchema),
    defaultValues: defaultsOf(correcting, product),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const release = useLeaveGuard(form.formState.isDirty || !!correction.reason);
  // 대차에 연결해 넣으면 차입은 빌려준 업체 소유, 대여는 자사 소유다.
  const owner: Owner =
    loan?.direction === "IN"
      ? { ownerType: "THIRD_PARTY", ownerPartnerId: loan.partner?.id }
      : { ownerType: "OWN" };
  const watched = useWatch({ control: form.control, name: "lines" });
  const { already, checking, failed, retry } = useAlreadyOpened(watched ?? [], owner, !correcting);
  const same = sameLinesOf(watched ?? []);
  /** 위의 최근 목록과 줄마다 이미 넣은 것을 다시 읽는다(둘 다 처리 이력 조회다). */
  const rereadOpened = () =>
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.transactions });
  const [confirming, setConfirming] = useState<OpeningForm | null>(null);
  const [done, setDone] = useState<StockTransaction | null>(null);

  const open = useMutation({
    mutationFn: async (values: OpeningForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate,
        note: values.note.trim() || undefined,
        lines: values.lines.map((line) => {
          const quantity = Number(line.quantity);
          const serials = serialsOf(line.serials);
          return {
            productId: line.product!.id!,
            locationId: line.location!.id!,
            stockCondition: line.stockCondition,
            quantity,
            // 차입은 빌려준 업체 소유, 대여는 자사 소유(기본)다.
            ownerType: loan
              ? loan.direction === "IN"
                ? ("THIRD_PARTY" as const)
                : ("OWN" as const)
              : undefined,
            ownerPartnerId: loan?.direction === "IN" ? loan.partner?.id : undefined,
            loanLineId: line.loanLineId || undefined,
            // 모르는 시리얼은 빈 칸으로 보내 미확인 장비로 만든다.
            serials: line.product?.serialManaged
              ? Array.from({ length: quantity }, (_, i) => ({ serialNo: serials[i] }))
              : undefined,
          };
        }),
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/inventory/opening/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        return result?.correction;
      }
      return unwrap(await api.POST("/api/v1/inventory/opening", { params, body }));
    },
    // 앞에 넣은 것의 안내가 이번 결과로 보이지 않게 지운다.
    onMutate: () => setDone(null),
    onSuccess: async (transaction) => {
      idempotency.renew();
      if (!correcting) {
        // 이어서 넣을 수 있게 화면에 남는다. 넣은 것은 위 표에 더해진다. 다시 읽기 전에 비워, 방금 넣은
        // 줄이 이미 넣은 초기 재고와 겹친다고 보이지 않게 한다.
        setDone(transaction ?? null);
        form.reset(defaultsOf(undefined, product));
      }
      await (correcting ? afterReversal(queryClient) : afterStockMove(queryClient, true));
      if (loan) await queryClient.invalidateQueries({ queryKey: loanKeys.all });
      if (correcting) {
        release();
        void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
          replace: true,
          state: doneState("초기 재고를 정정했습니다"),
        });
      }
    },
    onError: (error) => {
      idempotency.afterError(error);
      // 응답만 잃고 반영됐을 수 있다. 위 표에서 바로 확인하고, 다시 넣으면 겹친다고 알 수 있게 다시 읽는다.
      if (!correcting) rereadOpened();
    },
  });

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label={correcting ? "초기 재고 정정" : "초기 재고 넣기"}
      onSubmit={(e) => {
        const ok = correction.check();
        void form.handleSubmit((values) => {
          if (!ok) {
            onInvalid(undefined, e);
            return;
          }
          if (correcting) {
            open.mutate(values);
            return;
          }
          setConfirming(values);
          // 줄을 채운 뒤 다른 사람이 넣었을 수 있다. 다시 읽는 동안 확인 창의 "넣기"는 막힌다.
          rereadOpened();
        }, onInvalid)(e);
      }}
    >
      {!correcting && <RecentOpeningTable />}
      {done && (
        <Alert severity="success" onClose={() => setDone(null)}>
          초기 재고를 넣었습니다:{" "}
          <Link to={`${TRANSACTIONS_PATH}/${done.id}`} target="_blank" rel="noreferrer">
            {done.transactionNo}
          </Link>
        </Alert>
      )}
      {open.isError && (
        <WorkError
          error={open.error}
          fieldLabel={sentLineLabel(
            open.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
            correcting ? { reason: "정정 사유" } : undefined,
          )}
        />
      )}
      {correction.field}
      <Typography>처리 날짜: {businessDate} (기준일)</Typography>
      <LineEntryTable
        label="넣을 초기 재고"
        columns={openingColumns(loan, lines.fields.length)}
        lines={lines.fields.map((item, index) => ({
          ...openingLine(
            form,
            index,
            watched?.[index],
            loan,
            product,
            { same: same[index] ?? [], already: already[index], checkFailed: !!failed[index] },
            retry,
            lines.fields.length > 1 ? () => lines.remove(index) : undefined,
          ),
          key: item.id,
        }))}
      />
      {confirming && (
        <ConfirmDialog
          open
          title="초기 재고 넣기"
          confirmLabel="넣기"
          pending={open.isPending}
          confirmDisabled={checking}
          onClose={() => setConfirming(null)}
          onConfirm={() => open.mutate(confirming, { onSettled: () => setConfirming(null) })}
        >
          <OpeningSummary
            values={confirming}
            businessDate={businessDate}
            duplicates={already.filter(Boolean).length}
            checking={checking}
            failed={failed.filter(Boolean).length}
            onRecheck={retry}
          />
        </ConfirmDialog>
      )}
      <Box>
        <Button onClick={() => lines.append(EMPTY_LINE)}>줄 추가</Button>
      </Box>
      <TextField label="메모" multiline minRows={2} {...form.register("note")} />
      <Box>
        <SubmitButton busy={open.isPending}>{correcting ? "정정" : "초기 재고 넣기"}</SubmitButton>
      </Box>
    </Stack>
  );
}

/** 넣기 전 확인: 줄 수·수량 합계·미확인 장비·이번 줄끼리 겹치는 줄·이미 넣은 것과 겹치는 줄·겹치는지 못 본 줄. */
function OpeningSummary({
  values,
  businessDate,
  duplicates,
  checking,
  failed,
  onRecheck,
}: {
  values: OpeningForm;
  businessDate: string;
  duplicates: number;
  checking: boolean;
  /** 이미 넣은 초기 재고를 못 읽은 줄 수. */
  failed: number;
  onRecheck: () => void;
}) {
  const total = values.lines.reduce((n, l) => n + Number(l.quantity), 0);
  const unknown = values.lines
    .filter((l) => l.product?.serialManaged)
    .reduce((n, l) => n + Number(l.quantity) - serialsOf(l.serials).length, 0);
  const same = sameLinesOf(values.lines).filter((others) => others.length > 0).length;
  return (
    <Stack spacing={1}>
      <Typography>
        {formatQuantity(values.lines.length)}줄, 수량 합계 {formatQuantity(total)}개를 기준일(
        {businessDate}) 날짜로 넣습니다.
      </Typography>
      {unknown > 0 && (
        <Typography>
          시리얼을 넣지 않은 장비 {formatQuantity(unknown)}대는 미확인 장비로 들어갑니다.
        </Typography>
      )}
      {same > 0 && (
        <Alert severity="warning">
          {formatQuantity(same)}줄은 이번에 넣는 다른 줄과 제품·위치·상태가 같아 수량이 더해집니다.
        </Alert>
      )}
      {checking && (
        <Typography color="text.secondary">
          이미 넣은 초기 재고와 겹치는지 확인하는 중입니다.
        </Typography>
      )}
      {duplicates > 0 && (
        <Alert severity="warning">
          {formatQuantity(duplicates)}줄은 이미 넣은 초기 재고와 제품·위치·상태가 같아 수량이
          더해집니다.
        </Alert>
      )}
      {failed > 0 && (
        <Alert severity="warning" action={<RecheckButton onClick={onRecheck} />}>
          {formatQuantity(failed)}줄은 이미 넣은 초기 재고와 겹치는지 확인하지 못했습니다.
        </Alert>
      )}
      <Typography variant="body2" color="text.secondary">
        넣은 뒤에는 기준일을 바꿀 수 없습니다. 잘못 넣은 것은 처리 상세에서 정정하거나 취소합니다.
      </Typography>
    </Stack>
  );
}

/** 못 읽은 초기 재고(최근 목록, 줄마다 이미 넣은 것)를 다시 읽는다. */
function RecheckButton({ onClick }: { onClick: () => void }) {
  return (
    <Button color="inherit" size="small" onClick={onClick}>
      다시 확인
    </Button>
  );
}

type FormApi = UseFormReturn<OpeningForm>;

/** 줄마다 보일 겹침 경고. 있으면 줄 아래에 펼친다. */
interface LineWarnings {
  /** 이 줄과 제품·위치·상태가 같은, 이번에 넣는 다른 줄의 번호. */
  same: number[];
  /** 이 줄과 제품·위치·상태·소유가 같은, 이미 넣은 초기 재고. 정정이면 없다. */
  already?: AlreadyOpened;
  /** 이미 넣은 초기 재고를 못 읽었다. */
  checkFailed: boolean;
}

function openingColumns(loan: Loan | undefined, lineCount: number): LineColumn[] {
  return [
    { key: "product", header: loan ? "대차 품목" : "제품", minWidth: 200 },
    { key: "location", header: "위치", minWidth: 200 },
    { key: "condition", header: "상태", minWidth: 120 },
    { key: "quantity", header: "수량", align: "right" },
    ...removeColumn(lineCount),
  ];
}

/** 넣을 줄. 시리얼 칸과 겹침 경고는 줄 아래에 펼친다. */
function openingLine(
  form: FormApi,
  index: number,
  line: LineForm | undefined,
  loan: Loan | undefined,
  productOf: (id: string) => ProductChoice | null,
  warnings: LineWarnings,
  onRecheck: () => void,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  const serial = !!line?.product?.serialManaged;
  const warned = warnings.same.length > 0 || !!warnings.already || warnings.checkFailed;
  return {
    key: String(index),
    name,
    cells: {
      product: loan ? (
        <LoanLineCell form={form} index={index} loan={loan} productOf={productOf} />
      ) : (
        <Controller
          control={form.control}
          name={`lines.${index}.product`}
          render={({ field, fieldState }) => (
            <ProductPicker
              required
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
      ),
      location: <OpeningLocationCell form={form} index={index} loan={loan} />,
      condition: <OpeningConditionCell form={form} index={index} location={line?.location} />,
      quantity: (
        <NumberField
          label="수량"
          unit={line?.product?.unit}
          required
          sx={{ width: 110 }}
          {...form.register(`lines.${index}.quantity`)}
          error={!!form.formState.errors.lines?.[index]?.quantity}
          helperText={form.formState.errors.lines?.[index]?.quantity?.message}
        />
      ),
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail:
      serial || warned ? (
        <Stack spacing={2}>
          {serial && (
            <Controller
              control={form.control}
              name={`lines.${index}.serials`}
              render={({ field: { ref, ...field } }) => (
                <SerialListField
                  {...field}
                  inputRef={ref}
                  quantity={Number(line?.quantity) || undefined}
                />
              )}
            />
          )}
          {warnings.same.length > 0 && (
            <Alert severity="warning">
              {warnings.same.join(", ")}번 줄과 제품·위치·상태가 같습니다. 넣으면 수량이 더해집니다.
            </Alert>
          )}
          {warnings.already && (
            <Alert severity="warning">
              이 제품·위치·상태로 이미 {formatQuantity(warnings.already.quantity)}개 넣었습니다(
              {warnings.already.transactionNos.join(", ")}). 넣으면 수량이 더해집니다.
            </Alert>
          )}
          {warnings.checkFailed && (
            <Alert severity="warning" action={<RecheckButton onClick={onRecheck} />}>
              이미 넣은 초기 재고와 겹치는지 확인하지 못했습니다.
            </Alert>
          )}
        </Stack>
      ) : undefined,
  };
}

function LoanLineCell({
  form,
  index,
  loan,
  productOf,
}: {
  form: FormApi;
  index: number;
  loan: Loan;
  productOf: (id: string) => ProductChoice | null;
}) {
  const loanLineId = useWatch({ control: form.control, name: `lines.${index}.loanLineId` });
  const error = form.formState.errors.lines?.[index]?.product;
  const loanLines = (loan.lines ?? []).filter((l) => movableQuantity(l) > 0);
  return (
    <FormControl required sx={{ minWidth: 260 }} error={!!error}>
      <InputLabel id={`loan-line-${index}`}>대차 품목</InputLabel>
      <Select
        labelId={`loan-line-${index}`}
        label="대차 품목"
        value={loanLineId}
        onChange={(e) => {
          const line = loanLines.find((l) => l.id === e.target.value);
          form.setValue(`lines.${index}.loanLineId`, e.target.value, { shouldDirty: true });
          form.setValue(`lines.${index}.product`, productOf(line?.product?.id ?? ""), {
            shouldDirty: true,
          });
        }}
      >
        {loanLines.map((l) => (
          <MenuItem key={l.id} value={l.id}>
            {l.lineNo}. {productLabel(l.product)} · 남은{" "}
            {formatQuantityUnit(movableQuantity(l), l.product?.unit)}
          </MenuItem>
        ))}
      </Select>
      <FormHelperText>{error ? "대차 품목을 골라 주세요" : undefined}</FormHelperText>
    </FormControl>
  );
}

function OpeningLocationCell({
  form,
  index,
  loan,
}: {
  form: FormApi;
  index: number;
  loan: Loan | undefined;
}) {
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.location`}
      render={({ field, fieldState }) => (
        <LocationPicker
          label="위치"
          required
          types={loan ? loanLocationTypes(loan) : ["INTERNAL", "REPAIR"]}
          partnerId={loan?.direction === "OUT" ? loan.partner?.id : undefined}
          value={field.value}
          onChange={(next) => {
            // 같은 위치를 다시 고른 것이면 고른 상태를 그대로 둔다.
            if (next?.id === field.value?.id) return;
            field.onChange(next);
            const condition: StockCondition =
              next?.locationType === "REPAIR" ? "IN_REPAIR" : "AVAILABLE";
            form.setValue(`lines.${index}.stockCondition`, condition);
          }}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

function OpeningConditionCell({
  form,
  index,
  location,
}: {
  form: FormApi;
  index: number;
  location: Location | null | undefined;
}) {
  // 수리처 위치는 수리 중 상태로만, 대여처·고객사 현장은 정상으로만, 자사 창고는 수리 중이 아닌 상태로만 넣는다.
  const repair = location?.locationType === "REPAIR";
  const external =
    location?.locationType === "LOAN_OUT" || location?.locationType === "CUSTOMER_SITE";
  const conditions = STOCK_CONDITIONS.filter((c) =>
    external ? c.value === "AVAILABLE" : (c.value === "IN_REPAIR") === repair,
  );
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.stockCondition`}
      render={({ field }) => (
        <FormControl sx={{ minWidth: 120 }}>
          <InputLabel id={`condition-${index}`}>상태</InputLabel>
          <Select
            labelId={`condition-${index}`}
            label="상태"
            value={field.value}
            onChange={(e) => field.onChange(e.target.value)}
          >
            {conditions.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                {c.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}
    />
  );
}
