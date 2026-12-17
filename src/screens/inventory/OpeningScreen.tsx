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
  IconButton,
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
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { OPENING_COSTS_PATH } from "../cost/prices";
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
import { formatDateTime, formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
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
  useTransactionLines,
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
const RECENT_SIZE = 20;
/** 최근 목록처럼 넣은 순서의 반대로 연다. 초기 재고는 처리 날짜가 모두 기준일이라 처리 번호로 정렬한다. */
const ALL_OPENINGS = `${TRANSACTIONS_PATH}?view=line&transactionType=OPENING&sort=transactionNo,desc`;

/**
 * 최근에 넣은 초기 재고 줄(넣은 시각 순). 모두는 처리 이력에서 초기 재고로 필터해 본다. 아래에서 넣던 줄이
 * 사라지지 않게 링크는 새 탭으로 연다.
 */
function RecentOpeningTable() {
  const recent = useTransactionLines({
    transactionType: ["OPENING"],
    page: 1,
    size: RECENT_SIZE,
    sort: ["createdAt,DESC"],
  });
  const items = recent.data?.items ?? [];
  const total = recent.data?.totalCount ?? 0;
  // 못 읽었거나 다시 읽다 실패하고 있으면 줄 수가 없거나 옛것이라 말하지 않는다.
  const known = recent.isSuccess && recent.failureCount === 0;
  const failed = recent.isError && !recent.isFetching;
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2 }} aria-labelledby="recent-opening">
      <Stack direction="row" spacing={2} sx={{ mb: 1, alignItems: "baseline" }}>
        <Typography id="recent-opening" variant="subtitle1" component="h2">
          {known ? `넣은 초기 재고 ${formatQuantity(total)}줄` : "넣은 초기 재고"}
        </Typography>
        {total > 0 && (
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
      {known && total === 0 && (
        <Typography color="text.secondary">아직 넣은 초기 재고가 없습니다.</Typography>
      )}
      {items.length > 0 && (
        <TableContainer sx={{ maxHeight: 320 }}>
          <Table size="small" stickyHeader aria-label="넣은 초기 재고">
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
              {items.map(({ transaction, line, reversedByTransactionId }) => (
                <TableRow key={line?.id}>
                  <TableCell>
                    <Link
                      to={`${TRANSACTIONS_PATH}/${transaction?.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {transaction?.transactionNo}
                    </Link>
                    {reversedByTransactionId && (
                      <Typography component="span" variant="body2" color="text.secondary">
                        {" "}
                        (취소됨)
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>{productLabel(line?.product)}</TableCell>
                  <TableCell>{line?.location?.locationCode}</TableCell>
                  <TableCell>{conditionLabel(line?.stockCondition)}</TableCell>
                  <TableCell>
                    {ownerLabel(line?.ownerType, line?.ownerPartner?.partnerName)}
                  </TableCell>
                  <TableCell align="right">{formatQuantity(line?.quantityDelta)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {total > items.length && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          최근 {items.length}줄을 보입니다.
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
  // 넣는 사이 기준일이 앞날로 바뀌어도 넣던 줄을 지우지 않는다. 날짜는 새로 읽은 것을 쓰므로 다시 읽기를 기다리지 않고 연다.
  const entering = useOpened(loanId, date && date <= today() ? date : undefined, true);

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        title="초기 재고"
        actions={
          <Can need="COST_VIEW">
            <Button variant="outlined" component={Link} to={OPENING_COSTS_PATH}>
              초기 단가
            </Button>
          </Can>
        }
      />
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
            slotProps={{ inputLabel: { shrink: true } }}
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
  const notify = useNotice();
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
        notify({ message: "초기 재고를 정정했습니다" });
        release();
        void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, { replace: true });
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
      {lines.fields.map((item, index) => (
        <OpeningLineFields
          key={item.id}
          form={form}
          index={index}
          loan={loan}
          product={product}
          same={same[index] ?? []}
          already={already[index]}
          checkFailed={failed[index]}
          onRecheck={retry}
          onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
        />
      ))}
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

function OpeningLineFields({
  form,
  index,
  loan,
  product: productOf,
  same,
  already,
  checkFailed = false,
  onRecheck,
  onRemove,
}: {
  form: UseFormReturn<OpeningForm>;
  index: number;
  loan?: Loan;
  product: (id: string) => ProductChoice | null;
  /** 이 줄과 제품·위치·상태가 같은, 이번에 넣는 다른 줄의 번호. */
  same: number[];
  /** 이 줄과 제품·위치·상태·소유가 같은, 이미 넣은 초기 재고. 정정이면 없다. */
  already?: AlreadyOpened;
  /** 이미 넣은 초기 재고를 못 읽었다. */
  checkFailed?: boolean;
  onRecheck: () => void;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const product = form.watch(`lines.${index}.product`);
  const location = form.watch(`lines.${index}.location`);
  const errors = form.formState.errors.lines?.[index];
  const loanLineId = form.watch(`lines.${index}.loanLineId`);
  const quantity = form.watch(`lines.${index}.quantity`);
  // 수리처 위치는 수리 중 상태로만, 대여처·고객사 현장은 정상으로만, 자사 창고는 수리 중이 아닌 상태로만 넣는다.
  const repair = location?.locationType === "REPAIR";
  const external =
    location?.locationType === "LOAN_OUT" || location?.locationType === "CUSTOMER_SITE";
  const conditions = STOCK_CONDITIONS.filter((c) =>
    external ? c.value === "AVAILABLE" : (c.value === "IN_REPAIR") === repair,
  );
  const loanLines = (loan?.lines ?? []).filter((l) => movableQuantity(l) > 0);

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={`${n}번 줄`}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        {loan ? (
          <FormControl required sx={{ minWidth: 260 }} error={!!errors?.product}>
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
                  {l.lineNo}. {productLabel(l.product)} · 남은 {formatQuantity(movableQuantity(l))}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {errors?.product ? "대차 품목을 골라 주세요" : undefined}
            </FormHelperText>
          </FormControl>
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
        )}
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
        <Controller
          control={form.control}
          name={`lines.${index}.stockCondition`}
          render={({ field }) => (
            <FormControl sx={{ minWidth: 130 }}>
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
        <NumberField
          label="수량"
          required
          sx={{ width: 110 }}
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity}
          helperText={errors?.quantity?.message}
        />
        {product?.serialManaged && (
          <Controller
            control={form.control}
            name={`lines.${index}.serials`}
            render={({ field: { ref, ...field } }) => (
              <SerialListField {...field} inputRef={ref} quantity={Number(quantity) || undefined} />
            )}
          />
        )}
        {onRemove && (
          <IconButton aria-label={`${n}번 줄 빼기`} onClick={onRemove}>
            ✕
          </IconButton>
        )}
      </Stack>
      {same.length > 0 && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          {same.join(", ")}번 줄과 제품·위치·상태가 같습니다. 넣으면 수량이 더해집니다.
        </Alert>
      )}
      {already && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          이 제품·위치·상태로 이미 {formatQuantity(already.quantity)}개 넣었습니다(
          {already.transactionNos.join(", ")}). 넣으면 수량이 더해집니다.
        </Alert>
      )}
      {checkFailed && (
        <Alert severity="warning" sx={{ mt: 2 }} action={<RecheckButton onClick={onRecheck} />}>
          이미 넣은 초기 재고와 겹치는지 확인하지 못했습니다.
        </Alert>
      )}
    </Paper>
  );
}
