import { zodResolver } from "@hookform/resolvers/zod";
import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReversal, afterStockMove } from "../../api/invalidation";
import { useConfirm } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine, type LineColumn } from "../common/LineEntryTable";
import { doneState } from "../common/NextSteps";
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
  conditionLabel,
  ownerLabel,
  STOCK_CONDITIONS,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  useStockList,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { PageHeader } from "../common/PageHeader";
import {
  askBeforeClear,
  clearsEquipment,
  PickedCount,
  removeColumn,
  RemoveLineButton,
  QUANTITY_FIELD,
  QUANTITY_WIDTH,
} from "../common/lineParts";
import { sameStockTotal, useOverStock } from "./overStock";
import { OWN_STOCK, StockLocationPicker, type StockOwner } from "./StockLocationPicker";

// 자사 창고 위치끼리 옮기므로 수리 중(수리처 위치) 상태는 없다.
const CONDITIONS = STOCK_CONDITIONS.filter((c) => c.value !== "IN_REPAIR");

type Owner = NonNullable<ReturnType<typeof transferPrefill>[number]["owner"]>;

const stockOwner = (owner: Owner | null | undefined): StockOwner =>
  owner ? { ownerType: "THIRD_PARTY", ownerPartnerId: owner.id } : OWN_STOCK;

const lineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    /** 타사 소유(차입) 재고면 그 업체, 자사면 null */
    owner: z.custom<Owner | null>(),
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
  owner: null,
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
      owner: line.owner ?? null,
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
        ...(line.owner && stockOwner(line.owner)),
        quantity: serial ? line.equipment.length : Number(line.quantity),
        equipmentIds: serial ? line.equipment.map((e) => e.id!) : undefined,
      };
    }),
  };
}

/**
 * S-43 위치 옮기기. 자사 창고 위치끼리 옮긴다(수리처·대여처·고객사 현장은 따로 정한 처리). 차입 재고는 소유를 골라 옮긴다. 시리얼
 * 제품은 옮길 장비를 고르고 수량은 고른 대수다. 출발 위치는 그 제품·상태의 재고가 있는 곳을 앞에 보인다. 끝나면
 * 만든 처리 묶음(S-49)으로 간다. correcting이 있으면 그 옮기기의 정정이다(원래 값으로 채우고 정정 사유를 받는다).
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
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const { confirm, dialog } = useConfirm();
  const form = useForm<TransferForm>({
    resolver: zodResolver(transferSchema),
    defaultValues: defaultsOf(correcting, product),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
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
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState(correcting ? "위치 옮기기를 정정했습니다" : "재고를 옮겼습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      {correcting ? (
        <CorrectionHeader transaction={correcting} title="위치 옮기기" />
      ) : (
        <PageHeader
          title="위치 옮기기"
          meta="자사 창고 안에서 재고를 다른 위치로 옮깁니다. 상태·소유와 배정은 그대로입니다. 수리처·대여처·고객사로 보내는 것은 그 처리 화면에서 합니다."
        />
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
        <LineEntryTable
          label="옮길 품목"
          columns={[...COLUMNS, ...removeColumn(lines.fields.length)]}
          lines={lines.fields.map((item, index) => ({
            ...transferLine(
              form,
              index,
              watched?.[index],
              confirm,
              !!correcting,
              lines.fields.length > 1 ? () => lines.remove(index) : undefined,
            ),
            key: item.id,
          }))}
        />
        {dialog}
        <Box>
          <Button onClick={() => lines.append(EMPTY_LINE)}>줄 추가</Button>
        </Box>
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={transfer.isPending || lookingUp}>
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

type Form = UseFormReturn<TransferForm>;
type Confirm = ReturnType<typeof useConfirm>["confirm"];

const COLUMNS: LineColumn[] = [
  { key: "product", header: "제품", minWidth: 190 },
  { key: "owner", header: "소유", width: 120 },
  { key: "condition", header: "상태", width: 125 },
  { key: "from", header: "출발 위치", minWidth: 180 },
  { key: "to", header: "도착 위치", minWidth: 180 },
  { key: "quantity", header: "수량", align: "right", width: QUANTITY_WIDTH, main: true },
];

/** 줄 하나. 소유·상태를 출발 위치보다 앞에 둔다: 위치마다 보이는 재고 수가 소유·상태에 따라 다르다. */
function transferLine(
  form: Form,
  index: number,
  line: LineForm | undefined,
  confirm: Confirm,
  correcting: boolean,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  const product = line?.product;
  return {
    key: String(index),
    name,
    cells: {
      product: <ProductCell form={form} index={index} confirm={confirm} />,
      owner: <OwnerCell form={form} index={index} confirm={confirm} />,
      condition: <ConditionCell form={form} index={index} confirm={confirm} />,
      from: <FromCell form={form} index={index} confirm={confirm} />,
      to: <ToCell form={form} index={index} />,
      quantity: <QuantityCell form={form} index={index} correcting={correcting} />,
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail: product?.serialManaged ? <EquipmentCell form={form} index={index} /> : undefined,
  };
}

/** 제품·소유·출발 위치·상태가 바뀌면 골라 둔 장비(정정의 원래 장비도)는 그 재고에 없으니 비운다. 고른 장비가 있으면 먼저 묻는다. */
function lineChanger(form: Form, index: number, confirm: Confirm) {
  return (title: string, from: string | undefined, to: string | undefined, apply: () => void) =>
    askBeforeClear(confirm, {
      title,
      from,
      to,
      clears: clearsEquipment(form.getValues(`lines.${index}.equipment`).length),
      apply: () => {
        apply();
        form.setValue(`lines.${index}.equipment`, []);
        form.setValue(`lines.${index}.original`, []);
      },
    });
}

function ProductCell({ form, index, confirm }: { form: Form; index: number; confirm: Confirm }) {
  const change = lineChanger(form, index, confirm);
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.product`}
      render={({ field, fieldState }) => (
        <ProductPicker
          required
          value={field.value}
          onChange={(next) => {
            if (next?.id === field.value?.id) return;
            change("제품 바꾸기", productLabel(field.value), productLabel(next), () => {
              field.onChange(next);
              form.setValue(`lines.${index}.owner`, null);
            });
          }}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

/** 자사와, 이 제품의 차입 재고가 자사 창고에 있는 업체. 정정은 지금 재고가 없어도 원래 소유를 보인다. */
function OwnerCell({ form, index, confirm }: { form: Form; index: number; confirm: Confirm }) {
  const change = lineChanger(form, index, confirm);
  const product = useWatch({ control: form.control, name: `lines.${index}.product` });
  const stock = useStockList(
    { productId: product?.id, ownerType: "THIRD_PARTY", internalOnly: true, size: 200 },
    !!product?.id,
  );
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.owner`}
      render={({ field }) => {
        const owners = new Map<string, Owner>();
        if (field.value?.id) owners.set(field.value.id, field.value);
        for (const row of (product && stock.data?.items) || []) {
          if (row.ownerType === "THIRD_PARTY" && row.ownerPartner?.id)
            owners.set(row.ownerPartner.id, row.ownerPartner);
        }
        const labelOf = (owner: Owner | null) =>
          ownerLabel(owner ? "THIRD_PARTY" : "OWN", owner?.partnerName);
        return (
          <FormControl fullWidth sx={{ minWidth: 100 }}>
            <InputLabel id={`owner-${index}`}>소유</InputLabel>
            <Select
              labelId={`owner-${index}`}
              label="소유"
              value={field.value?.id ?? "OWN"}
              onChange={(e) => {
                const next = owners.get(e.target.value) ?? null;
                if (next?.id === field.value?.id) return;
                change("소유 바꾸기", labelOf(field.value), labelOf(next), () =>
                  field.onChange(next),
                );
              }}
            >
              <MenuItem value="OWN">자사</MenuItem>
              {[...owners.values()].map((owner) => (
                <MenuItem key={owner.id} value={owner.id}>
                  {labelOf(owner)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        );
      }}
    />
  );
}

function ConditionCell({ form, index, confirm }: { form: Form; index: number; confirm: Confirm }) {
  const change = lineChanger(form, index, confirm);
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.stockCondition`}
      render={({ field }) => (
        <FormControl fullWidth sx={{ minWidth: 100 }}>
          <InputLabel id={`condition-${index}`}>상태</InputLabel>
          <Select
            labelId={`condition-${index}`}
            label="상태"
            value={field.value}
            onChange={(e) => {
              const next = e.target.value;
              if (next === field.value) return;
              change("상태 바꾸기", conditionLabel(field.value), conditionLabel(next), () =>
                field.onChange(next),
              );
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
  );
}

function FromCell({ form, index, confirm }: { form: Form; index: number; confirm: Confirm }) {
  const change = lineChanger(form, index, confirm);
  const product = useWatch({ control: form.control, name: `lines.${index}.product` });
  const condition = useWatch({ control: form.control, name: `lines.${index}.stockCondition` });
  const owner = useWatch({ control: form.control, name: `lines.${index}.owner` });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.from`}
      render={({ field, fieldState }) => (
        <StockLocationPicker
          label="출발 위치"
          required
          productId={product?.id}
          stockCondition={condition}
          owner={stockOwner(owner)}
          value={field.value}
          onChange={(next) => {
            if (next?.id === field.value?.id) return;
            change("출발 위치 바꾸기", field.value?.locationCode, next?.locationCode, () =>
              field.onChange(next),
            );
          }}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

function ToCell({ form, index }: { form: Form; index: number }) {
  return (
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
  );
}

/** 정정은 원래 처리를 되돌린 뒤 옮기므로 지금 출발 위치의 재고와 견주지 않는다. */
function QuantityCell({
  form,
  index,
  correcting,
}: {
  form: Form;
  index: number;
  correcting: boolean;
}) {
  const [product, owner, from, condition, quantity, equipment] = useWatch({
    control: form.control,
    name: [
      `lines.${index}.product`,
      `lines.${index}.owner`,
      `lines.${index}.from`,
      `lines.${index}.stockCondition`,
      `lines.${index}.quantity`,
      `lines.${index}.equipment`,
    ],
  });
  const lines = useWatch({ control: form.control, name: "lines" });
  const serial = !!product?.serialManaged;
  const over = useOverStock({
    productId: serial || correcting ? undefined : product?.id,
    stockCondition: condition,
    owner: stockOwner(owner),
    locationId: from?.id,
    quantity,
    total: sameStockTotal(
      lines.map((l) => ({
        productId: l.product?.serialManaged ? undefined : l.product?.id,
        locationId: l.from?.id,
        stockCondition: l.stockCondition,
        ownerPartnerId: l.owner?.id,
        quantity: l.quantity,
      })),
      index,
    ),
  });
  if (serial) return <PickedCount count={equipment.length} />;
  const error = form.formState.errors.lines?.[index]?.quantity;
  return (
    <NumberField
      label="수량"
      unit={product?.unit}
      required
      sx={QUANTITY_FIELD}
      {...form.register(`lines.${index}.quantity`)}
      error={!!error || !!over}
      helperText={error?.message ?? over}
    />
  );
}

function EquipmentCell({ form, index }: { form: Form; index: number }) {
  const [product, owner, from, condition, original] = useWatch({
    control: form.control,
    name: [
      `lines.${index}.product`,
      `lines.${index}.owner`,
      `lines.${index}.from`,
      `lines.${index}.stockCondition`,
      `lines.${index}.original`,
    ],
  });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.equipment`}
      render={({ field, fieldState }) => (
        <EquipmentPicker
          label="옮길 장비"
          required
          original={original}
          productId={product?.id}
          locationId={from?.id}
          stockCondition={condition}
          owner={stockOwner(owner)}
          value={field.value}
          onChange={field.onChange}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}
