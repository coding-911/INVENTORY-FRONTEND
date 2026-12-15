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
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterReversal, afterStockMove } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, pageOf } from "../common/lists";
import { BusinessDateField, today, useIdempotencyKey, WorkError } from "../common/work";
import { EquipmentPicker } from "../equipment/EquipmentPicker";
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
import { FilterBar, ListTable } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { useWarehouseOptions } from "../warehouse/warehouses";
import { dialogClose } from "../common/dialog";

/** 판정할 수 있는 방향 (재고 원장 처리 규칙 5.2): 검수 대기 → 정상·불량, 정상 → 불량(사유 필수). */
const TARGETS: Record<"INSPECTION" | "AVAILABLE", StockCondition[]> = {
  INSPECTION: ["AVAILABLE", "DEFECTIVE"],
  AVAILABLE: ["DEFECTIVE"],
};
type From = keyof typeof TARGETS;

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
  const warehouses = useWarehouseOptions();
  const [keyword, setKeyword] = useState(keywordParam);
  const [target, setTarget] = useState<StockBalance | null>(null);
  const [open, setOpen] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);

  const update = (changes: Record<string, string | undefined>, keepPage = false) =>
    setSearch(nextSearch(search, changes, keepPage), { replace: true });
  const filtered = !!keywordParam || !!warehouseId;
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
                update({ keyword: undefined, warehouseId: undefined });
              }
            : undefined
        }
      >
        <TextField
          label="Item Code·제품명"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <FormControl sx={{ minWidth: 160 }}>
          <InputLabel id="inspection-warehouse">창고</InputLabel>
          <Select
            labelId="inspection-warehouse"
            label="창고"
            value={warehouseId ?? ""}
            onChange={(e) => update({ warehouseId: e.target.value || undefined })}
          >
            <MenuItem value="">전체</MenuItem>
            {warehouses.data?.map((w) => (
              <MenuItem key={w.id} value={w.id}>
                {w.warehouseName}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </FilterBar>
      {doneId && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setDoneId(null)}>
          판정했습니다. <Link to={`${TRANSACTIONS_PATH}/${doneId}`}>처리 보기</Link>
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
              <TableCell>{productLabel(row.product)}</TableCell>
              <TableCell>{row.warehouse?.warehouseName}</TableCell>
              <TableCell>
                {row.location?.locationCode} {row.location?.locationName}
              </TableCell>
              <TableCell>{ownerLabel(row.ownerType, row.ownerPartner?.partnerName)}</TableCell>
              <TableCell align="right">{row.quantity}</TableCell>
              <TableCell>
                <Can need="STOCK_OPERATE">
                  <Button
                    size="small"
                    aria-label={`${name} 판정`}
                    onClick={() => {
                      setTarget(row);
                      setOpen(true);
                    }}
                  >
                    판정
                  </Button>
                </Can>
              </TableCell>
            </TableRow>
          );
        })}
      </ListTable>
      {target && (
        <InspectionDialog
          key={`${target.product?.id}-${target.location?.id}-${target.ownerType}`}
          open={open}
          from={from}
          stock={target}
          onClose={() => setOpen(false)}
          onDone={(id) => {
            setOpen(false);
            setDoneId(id);
          }}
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
  onClose: () => void;
  onDone: (transactionId: string) => void;
} & (
  { from: From; stock: StockBalance; correcting?: undefined } | { correcting: StockTransaction }
)) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const prefill = correcting ? inspectionPrefill(correcting) : null;
  const from = (prefill?.from ?? ("from" in target ? target.from : "INSPECTION")) as From;
  const stock = prefill?.stock ?? ("stock" in target ? target.stock : ({} as StockBalance));
  const correction = useCorrectionReason(correcting);
  // 시리얼 관리 여부는 재고 줄에 없어 제품 상세에서 읽는다.
  const product = useProduct(stock.product?.id ?? "");
  const serial = product.data?.serialManaged === true;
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
    : !/^[1-9]\d*$/.test(quantity)
      ? "1 이상의 수량을 넣어 주세요"
      : stock.quantity !== undefined &&
        count > stock.quantity &&
        `재고(${stock.quantity})보다 많습니다`;
  const reasonError =
    from === "AVAILABLE" && !reason.trim() && "불량으로 바꾸는 사유를 넣어 주세요";

  const judge = useMutation({
    mutationFn: async () => {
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
            toCondition: to,
            quantity: count,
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
    onSuccess: async (transaction) => {
      idempotency.renew();
      await (correcting ? afterReversal(queryClient) : afterStockMove(queryClient));
      onDone(transaction?.id ?? "");
    },
    onError: idempotency.afterError,
  });

  function submit() {
    setChecked(true);
    const ok = correction.check();
    if (ok && !quantityError && !reasonError) judge.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty, pending: judge.isPending })}
      aria-labelledby="inspection-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="inspection-title">
        {productLabel(stock.product)} · {stock.location?.locationCode}
      </DialogTitle>
      <DialogContent>
        {product.isPending && <CircularProgress />}
        {product.isError && <Alert severity="error">{errorMessage(product.error)}</Alert>}
        {product.data && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            {judge.isError && <WorkError error={judge.error} />}
            {correcting ? (
              <Typography>
                원래 판정: {conditionLabel(from)} → {conditionLabel(prefill?.to)}{" "}
                {prefill?.quantity}개
              </Typography>
            ) : (
              <Typography>
                {conditionLabel(from)} {stock.quantity}개
              </Typography>
            )}
            {correction.field}
            <BusinessDateField value={businessDate} onChange={setBusinessDate} />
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
                  original={prefill?.equipment}
                  productId={stock.product?.id}
                  locationId={stock.location?.id}
                  stockCondition={from}
                  value={equipment}
                  onChange={setEquipment}
                  error={checked && !!quantityError}
                  helperText={checked && quantityError ? quantityError : undefined}
                />
                <FormHelperText>{equipment.length}대</FormHelperText>
              </Box>
            ) : (
              <TextField
                label="수량"
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                slotProps={{ htmlInput: { min: 1, max: stock.quantity } }}
                error={checked && !!quantityError}
                helperText={checked && quantityError ? quantityError : undefined}
              />
            )}
            <TextField
              label={from === "AVAILABLE" ? "사유" : "사유 (선택)"}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={checked && !!reasonError}
              helperText={checked && reasonError ? reasonError : undefined}
            />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>취소</Button>
        <Button variant="contained" disabled={!product.data || judge.isPending} onClick={submit}>
          {correcting ? "정정" : "판정"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
