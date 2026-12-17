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
  Select,
  Stack,
  TableCell,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterReversal, afterStockMove } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { focusInvalid } from "../common/focus";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatQuantity,
  hasFilters,
  nextSearch,
  pageOf,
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
  const list = useStockList({
    stockCondition: [from],
    keyword: keywordParam || undefined,
    warehouseId,
    page,
    size,
  });
  const [keyword, setKeyword] = useState(keywordParam);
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
    setSearch(nextSearch(search, changes, keepPage), { replace: true });
  const filtered = hasFilters(search);
  const rows = list.data?.items ?? [];

  return (
    <Box>
      <PageHeader title="검수 판정" />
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
        onSubmit={() => update({ keyword: keyword.trim() || undefined })}
        onClear={
          filtered
            ? () => {
                setKeyword("");
                setSearch(clearedSearch(search), { replace: true });
              }
            : undefined
        }
      >
        <TextField
          label="Item Code·제품명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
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
      <ListTable
        label="판정할 재고"
        columns={[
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
          return (
            <TableRow
              key={`${row.product?.id}-${row.location?.id}-${row.ownerType}-${row.ownerPartner?.id}`}
            >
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
      {dialog.target && (
        <InspectionDialog
          key={dialog.key}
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
    </Box>
  );
}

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
    quantity: String(prefill?.quantity ?? 1),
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
