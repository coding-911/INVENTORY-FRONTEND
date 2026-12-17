import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterAdjustment } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  BusinessDateField,
  preventEnterSubmit,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { useClosedMonth } from "./closing";
import {
  conditionLabel,
  type LedgerLine,
  ownerLabel,
  signed,
  STOCK_CONDITIONS,
  type StockCondition,
  type StockTransaction,
  TRANSACTIONS_PATH,
  transactionTypeLabel,
  useTransaction,
} from "./inventory";
import { PageHeader } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";

type AdjustmentLine = components["schemas"]["AdjustmentLine"];
type Place = Pick<Location, "id" | "locationCode" | "locationName">;

/** S-83 재고 조정. 처리 상세(S-49)에서 원래 처리를 정해 연다. */
export const adjustmentPath = (id: string) => `${TRANSACTIONS_PATH}/${id}/adjustment`;

const OWN = "OWN";

interface Row {
  key: number;
  /** 원래 처리의 줄을 묶은 것. 제품·위치·상태·소유는 고정이다. */
  fromSource: boolean;
  product: ProductChoice | null;
  location: Place | null;
  stockCondition: StockCondition;
  /** "OWN" 또는 타사 거래처 id. */
  owner: string;
  /** 원래 처리의 수량 합(부호 포함). */
  sourceQuantity?: number;
  tradeLineId?: string;
  /** 발주 처리 수량도 함께 고친다(#62). */
  linkTrade: boolean;
  /** 늘리면 +, 줄이면 −. 비우거나 0이면 보내지 않는다. */
  delta: string;
  /** 시리얼 제품을 줄일 때 뺄 장비. */
  equipment: Equipment[];
  /** 시리얼 제품을 늘릴 때 새 시리얼(줄마다 하나, 모자라면 미확인). */
  serials: string;
}

/** 아직 취소되지 않은 줄. 취소 처리는 그 줄 전부. */
function remainingLines(t: StockTransaction): LedgerLine[] {
  if (t.transactionType === "REVERSAL") return t.lines ?? [];
  const reversed = new Set(t.reversedBy?.map((r) => r.lineNo));
  return (t.lines ?? []).filter((l) => !reversed.has(l.lineNo));
}

/**
 * 원래 처리의 줄을 재고 열쇠(제품·위치·상태·소유)와 발주 품목으로 묶는다. 시리얼 제품은 장비마다 줄이 있어
 * 하나로 모은다. 장비가 걸린 줄이 있으면 시리얼 제품이다.
 */
function sourceRows(t: StockTransaction): Row[] {
  const groups = new Map<string, LedgerLine[]>();
  for (const l of remainingLines(t)) {
    const k = [l.product?.id, l.location?.id, l.stockCondition, l.ownerPartner?.id, l.tradeLineId]
      .map((v) => v ?? "")
      .join("|");
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  return [...groups.values()].map((lines, i) => {
    const first = lines[0]!;
    const own = first.ownerType !== "THIRD_PARTY";
    return {
      key: i,
      fromSource: true,
      product: { ...first.product, serialManaged: lines.some((l) => l.equipment) },
      location: first.location ?? null,
      stockCondition: first.stockCondition as StockCondition,
      owner: own ? OWN : (first.ownerPartner?.id ?? ""),
      sourceQuantity: lines.reduce((sum, l) => sum + (l.quantityDelta ?? 0), 0),
      tradeLineId: first.tradeLineId,
      linkTrade: !!first.tradeLineId && own,
      delta: "",
      equipment: [],
      serials: "",
    };
  });
}

const deltaOf = (row: Row) => (/^[+-]?\d+$/.test(row.delta.trim()) ? Number(row.delta) : NaN);
const changed = (row: Row) => row.delta.trim() !== "" && deltaOf(row) !== 0;

type RowErrors = Partial<
  Record<"delta" | "product" | "location" | "equipment" | "serials", string>
>;

/** 줄의 칸마다 입력 오류. */
function rowErrors(row: Row): RowErrors {
  if (row.fromSource && !changed(row)) return {};
  const errors: RowErrors = {};
  const delta = deltaOf(row);
  if (!changed(row)) errors.delta = "늘리거나 줄일 수량을 넣어 주세요";
  else if (Number.isNaN(delta)) errors.delta = "+2, -1처럼 정수로 넣어 주세요";
  else
    errors.delta = quantityProblem(String(Math.abs(delta)), {
      serial: row.product?.serialManaged,
    });
  if (!row.product) errors.product = "제품을 골라 주세요";
  if (!row.location) errors.location = "위치를 골라 주세요";
  if (row.product?.serialManaged && delta < 0 && row.equipment.length !== -delta)
    errors.equipment = `뺄 장비를 ${formatQuantity(-delta)}대 골라 주세요`;
  if (row.product?.serialManaged && delta > 0)
    errors.serials = serialProblem(serialsOf(row.serials), delta);
  return errors;
}

function toLine(row: Row): AdjustmentLine {
  const delta = deltaOf(row);
  const serials = serialsOf(row.serials);
  return {
    productId: row.product!.id!,
    locationId: row.location!.id!,
    stockCondition: row.stockCondition,
    ownerType: row.owner === OWN ? "OWN" : "THIRD_PARTY",
    ownerPartnerId: row.owner === OWN ? undefined : row.owner,
    quantityDelta: delta,
    tradeLineId: row.linkTrade ? row.tradeLineId : undefined,
    equipmentIds: row.product!.serialManaged && delta < 0 ? row.equipment.map((e) => e.id!) : [],
    serials:
      row.product!.serialManaged && delta > 0
        ? Array.from({ length: delta }, (_, i) => serials[i] ?? "")
        : [],
  };
}

/**
 * S-83 재고 조정 (STOCK_ADJUST, 재고 원장 처리 규칙 #17·#62·#63). 마감된 달의 처리에서 잘못된 것을 이번 달
 * 조정으로 바로잡는다. 마감된 달은 취소·정정할 수 없어서다. 원래 처리의 줄로 채워 두고 고칠 줄에만
 * 늘리거나 줄일 수량을 넣는다. 다른 곳으로 들어갔어야 했으면 줄을 더한다. 발주 품목 줄은 발주 처리 수량도
 * 함께 고친다(자사 재고만). 사유는 오류 수정으로 고정이다.
 */
export function AdjustmentScreen() {
  const { id = "" } = useParams();
  const transaction = useTransaction(id);
  const closing = useClosedMonth(transaction.data?.businessDate);

  const t = transaction.data;
  const settled = !transaction.isFetching && !closing.isFetching;
  // 화면을 열며 한 번 새로 읽었다(실패 포함). 그 뒤 다시 읽는 동안에는 조정할 수 없다는 안내를 내리지 않는다.
  const read = useOpened(id, (!!t && !closing.isPending) || undefined, settled);
  const month = {
    isError: !!closing.error,
    error: closing.error,
    data: t && !closing.isPending && !closing.error ? closing : undefined,
    refetch: closing.refetch,
    isFetching: closing.isFetching,
    isFetchedAfterMount: !!read,
  };
  const adjustable = t?.status === "POSTED" && closing.closed;
  // 연 뒤에 다시 읽어 조정할 수 없게 됐으면 폼 위에 알리기만 하고 넣던 값은 그대로 둔다.
  const source = useOpened(id, adjustable ? t : undefined, settled);

  return (
    <QueryState
      query={transaction}
      others={[month]}
      opened={!!source}
      notFound="없는 처리입니다."
      back={{ to: TRANSACTIONS_PATH, label: "처리 이력" }}
    >
      {() => (
        <>
          {!adjustable && (
            <Box sx={{ mb: 2 }}>
              <Alert severity="info" sx={{ mb: 1 }}>
                마감된 달의 확정된 처리만 재고 조정으로 바로잡습니다. 열린 달의 처리는 처리 상세에서
                취소하거나 정정합니다.
              </Alert>
              <Link to={`${TRANSACTIONS_PATH}/${id}`}>처리 상세로</Link>
            </Box>
          )}
          {source && <AdjustmentForm key={id} source={source} />}
        </>
      )}
    </QueryState>
  );
}

function AdjustmentForm({ source }: { source: StockTransaction }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  // 연 때의 값. 이것과 다르면 넣던 것이 있다.
  const [initial] = useState(() => ({ rows: sourceRows(source), businessDate: today() }));
  const [rows, setRows] = useState<Row[]>(initial.rows);
  const [businessDate, setBusinessDate] = useState(initial.businessDate);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const release = useLeaveGuard(
    reason.trim() !== "" ||
      note.trim() !== "" ||
      businessDate !== initial.businessDate ||
      JSON.stringify(rows) !== JSON.stringify(initial.rows),
  );

  const thirdParties = new Map(
    remainingLines(source)
      .filter((l) => l.ownerType === "THIRD_PARTY" && l.ownerPartner?.id)
      .map((l) => [l.ownerPartner!.id!, l.ownerPartner!.partnerName ?? ""]),
  );
  const errors = rows.map(rowErrors);
  const nothing = !rows.some(changed);
  const reasonError = !reason.trim();
  const dateError = !businessDate;
  const lookingUp = useSerialLookupBusy();

  function update(key: number, change: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }
  function addRow() {
    setRows((rs) => [
      ...rs,
      {
        key: Math.max(-1, ...rs.map((r) => r.key)) + 1,
        fromSource: false,
        product: null,
        location: null,
        stockCondition: "AVAILABLE",
        owner: OWN,
        linkTrade: false,
        delta: "",
        equipment: [],
        serials: "",
      },
    ]);
  }

  const adjust = useMutation({
    /** names는 보낸 줄마다 화면의 이름. 서버의 lines[i] 오류에 붙인다. */
    mutationFn: async ({ lines }: { lines: AdjustmentLine[]; names: string[] }) =>
      unwrap(
        await api.POST("/api/v1/inventory/adjustment", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate,
            sourceTransactionId: source.id!,
            reason: reason.trim(),
            note: note.trim() || undefined,
            lines,
          },
        }),
      ),
    onSuccess: async (created) => {
      idempotency.renew();
      await afterAdjustment(queryClient);
      notify({ message: "재고를 조정했습니다" });
      release();
      void navigate(`${TRANSACTIONS_PATH}/${created.id}`, { replace: true });
    },
    onError: (error) => idempotency.afterError(error),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (
      dateError ||
      reasonError ||
      nothing ||
      errors.some((row) => Object.values(row).some(Boolean))
    ) {
      onInvalid(undefined, event);
      return;
    }
    const sent = rows.flatMap((row, i) =>
      changed(row) ? [{ row, name: `${i + 1}번 줄 (${productLabel(row.product)})` }] : [],
    );
    adjust.mutate({ lines: sent.map((s) => toLine(s.row)), names: sent.map((s) => s.name) });
  }

  return (
    <Box>
      <PageHeader
        back={{ to: `${TRANSACTIONS_PATH}/${source.id}`, label: "처리 상세" }}
        title={`재고 조정 · ${source.transactionNo}`}
        meta={`${transactionTypeLabel(source.transactionType)} (${source.businessDate})의 잘못된 것을 이번 달 조정으로 바로잡습니다. 고칠 줄에만 늘리거나 줄일 수량을 넣습니다(예: +2, -1).`}
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="재고 조정"
        onSubmit={submit}
      >
        {adjust.isError && (
          <WorkError
            error={adjust.error}
            fieldLabel={sentLineLabel(adjust.variables.names, {
              businessDate: "조정 날짜",
              reason: "조정 사유",
            })}
          />
        )}
        {rows.map((row, index) => (
          <AdjustmentRow
            key={row.key}
            index={index}
            row={row}
            errors={checked ? errors[index]! : {}}
            thirdParties={thirdParties}
            onChange={(change) => update(row.key, change)}
            onRemove={
              row.fromSource
                ? undefined
                : () => setRows((rs) => rs.filter((r) => r.key !== row.key))
            }
          />
        ))}
        <Box>
          <Button onClick={addRow}>줄 추가</Button>
        </Box>
        {checked && nothing && <Alert severity="error">고칠 줄에 수량을 넣어 주세요</Alert>}
        <BusinessDateField
          label="조정 날짜"
          required
          value={businessDate}
          onChange={setBusinessDate}
          noDayLimit
          error={checked && dateError}
          helperText={checked && dateError ? "조정 날짜를 넣어 주세요" : "열린 달의 날짜"}
        />
        <TextField
          label="조정 사유"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={checked && reasonError}
          helperText={checked && reasonError ? "조정 사유를 넣어 주세요" : undefined}
          sx={{ maxWidth: 640 }}
        />
        <TextField
          label="메모"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          sx={{ maxWidth: 640 }}
        />
        <Box>
          <SubmitButton busy={adjust.isPending || lookingUp}>조정하기</SubmitButton>
        </Box>
      </Stack>
    </Box>
  );
}

function AdjustmentRow({
  index,
  row,
  errors,
  thirdParties,
  onChange,
  onRemove,
}: {
  index: number;
  row: Row;
  errors: RowErrors;
  thirdParties: Map<string, string>;
  onChange: (change: Partial<Row>) => void;
  onRemove?: () => void;
}) {
  const delta = deltaOf(row);
  const serial = !!row.product?.serialManaged;
  const name = `${index + 1}번 줄`;
  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={name}>
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", alignItems: "center", rowGap: 2 }}>
        <Typography sx={{ minWidth: 48 }}>{name}</Typography>
        {row.fromSource ? (
          <>
            <Typography>{productLabel(row.product)}</Typography>
            <Typography>
              {row.location?.locationCode} {row.location?.locationName}
            </Typography>
            <Typography>{conditionLabel(row.stockCondition)}</Typography>
            <Typography>
              {ownerLabel(row.owner === OWN ? "OWN" : "THIRD_PARTY", thirdParties.get(row.owner))}
            </Typography>
            <Typography color="text.secondary">원래 {signed(row.sourceQuantity)}</Typography>
          </>
        ) : (
          <>
            <ProductPicker
              required
              error={!!errors.product}
              helperText={errors.product}
              value={row.product}
              onChange={(product) => {
                if (product?.id === row.product?.id) return;
                onChange({ product, equipment: [], serials: "" });
              }}
            />
            <LocationPicker
              label="위치"
              required
              error={!!errors.location}
              helperText={errors.location}
              value={row.location as Location | null}
              onChange={(location) => {
                if (location?.id === row.location?.id) return;
                onChange({ location, equipment: [] });
              }}
            />
            <TextField
              select
              label="상태"
              value={row.stockCondition}
              onChange={(e) =>
                onChange({ stockCondition: e.target.value as StockCondition, equipment: [] })
              }
              sx={{ minWidth: 120 }}
            >
              {STOCK_CONDITIONS.map((c) => (
                <MenuItem key={c.value} value={c.value}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>
            {thirdParties.size > 0 && (
              <TextField
                select
                label="소유"
                value={row.owner}
                onChange={(e) => onChange({ owner: e.target.value })}
                sx={{ minWidth: 140 }}
              >
                <MenuItem value={OWN}>자사</MenuItem>
                {[...thirdParties].map(([partnerId, partnerName]) => (
                  <MenuItem key={partnerId} value={partnerId}>
                    타사({partnerName})
                  </MenuItem>
                ))}
              </TextField>
            )}
          </>
        )}
        <NumberField
          label="늘리기·줄이기"
          required={!row.fromSource}
          error={!!errors.delta}
          helperText={errors.delta}
          value={row.delta}
          onChange={(e) => onChange({ delta: e.target.value })}
          placeholder="+2, -1"
          slotProps={{
            htmlInput: {
              "aria-label": `${name} 늘리기·줄이기 수량`,
              // 숫자 자판에는 +, -가 없다.
              inputMode: "text",
            },
          }}
          sx={{ width: 180 }}
        />
        {row.tradeLineId && row.owner === OWN && (
          <FormControlLabel
            label="발주 처리 수량도 고치기"
            control={
              <Checkbox
                checked={row.linkTrade}
                onChange={(e) => onChange({ linkTrade: e.target.checked })}
              />
            }
          />
        )}
        {onRemove && (
          <Button color="error" onClick={onRemove} aria-label={`${name} 빼기`}>
            줄 빼기
          </Button>
        )}
      </Stack>
      {serial && delta < 0 && (
        <Box sx={{ mt: 2 }}>
          <EquipmentPicker
            label="뺄 장비"
            required
            error={!!errors.equipment}
            helperText={errors.equipment}
            productId={row.product?.id}
            locationId={row.location?.id}
            stockCondition={row.stockCondition}
            value={row.equipment}
            onChange={(equipment) => onChange({ equipment })}
          />
        </Box>
      )}
      {serial && delta > 0 && (
        <SerialListField
          label="새 시리얼 (한 줄에 하나)"
          quantity={delta}
          value={row.serials}
          onChange={(serials) => onChange({ serials })}
          sx={{ mt: 2, width: 360 }}
        />
      )}
    </Paper>
  );
}
