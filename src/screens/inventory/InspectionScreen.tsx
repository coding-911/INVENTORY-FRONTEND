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
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterReversal, afterStockMove } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { DEFAULT_PAGE_SIZE, nextSearch, PAGE_SIZES, pageOf } from "../common/lists";
import { BusinessDateField, today, useIdempotencyKey, WorkError } from "../common/work";
import { EquipmentPicker } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { productLabel } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { inspectionPrefill, useCorrectionReason } from "./correction";
import {
  conditionLabel,
  ownerLabel,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  useStockList,
  type StockBalance,
  type StockCondition,
  type StockTransaction,
} from "./inventory";

/** 판정할 수 있는 방향 (재고 원장 처리 규칙 5.2): 검수 대기 → 정상·불량, 정상 → 불량(사유 필수). */
const TARGETS: Record<"INSPECTION" | "AVAILABLE", StockCondition[]> = {
  INSPECTION: ["AVAILABLE", "DEFECTIVE"],
  AVAILABLE: ["DEFECTIVE"],
};
type From = keyof typeof TARGETS;

/**
 * S-44 검수 판정. 검수 대기 재고를 정상·불량으로 판정한다. 보관 중 고장 난 정상 재고는 사유와 함께
 * 불량으로 바꾼다. 같은 위치에서 상태만 바뀐다. 시리얼 제품은 판정할 장비를 고른다.
 */
export function InspectionScreen() {
  const [search, setSearch] = useSearchParams();
  const from: From = search.get("from") === "AVAILABLE" ? "AVAILABLE" : "INSPECTION";
  const { page, size } = pageOf(search);
  const list = useStockList({ stockCondition: [from], page, size });
  const [target, setTarget] = useState<StockBalance | null>(null);
  const [open, setOpen] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);

  const update = (changes: Record<string, string | undefined>, keepPage = false) =>
    setSearch(nextSearch(search, changes, keepPage), { replace: true });

  return (
    <Box>
      <Button component={Link} to={STOCK_PATH} sx={{ mb: 1 }}>
        ← 재고
      </Button>
      <Typography variant="h5" component="h1" gutterBottom>
        검수 판정
      </Typography>
      <Tabs
        value={from}
        onChange={(_, value: From) => update({ from: value === "INSPECTION" ? undefined : value })}
        sx={{ mb: 2 }}
      >
        <Tab value="INSPECTION" label="검수 대기" />
        <Tab value="AVAILABLE" label="정상 → 불량" />
      </Tabs>
      {doneId && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setDoneId(null)}>
          판정했습니다. <Link to={`${TRANSACTIONS_PATH}/${doneId}`}>처리 보기</Link>
        </Alert>
      )}
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      {list.isFetching && <LinearProgress />}
      <TableContainer>
        <Table size="small" aria-label="판정할 재고" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>제품</TableCell>
              <TableCell>창고</TableCell>
              <TableCell>위치</TableCell>
              <TableCell>소유</TableCell>
              <TableCell align="right">수량</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {list.data?.items?.map((row) => {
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
            {list.data?.items?.length === 0 && (
              <TableRow>
                <TableCell colSpan={6}>{conditionLabel(from)} 재고가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={list.data?.totalCount ?? 0}
        page={page - 1}
        rowsPerPage={size ?? DEFAULT_PAGE_SIZE}
        rowsPerPageOptions={PAGE_SIZES}
        labelRowsPerPage="한 페이지"
        onPageChange={(_, next) => update({ page: String(next + 1) }, true)}
        onRowsPerPageChange={(e) => update({ size: e.target.value })}
      />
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
  const [businessDate, setBusinessDate] = useState(correcting?.businessDate ?? today());
  const [to, setTo] = useState<StockCondition>(prefill?.to ?? TARGETS[from][0]!);
  const [quantity, setQuantity] = useState(String(prefill?.quantity ?? 1));
  const [equipment, setEquipment] = useState<Equipment[]>(prefill?.equipment ?? []);
  const [reason, setReason] = useState(prefill?.reason ?? "");
  const [checked, setChecked] = useState(false);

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
      onClose={onClose}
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
