import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TableCell,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  type Theme,
} from "@mui/material";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterReversal, afterStockMove, productKeys } from "../../api/invalidation";
import { Can, useCan } from "../../auth/can";
import { focusInvalid } from "../common/focus";
import { LineEntryTable } from "../common/LineEntryTable";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatQuantity,
  hasFilters,
  nextSearch,
  pageOf,
  useSearchText,
} from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import {
  BusinessDateField,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { productLabel } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { inspectionPrefill, useCorrectionReason } from "./correction";
import {
  conditionLabel,
  ownerLabel,
  TRANSACTIONS_PATH,
  useStockList,
  type StockBalance,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { FilterBar, ListTable, LongCell } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { WarehousePicker } from "../warehouse/WarehousePicker";
import { dialogClose } from "../common/dialog";

/** 판정할 수 있는 방향 (재고 원장 처리 규칙 5.2): 검수 대기 → 정상·불량, 정상 → 불량(사유 필수). */
const TARGETS: Record<"INSPECTION" | "AVAILABLE", StockCondition[]> = {
  INSPECTION: ["AVAILABLE", "DEFECTIVE"],
  AVAILABLE: ["DEFECTIVE"],
};
type From = keyof typeof TARGETS;

/** 오류로 끝난 마지막 판정의 때. 화면을 나갔다 와도 그 뒤에 읽은 재고가 올 때까지 막게 화면 밖에 둔다. */
let lastUnsureAt = 0;
const markUnsure = () => (lastUnsureAt = Date.now());

/**
 * S-44 검수 판정. 검수 대기 재고를 정상·불량으로 판정한다. 보관 중 고장 난 정상 재고는 사유와 함께
 * 불량으로 바꾼다. 같은 위치에서 상태만 바뀐다. 시리얼 제품은 판정할 장비를 고른다. Item Code·제품명과
 * 창고로 찾는다(재고 목록 API의 keyword·warehouseId, 조건은 주소에).
 */
export function InspectionScreen() {
  const [search, setSearch] = useSearchParams();
  const from: From = search.get("from") === "AVAILABLE" ? "AVAILABLE" : "INSPECTION";
  const { page, size } = pageOf(search);
  const keywordParam = search.get("keyword") ?? "";
  const warehouseId = search.get("warehouseId") || undefined;
  // 입고 직후 "검수하기"는 그 제품·위치만 보이게 연다.
  const productId = search.get("productId") || undefined;
  const locationId = search.get("locationId") || undefined;
  const list = useStockList({
    stockCondition: [from],
    keyword: keywordParam || undefined,
    warehouseId,
    productId,
    locationId,
    page,
    size,
  });
  const canJudge = useCan("STOCK_OPERATE");
  const keyword = useSearchText("keyword");
  // 대상과 열림을 따로 두어 닫히는 동안 내용이 비지 않게 한다. key를 바꿔 열 때마다 빈 폼으로 새로 만든다.
  const [dialog, setDialog] = useState<{ target: StockBalance | null; open: boolean; key: number }>(
    { target: null, open: false, key: 0 },
  );
  const closeDialog = () => setDialog((d) => ({ ...d, open: false }));
  // 오류로 끝난 판정을 닫은 때. 그 판정이 반영됐을 수 있어 그 뒤에 읽은 재고가 올 때까지 판정 버튼을 막는다. 옛 수량을
  // 보고 같은 줄을 다시 판정하면 새 중복 요청 키라 두 번 처리된다.
  const [unsureAt, setUnsureAt] = useState(lastUnsureAt);
  const stale = list.dataUpdatedAt < unsureAt;

  const update = (changes: Record<string, string | undefined>, keepPage = false) =>
    setSearch(
      nextSearch(search, keepPage ? changes : { ...keyword.changes, ...changes }, keepPage),
      { replace: true },
    );
  const filtered = hasFilters(search);
  const rows = list.data?.items ?? [];
  // 시리얼 제품은 장비를 골라야 해 줄마다 판정한다. 수량 제품만 여러 줄을 골라 한 번에 판정한다.
  const products = useQueries({
    queries: [...new Set(rows.map((row) => row.product?.id ?? ""))].filter(Boolean).map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });
  const serialOf = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  const pickable = rows.filter((row) => serialOf.get(row.product?.id) === false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  // 고른 줄은 지금 보이는 줄에서만 센다(보기·조건·쪽을 바꾸면 빠진다).
  const chosen = pickable.filter((row) => picked.has(stockKey(row)));
  const toggle = (key: string, on: boolean) =>
    setPicked((now) => {
      const next = new Set(now);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const [batch, setBatch] = useState<{ rows: StockBalance[]; open: boolean; key: number }>({
    rows: [],
    open: false,
    key: 0,
  });
  const narrowed = useProduct(productId ?? "", !!productId);
  const narrowedTo = [
    productId && (narrowed.data ? productLabel(narrowed.data) : "고른 제품"),
    locationId &&
      (rows[0]?.location
        ? `${rows[0].location.locationCode} ${rows[0].location.locationName}`
        : "고른 위치"),
  ].filter(Boolean);

  return (
    <Box sx={stickyAction}>
      <PageHeader
        title="검수 판정"
        meta={
          from === "INSPECTION"
            ? "검수 대기 재고를 정상·불량으로 판정합니다. 정상이 돼야 배정·출고할 수 있습니다."
            : "보관 중 고장 난 정상 재고를 사유와 함께 불량으로 바꿉니다. 같은 위치에서 상태만 바뀝니다."
        }
      />
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="보기"
        value={from}
        onChange={(_, value: From | null) => {
          if (value) update({ from: value === "INSPECTION" ? undefined : value });
        }}
        sx={{ mb: 2 }}
      >
        <ToggleButton value="INSPECTION">검수 대기</ToggleButton>
        <ToggleButton value="AVAILABLE">정상 → 불량</ToggleButton>
      </ToggleButtonGroup>
      <FilterBar
        onSubmit={() => update({})}
        onClear={filtered ? () => setSearch(clearedSearch(search), { replace: true }) : undefined}
      >
        <TextField
          label="Item Code·제품명"
          value={keyword.text}
          onChange={(e) => keyword.setText(e.target.value)}
        />
        <WarehousePicker value={warehouseId} onChange={(warehouseId) => update({ warehouseId })} />
      </FilterBar>
      {stale && (list.isError || list.isPaused) && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => void list.refetch()}>
              다시 시도
            </Button>
          }
        >
          앞서 보낸 판정이 반영됐을 수 있습니다. 재고를 다시 읽어야 판정할 수 있습니다.
        </Alert>
      )}
      {narrowedTo.length > 0 && (
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          {narrowedTo.join(" · ")}의 재고만 봅니다. 모두 보려면 조건을 지웁니다.
        </Typography>
      )}
      {canJudge && pickable.length > 0 && (
        <Stack direction="row" spacing={2} sx={{ mb: 1, alignItems: "center" }}>
          <Button
            variant="outlined"
            disabled={stale || chosen.length === 0}
            onClick={() => setBatch((b) => ({ rows: chosen, open: true, key: b.key + 1 }))}
          >
            고른 줄 판정
          </Button>
          <Typography variant="body2" color="text.secondary">
            {chosen.length > 0
              ? `${formatQuantity(chosen.length)}줄 고름`
              : "수량 제품은 여러 줄을 골라 한 번에 판정합니다. 시리얼 제품은 줄마다 장비를 골라 판정합니다."}
          </Typography>
        </Stack>
      )}
      <ListTable
        label="판정할 재고"
        columns={[
          {
            key: "pick",
            label: canJudge && pickable.length > 0 && (
              <Checkbox
                size="small"
                disabled={stale}
                checked={chosen.length === pickable.length}
                indeterminate={chosen.length > 0 && chosen.length < pickable.length}
                onChange={(e) => setPicked(new Set(e.target.checked ? pickable.map(stockKey) : []))}
                slotProps={{ input: { "aria-label": "수량 제품 줄 모두 고르기" } }}
              />
            ),
          },
          { label: "제품" },
          { label: "창고" },
          { label: "위치" },
          { label: "소유" },
          { label: "수량", numeric: true },
          { label: "", key: "action" },
        ]}
        query={list}
        rowCount={rows.length}
        empty={
          filtered
            ? `조건에 맞는 ${conditionLabel(from)} 재고가 없습니다.`
            : `${conditionLabel(from)} 재고가 없습니다.`
        }
        pagination={{
          count: list.data?.totalCount ?? 0,
          page,
          size: size ?? DEFAULT_PAGE_SIZE,
          onChange: (changes) => update(changes, !!changes.page),
        }}
      >
        {rows.map((row) => {
          const name = `${row.product?.itemCode} ${row.location?.locationCode}`;
          const key = stockKey(row);
          return (
            <TableRow key={key}>
              <TableCell padding="checkbox">
                {canJudge && serialOf.get(row.product?.id) === false && (
                  <Checkbox
                    size="small"
                    disabled={stale}
                    checked={picked.has(key)}
                    onChange={(e) => toggle(key, e.target.checked)}
                    slotProps={{ input: { "aria-label": `${name} 고르기` } }}
                  />
                )}
              </TableCell>
              {/* 노트북 폭에서도 판정 버튼이 보이게 네 칸을 좁게 둔다. */}
              <LongCell text={productLabel(row.product)} />
              <LongCell text={row.warehouse?.warehouseName} maxWidth={160} />
              <LongCell
                text={`${row.location?.locationCode} ${row.location?.locationName}`}
                maxWidth={200}
              />
              <LongCell
                text={ownerLabel(row.ownerType, row.ownerPartner?.partnerName)}
                maxWidth={160}
              />
              <TableCell align="right">{formatQuantity(row.quantity)}</TableCell>
              <TableCell>
                <Can need="STOCK_OPERATE">
                  <Button
                    size="small"
                    aria-label={`${name} 판정`}
                    disabled={stale}
                    onClick={() => setDialog((d) => ({ target: row, open: true, key: d.key + 1 }))}
                  >
                    판정
                  </Button>
                </Can>
              </TableCell>
            </TableRow>
          );
        })}
      </ListTable>
      {/* 두 대화상자는 형제라 key가 겹치면 React가 둘을 섞어 닫히지 않는다. */}
      {dialog.target && (
        <InspectionDialog
          key={`one-${dialog.key}`}
          open={dialog.open}
          from={from}
          stock={dialog.target}
          onClose={(unsure) => {
            closeDialog();
            if (unsure) setUnsureAt(markUnsure());
          }}
          onDone={closeDialog}
        />
      )}
      {batch.key > 0 && (
        <BatchInspectionDialog
          key={`batch-${batch.key}`}
          open={batch.open}
          from={from}
          rows={batch.rows}
          onClose={(unsure) => {
            setBatch((b) => ({ ...b, open: false }));
            if (unsure) setUnsureAt(markUnsure());
          }}
          onDone={() => {
            setBatch((b) => ({ ...b, open: false }));
            setPicked(new Set());
          }}
        />
      )}
    </Box>
  );
}

/**
 * 태블릿 폭(왼쪽 메뉴를 뺀 본문이 표보다 좁다)에서는 판정 칸을 오른쪽에 붙여 둔다. 터치 기기는 스크롤 막대가 안 보여
 * 옆으로 밀어야 버튼이 나온다는 것을 알 수 없다. 표가 다 들어가는 넓은 화면은 그대로 둔다.
 */
const stickyAction = (theme: Theme) => ({
  [theme.breakpoints.down("lg")]: {
    "& thead th:last-of-type, & tbody td:last-of-type:not([colspan])": {
      position: "sticky",
      right: 0,
      backgroundColor: theme.palette.background.paper,
      boxShadow: `inset 1px 0 0 ${theme.palette.divider}`,
    },
    "& tbody td:last-of-type:not([colspan])": { zIndex: 1 },
  },
});

/** 재고 줄 하나: 제품 × 위치 × 소유. */
const stockKey = (row: StockBalance) =>
  `${row.product?.id}-${row.location?.id}-${row.ownerType}-${row.ownerPartner?.id}`;

/**
 * 판정 대화상자. 재고 줄(stock)의 from 상태를 판정한다. correcting이 있으면 그 검수 판정의 정정이다(원래
 * 판정 값으로 채우고 정정 사유를 받는다. 재고 수량 검사는 서버가 원래 판정을 되돌린 뒤 한다).
 */
export function InspectionDialog({
  open,
  correcting,
  onClose,
  onDone,
  ...target
}: {
  open: boolean;
  /** unsure: 오류로 끝난 채 닫아 판정이 반영됐는지 모른다. */
  onClose: (unsure: boolean) => void;
  onDone: (transactionId: string) => void;
} & (
  { from: From; stock: StockBalance; correcting?: undefined } | { correcting: StockTransaction }
)) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const prefill = correcting ? inspectionPrefill(correcting) : null;
  const from = (prefill?.from ?? ("from" in target ? target.from : "INSPECTION")) as From;
  const stock = prefill?.stock ?? ("stock" in target ? target.stock : ({} as StockBalance));
  const correction = useCorrectionReason(correcting);
  // 시리얼 관리 여부는 재고 줄에 없어 제품 상세에서 읽는다.
  const product = useProduct(stock.product?.id ?? "");
  const serial = product.data?.serialManaged === true;
  const lookingUp = useSerialLookupBusy();
  // 연 때의 값. 이것과 다르면 넣은 것이 있다고 보고 Esc로 닫지 않는다.
  const [initial] = useState(() => ({
    businessDate: correcting?.businessDate ?? today(),
    to: prefill?.to ?? TARGETS[from][0]!,
    // 검수 대기는 그 줄 수량 전체로 연다(대개 한 번에 모두 판정한다). 정상 → 불량은 고장 난 몇 개만 바꾸므로 1로 연다.
    quantity: String(
      prefill?.quantity ?? (from === "INSPECTION" ? stock.quantity : undefined) ?? 1,
    ),
    equipment: prefill?.equipment ?? [],
    reason: prefill?.reason ?? "",
  }));
  const [businessDate, setBusinessDate] = useState(initial.businessDate);
  const [to, setTo] = useState<StockCondition>(initial.to);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [equipment, setEquipment] = useState<Equipment[]>(initial.equipment);
  const [reason, setReason] = useState(initial.reason);
  const [checked, setChecked] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const equipmentIds = (list: Equipment[]) =>
    list
      .map((e) => e.id)
      .sort()
      .join(",");
  const dirty =
    correction.reason !== "" ||
    businessDate !== initial.businessDate ||
    to !== initial.to ||
    (!serial && quantity !== initial.quantity) ||
    equipmentIds(equipment) !== equipmentIds(initial.equipment) ||
    reason !== initial.reason;

  const count = serial ? equipment.length : Number(quantity);
  const quantityError = serial
    ? equipment.length === 0 && "판정할 장비를 골라 주세요"
    : (quantityProblem(quantity) ??
      (stock.quantity !== undefined &&
        count > stock.quantity &&
        `재고(${formatQuantity(stock.quantity)})보다 많습니다`));
  const dateError = !businessDate && "처리 날짜를 넣어 주세요";
  const reasonError =
    from === "AVAILABLE" && !reason.trim() && "불량으로 바꾸는 사유를 넣어 주세요";

  const judge = useMutation({
    /** 보낸 수량과 판정. 기다리는 동안 폼을 고쳐도 알림이 보낸 것을 말한다. */
    mutationFn: async (sent: { count: number; to: StockCondition }) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate,
        lines: [
          {
            productId: stock.product!.id!,
            locationId: stock.location!.id!,
            ownerType: stock.ownerType,
            ownerPartnerId: stock.ownerPartner?.id,
            fromCondition: from,
            toCondition: sent.to,
            quantity: sent.count,
            equipmentIds: serial ? equipment.map((e) => e.id!) : undefined,
            reason: reason.trim() || undefined,
          },
        ],
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/inventory/inspection-result/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        return result?.correction;
      }
      return unwrap(await api.POST("/api/v1/inventory/inspection-result", { params, body }));
    },
    onSuccess: async (transaction, sent) => {
      idempotency.renew();
      await reread();
      const id = transaction?.id ?? "";
      notify(
        correcting
          ? { message: "검수 판정을 정정했습니다" }
          : {
              message: `${stock.product?.itemCode} ${formatQuantity(sent.count)}개를 ${conditionLabel(sent.to)}으로 판정했습니다`,
              action: {
                label: "처리 보기",
                onClick: () => void navigate(`${TRANSACTIONS_PATH}/${id}`),
              },
            },
      );
      onDone(id);
    },
    onError: (error) => {
      // 대화상자를 닫지 않고 화면을 나갈 수도 있다.
      markUnsure();
      idempotency.afterError(error);
    },
  });

  function reread() {
    return correcting ? afterReversal(queryClient) : afterStockMove(queryClient);
  }

  function close() {
    onClose(judge.isError);
    // 오류로 끝났어도 반영됐을 수 있다.
    if (judge.isError) void reread();
  }

  function submit() {
    setChecked(true);
    const ok = correction.check();
    if (ok && !dateError && !quantityError && !reasonError) judge.mutate({ count, to });
    // 오류가 칸에 그려진 다음에 찾는다.
    else setTimeout(() => content.current && focusInvalid(content.current));
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty, pending: judge.isPending })}
      aria-labelledby="inspection-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="inspection-title">
        {productLabel(stock.product)} · {stock.location?.locationCode}
      </DialogTitle>
      <DialogContent ref={content}>
        {product.isPending && <CircularProgress />}
        {product.isError && <Alert severity="error">{errorMessage(product.error)}</Alert>}
        {product.data && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            {judge.isError && (
              <WorkError
                error={judge.error}
                fieldLabel={sentLineLabel(
                  [productLabel(stock.product)],
                  correcting ? { reason: "정정 사유" } : undefined,
                )}
              />
            )}
            {correcting ? (
              <Typography>
                원래 판정: {conditionLabel(from)} → {conditionLabel(prefill?.to)}{" "}
                {formatQuantity(prefill?.quantity)}개
              </Typography>
            ) : (
              <Typography>
                {conditionLabel(from)} {formatQuantity(stock.quantity)}개
              </Typography>
            )}
            {correction.field}
            <BusinessDateField
              required
              value={businessDate}
              onChange={setBusinessDate}
              error={checked && !!dateError}
              helperText={checked && dateError ? dateError : undefined}
            />
            <FormControl>
              <InputLabel id="to-condition">판정</InputLabel>
              <Select
                labelId="to-condition"
                label="판정"
                value={to}
                onChange={(e) => setTo(e.target.value as StockCondition)}
              >
                {TARGETS[from].map((c) => (
                  <MenuItem key={c} value={c}>
                    {conditionLabel(c)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {serial ? (
              <Box>
                <EquipmentPicker
                  label="판정할 장비"
                  required
                  original={prefill?.equipment}
                  productId={stock.product?.id}
                  locationId={stock.location?.id}
                  stockCondition={from}
                  value={equipment}
                  onChange={setEquipment}
                  error={checked && !!quantityError}
                  helperText={checked && quantityError ? quantityError : undefined}
                />
                <FormHelperText>{formatQuantity(equipment.length)}대</FormHelperText>
              </Box>
            ) : (
              <NumberField
                label="수량"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                error={checked && !!quantityError}
                helperText={checked && quantityError ? quantityError : undefined}
              />
            )}
            <TextField
              label={from === "AVAILABLE" ? "사유" : "사유 (선택)"}
              required={from === "AVAILABLE"}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={checked && !!reasonError}
              helperText={checked && reasonError ? reasonError : undefined}
            />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={judge.isPending}>
          취소
        </Button>
        <SubmitButton
          type="button"
          busy={judge.isPending || lookingUp}
          disabled={!product.data}
          onClick={submit}
        >
          {correcting ? "정정" : "판정"}
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}

/**
 * 고른 줄 판정. 수량 제품의 재고 줄 여러 개를 한 판정(정상·불량)과 사유로 한 번에 보낸다(API "검수 판정"의 lines 여러 개).
 * 줄마다 판정 수량은 그 줄 수량 전체로 열고 고칠 수 있다.
 */
function BatchInspectionDialog({
  open,
  from,
  rows,
  onClose,
  onDone,
}: {
  open: boolean;
  from: From;
  rows: StockBalance[];
  /** unsure: 오류로 끝난 채 닫아 판정이 반영됐는지 모른다. */
  onClose: (unsure: boolean) => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const [initial] = useState(() => ({
    businessDate: today(),
    to: TARGETS[from][0]!,
    // 검수 대기는 줄 수량 전체, 정상 → 불량은 비워 둔다(줄마다 고장 난 수를 넣는다).
    quantities: rows.map((row) => (from === "INSPECTION" ? String(row.quantity ?? "") : "")),
  }));
  const [businessDate, setBusinessDate] = useState(initial.businessDate);
  const [to, setTo] = useState<StockCondition>(initial.to);
  const [quantities, setQuantities] = useState(initial.quantities);
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const dirty =
    businessDate !== initial.businessDate ||
    to !== initial.to ||
    quantities.some((q, i) => q !== initial.quantities[i]) ||
    reason !== "";

  const problems = rows.map((row, i) => {
    const text = quantities[i] ?? "";
    const problem = quantityProblem(text);
    if (problem) return problem;
    const count = Number(text);
    return row.quantity !== undefined && count > row.quantity
      ? `재고(${formatQuantity(row.quantity)})보다 많습니다`
      : undefined;
  });
  const dateError = !businessDate && "처리 날짜를 넣어 주세요";
  const reasonError =
    from === "AVAILABLE" && !reason.trim() && "불량으로 바꾸는 사유를 넣어 주세요";
  const nameOf = (row: StockBalance) => `${row.product?.itemCode} ${row.location?.locationCode}`;

  const judge = useMutation({
    /** 보낸 줄 수·수량 합과 판정. 기다리는 동안 폼을 고쳐도 알림이 보낸 것을 말한다. */
    mutationFn: async (sent: { total: number; to: StockCondition }) =>
      unwrap(
        await api.POST("/api/v1/inventory/inspection-result", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate,
            lines: rows.map((row, i) => ({
              productId: row.product!.id!,
              locationId: row.location!.id!,
              ownerType: row.ownerType,
              ownerPartnerId: row.ownerPartner?.id,
              fromCondition: from,
              toCondition: sent.to,
              quantity: Number(quantities[i]),
              reason: reason.trim() || undefined,
            })),
          },
        }),
      ),
    onSuccess: async (transaction, sent) => {
      idempotency.renew();
      await afterStockMove(queryClient);
      const id = transaction?.id ?? "";
      notify({
        message: `${formatQuantity(rows.length)}줄 ${formatQuantity(sent.total)}개를 ${conditionLabel(sent.to)}으로 판정했습니다`,
        action: {
          label: "처리 보기",
          onClick: () => void navigate(`${TRANSACTIONS_PATH}/${id}`),
        },
      });
      onDone();
    },
    onError: (error) => {
      markUnsure();
      idempotency.afterError(error);
    },
  });

  function close() {
    onClose(judge.isError);
    // 오류로 끝났어도 반영됐을 수 있다.
    if (judge.isError) void afterStockMove(queryClient);
  }

  function submit() {
    setChecked(true);
    if (!dateError && !reasonError && problems.every((p) => !p)) {
      const total = quantities.reduce((sum, q) => sum + Number(q), 0);
      judge.mutate({ total, to });
    } else setTimeout(() => content.current && focusInvalid(content.current));
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty, pending: judge.isPending })}
      aria-labelledby="batch-inspection-title"
      maxWidth="md"
      fullWidth
    >
      <DialogTitle id="batch-inspection-title">
        고른 줄 판정 ({formatQuantity(rows.length)}줄)
      </DialogTitle>
      <DialogContent ref={content}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {judge.isError && (
            <WorkError error={judge.error} fieldLabel={sentLineLabel(rows.map(nameOf))} />
          )}
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
            <BusinessDateField
              required
              value={businessDate}
              onChange={setBusinessDate}
              error={checked && !!dateError}
              helperText={checked && dateError ? dateError : undefined}
            />
            <FormControl sx={{ minWidth: 160 }}>
              <InputLabel id="batch-to-condition">판정</InputLabel>
              <Select
                labelId="batch-to-condition"
                label="판정"
                value={to}
                onChange={(e) => setTo(e.target.value as StockCondition)}
              >
                {TARGETS[from].map((c) => (
                  <MenuItem key={c} value={c}>
                    {conditionLabel(c)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
          <LineEntryTable
            label="판정할 줄"
            columns={[
              { key: "product", header: "제품", minWidth: 180 },
              { key: "location", header: "위치" },
              { key: "owner", header: "소유" },
              { key: "stock", header: conditionLabel(from), align: "right" },
              { key: "quantity", header: "판정 수량", align: "right" },
            ]}
            lines={rows.map((row, i) => ({
              key: stockKey(row),
              name: nameOf(row),
              cells: {
                product: productLabel(row.product),
                location: row.location?.locationCode,
                owner: ownerLabel(row.ownerType, row.ownerPartner?.partnerName),
                stock: formatQuantity(row.quantity),
                quantity: (
                  <NumberField
                    label="판정 수량"
                    required
                    sx={{ width: 120 }}
                    value={quantities[i]}
                    onChange={(e) =>
                      setQuantities((now) => now.map((q, j) => (j === i ? e.target.value : q)))
                    }
                    error={checked && !!problems[i]}
                    helperText={checked ? problems[i] : undefined}
                  />
                ),
              },
            }))}
          />
          <TextField
            label={from === "AVAILABLE" ? "사유" : "사유 (선택)"}
            required={from === "AVAILABLE"}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={checked && !!reasonError}
            helperText={checked && reasonError ? reasonError : "모든 줄에 같은 사유가 남습니다"}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={judge.isPending}>
          취소
        </Button>
        <SubmitButton type="button" busy={judge.isPending} onClick={submit}>
          판정
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}
