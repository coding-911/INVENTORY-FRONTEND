import { zodResolver } from "@hookform/resolvers/zod";
import {
  Box,
  Button,
  FormControl,
  FormHelperText,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReversal, afterStockMove } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import {
  BusinessDateField,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { CorrectionHeader, transferPrefill, useCorrectionReason } from "./correction";
import {
  STOCK_CONDITIONS,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { PageHeader } from "../common/PageHeader";

// 자사 창고 위치끼리 옮기므로 수리 중(수리처 위치) 상태는 없다.
const CONDITIONS = STOCK_CONDITIONS.filter((c) => c.value !== "IN_REPAIR");

const lineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    from: z.custom<Location | null>(),
    to: z.custom<Location | null>(),
    stockCondition: z.enum(["AVAILABLE", "INSPECTION", "DEFECTIVE"]),
    quantity: z.string(),
    equipment: z.custom<Equipment[]>(),
    /** 정정하는 옮기기의 원래 장비(고르기 목록에 항상 보인다). */
    original: z.custom<Equipment[]>(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!line.from)
      ctx.addIssue({ code: "custom", path: ["from"], message: "출발 위치를 골라 주세요" });
    if (!line.to)
      ctx.addIssue({ code: "custom", path: ["to"], message: "도착 위치를 골라 주세요" });
    if (line.from && line.to && line.from.id === line.to.id) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "출발 위치와 다른 곳을 골라 주세요" });
    }
    if (line.product?.serialManaged) {
      if (line.equipment.length === 0) {
        ctx.addIssue({ code: "custom", path: ["equipment"], message: "옮길 장비를 골라 주세요" });
      }
    } else {
      const message = quantityProblem(line.quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["quantity"], message });
    }
  });

const transferSchema = z.object({
  businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
  note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
  lines: z.array(lineSchema).min(1),
});
type TransferForm = z.infer<typeof transferSchema>;
type LineForm = TransferForm["lines"][number];

const EMPTY_LINE: LineForm = {
  product: null,
  from: null,
  to: null,
  stockCondition: "AVAILABLE",
  quantity: "1",
  equipment: [],
  original: [],
};

/** 정정이면 원래 처리의 남은 줄로 폼을 채운다. 제품 고르기 값은 제품 상세에서 받는다. */
function defaultsOf(
  correcting: StockTransaction | undefined,
  product: (id: string) => ProductChoice | null,
): TransferForm {
  if (!correcting) return { businessDate: today(), note: "", lines: [EMPTY_LINE] };
  return {
    businessDate: correcting.businessDate ?? today(),
    note: correcting.note ?? "",
    lines: transferPrefill(correcting).map((line) => ({
      product: product(line.productId),
      from: line.from,
      to: line.to,
      stockCondition: line.stockCondition as Exclude<StockCondition, "IN_REPAIR">,
      quantity: String(line.quantity),
      equipment: line.equipment,
      original: line.equipment,
    })),
  };
}

function bodyOf(values: TransferForm) {
  return {
    businessDate: values.businessDate,
    note: values.note.trim() || undefined,
    lines: values.lines.map((line) => {
      const serial = line.product?.serialManaged === true;
      return {
        productId: line.product!.id!,
        fromLocationId: line.from!.id!,
        toLocationId: line.to!.id!,
        stockCondition: line.stockCondition,
        quantity: serial ? line.equipment.length : Number(line.quantity),
        equipmentIds: serial ? line.equipment.map((e) => e.id!) : undefined,
      };
    }),
  };
}

/**
 * S-43 위치 옮기기. 자사 창고 위치끼리 옮긴다(수리처·대여처·고객사 현장은 따로 정한 처리). 시리얼
 * 제품은 옮길 장비를 고르고 수량은 고른 대수다. 끝나면 만든 처리 묶음(S-49)으로 간다. correcting이
 * 있으면 그 옮기기의 정정이다(원래 값으로 채우고 정정 사유를 받는다).
 */
export function TransferScreen({
  correcting,
  product = () => null,
}: {
  correcting?: StockTransaction;
  product?: (id: string) => ProductChoice | null;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const form = useForm<TransferForm>({
    resolver: zodResolver(transferSchema),
    defaultValues: defaultsOf(correcting, product),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty || !!correction.reason);
  const cancelTo = useCancelTo(correcting ? `${TRANSACTIONS_PATH}/${correcting.id}` : STOCK_PATH);

  const transfer = useMutation({
    mutationFn: async (values: TransferForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/inventory/transfer/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...bodyOf(values), reason: correction.reason },
          }),
        );
        return result?.correction;
      }
      return unwrap(await api.POST("/api/v1/inventory/transfer", { params, body: bodyOf(values) }));
    },
    onSuccess: async (transaction) => {
      idempotency.renew();
      await (correcting ? afterReversal(queryClient) : afterStockMove(queryClient));
      notify({ message: correcting ? "위치 옮기기를 정정했습니다" : "재고를 옮겼습니다" });
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      {correcting ? (
        <CorrectionHeader transaction={correcting} title="위치 옮기기" />
      ) : (
        <>
          <PageHeader title="위치 옮기기" />
        </>
      )}
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label={correcting ? "위치 옮기기 정정" : "위치 옮기기"}
        onSubmit={(e) => {
          const ok = correction.check();
          void form.handleSubmit((values) => {
            if (ok) transfer.mutate(values);
            else onInvalid(undefined, e);
          }, onInvalid)(e);
        }}
      >
        {transfer.isError && (
          <WorkError
            error={transfer.error}
            fieldLabel={sentLineLabel(
              transfer.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
              correcting ? { reason: "정정 사유" } : undefined,
            )}
          />
        )}
        {correction.field}
        <Controller
          control={form.control}
          name="businessDate"
          render={({ field, fieldState }) => (
            <BusinessDateField
              required
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        {lines.fields.map((item, index) => (
          <TransferLineFields
            key={item.id}
            form={form}
            index={index}
            onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
          />
        ))}
        <Box>
          <Button onClick={() => lines.append(EMPTY_LINE)}>줄 추가</Button>
        </Box>
        <TextField label="메모" multiline minRows={2} {...form.register("note")} />
        <Stack direction="row" spacing={1}>
          <SubmitButton busy={transfer.isPending || lookingUp}>
            {correcting ? "정정" : "옮기기"}
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

function TransferLineFields({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<TransferForm>;
  index: number;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const product = form.watch(`lines.${index}.product`);
  const from = form.watch(`lines.${index}.from`);
  const condition = form.watch(`lines.${index}.stockCondition`);
  const original = form.watch(`lines.${index}.original`);
  // 제품·출발 위치·상태가 바뀌면 골라 둔 장비(원래 장비도)는 그 재고에 없으니 비운다.
  const clearEquipment = () => {
    form.setValue(`lines.${index}.equipment`, []);
    form.setValue(`lines.${index}.original`, []);
  };

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={`${n}번 줄`}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <Controller
          control={form.control}
          name={`lines.${index}.product`}
          render={({ field, fieldState }) => (
            <ProductPicker
              required
              value={field.value}
              onChange={(next) => {
                if (next?.id === field.value?.id) return;
                field.onChange(next);
                clearEquipment();
              }}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={form.control}
          name={`lines.${index}.from`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="출발 위치"
              required
              types={["INTERNAL"]}
              value={field.value}
              onChange={(next) => {
                if (next?.id === field.value?.id) return;
                field.onChange(next);
                clearEquipment();
              }}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={form.control}
          name={`lines.${index}.to`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="도착 위치"
              required
              types={["INTERNAL"]}
              value={field.value}
              onChange={field.onChange}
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
                onChange={(e) => {
                  field.onChange(e.target.value);
                  clearEquipment();
                }}
              >
                {CONDITIONS.map((c) => (
                  <MenuItem key={c.value} value={c.value}>
                    {c.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
        />
        {product?.serialManaged ? (
          <Controller
            control={form.control}
            name={`lines.${index}.equipment`}
            render={({ field, fieldState }) => (
              <Box>
                <EquipmentPicker
                  label="옮길 장비"
                  required
                  original={original}
                  productId={product.id}
                  locationId={from?.id}
                  stockCondition={condition}
                  value={field.value}
                  onChange={field.onChange}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
                <FormHelperText>{formatQuantity(field.value.length)}대</FormHelperText>
              </Box>
            )}
          />
        ) : (
          <NumberField
            label="수량"
            required
            sx={{ width: 110 }}
            {...form.register(`lines.${index}.quantity`)}
            error={!!form.formState.errors.lines?.[index]?.quantity}
            helperText={form.formState.errors.lines?.[index]?.quantity?.message}
          />
        )}
        {onRemove && (
          <IconButton aria-label={`${n}번 줄 빼기`} onClick={onRemove}>
            ✕
          </IconButton>
        )}
      </Stack>
    </Paper>
  );
}
