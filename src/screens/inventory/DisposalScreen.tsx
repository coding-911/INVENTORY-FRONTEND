import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterDisposalRequest } from "../../api/invalidation";
import { useConfirm } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine, type LineColumn } from "../common/LineEntryTable";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader } from "../common/PageHeader";
import {
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import type { Location } from "../warehouse/warehouses";
import { STOCK_PATH, TRANSACTIONS_PATH } from "./inventory";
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
import { locationOfEquipment, productOfEquipment, WithPrefillEquipment } from "./RepairScreens";
import { StockLocationPicker } from "./StockLocationPicker";

const lineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    location: z.custom<Location | null>(),
    quantity: z.string(),
    equipment: z.custom<Equipment[]>(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
    if (line.product?.serialManaged) {
      if (line.equipment.length === 0)
        ctx.addIssue({ code: "custom", path: ["equipment"], message: "폐기할 장비를 골라 주세요" });
    } else {
      const message = quantityProblem(line.quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["quantity"], message });
    }
  });

const schema = z
  .object({
    reason: z.string().trim().min(1, "사유를 넣어 주세요"),
    reviewer: z.custom<Approver | null>(),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(lineSchema).min(1),
  })
  .superRefine((form, ctx) => {
    if (!form.reviewer)
      ctx.addIssue({ code: "custom", path: ["reviewer"], message: "승인자를 골라 주세요" });
  });
type Form = z.infer<typeof schema>;
type LineForm = Form["lines"][number];

const EMPTY_LINE: LineForm = { product: null, location: null, quantity: "1", equipment: [] };

function defaults(e: Equipment | undefined): Form {
  const line = e
    ? {
        product: productOfEquipment(e),
        location: locationOfEquipment(e),
        quantity: "1",
        equipment: [e],
      }
    : EMPTY_LINE;
  return { reason: "", reviewer: null, note: "", lines: [line] };
}

/**
 * S-68 폐기 요청 (재고 원장 처리 규칙 5.6, INV-77). 자사 창고의 자사 소유 불량 재고만 폐기한다. 요청하면
 * 처리 묶음이 승인 대기로 생기고 고른 승인자에게 승인 요청이 간다. 재고는 승인해야 줄고(승인한 날로
 * 기록), 반려하면 묶음은 반려로 남는다. 처리 날짜는 받지 않는다. 끝나면 승인 대기 묶음(S-49)으로 간다.
 */
export function DisposalScreen() {
  return <WithPrefillEquipment>{(e) => <DisposalForm equipment={e} />}</WithPrefillEquipment>;
}

function DisposalForm({ equipment }: { equipment: Equipment | undefined }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const cancelTo = useCancelTo(STOCK_PATH);
  const idempotency = useIdempotencyKey();
  const { confirm, dialog } = useConfirm();
  const form = useForm<Form>({ resolver: zodResolver(schema), defaultValues: defaults(equipment) });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const errors = form.formState.errors;
  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty);

  const request = useMutation({
    mutationFn: async (values: Form) =>
      unwrap(
        await api.POST("/api/v1/inventory/disposal", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            reason: values.reason.trim(),
            reviewerId: values.reviewer!.id!,
            note: values.note.trim() || undefined,
            lines: values.lines.map((line) => {
              const serial = line.product?.serialManaged === true;
              return {
                productId: line.product!.id!,
                locationId: line.location!.id!,
                quantity: serial ? line.equipment.length : Number(line.quantity),
                equipmentIds: serial ? line.equipment.map((e) => e.id!) : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async (result) => {
      idempotency.renew();
      await afterDisposalRequest(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${result?.transaction?.id}`, {
        replace: true,
        state: doneState("폐기를 요청했습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="폐기 요청"
        meta="자사 창고의 자사 소유 불량 재고를 폐기해 달라고 승인자에게 요청합니다. 승인한 날에 재고가 줄고 장비는 폐기로 끝납니다."
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="폐기 요청"
        onSubmit={form.handleSubmit((values) => request.mutate(values), onInvalid)}
      >
        {request.isError && (
          <WorkError
            error={request.error}
            fieldLabel={sentLineLabel(
              request.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
            )}
          />
        )}
        <LineEntryTable
          label="폐기할 품목"
          columns={[...COLUMNS, ...removeColumn(lines.fields.length)]}
          lines={lines.fields.map((item, index) => ({
            ...disposalLine(
              form,
              index,
              watched?.[index],
              confirm,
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
          label="사유"
          required
          sx={{ maxWidth: 640 }}
          {...form.register("reason")}
          error={!!errors.reason}
          helperText={errors.reason?.message}
        />
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
        />
        <Controller
          control={form.control}
          name="reviewer"
          render={({ field, fieldState }) => (
            <ApproverPicker
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={request.isPending || lookingUp}>
            폐기 요청
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

type FormApi = UseFormReturn<Form>;
type Confirm = ReturnType<typeof useConfirm>["confirm"];

const COLUMNS: LineColumn[] = [
  { key: "product", header: "제품", minWidth: 200 },
  { key: "location", header: "위치", width: { xs: 220, lg: 320 } },
  { key: "quantity", header: "불량 수량", align: "right", width: QUANTITY_WIDTH, main: true },
];
/** 폐기는 자사 소유 불량 재고만이라 위치마다 그 수를 보인다. */
const OWN = { ownerType: "OWN" } as const;

function disposalLine(
  form: FormApi,
  index: number,
  line: LineForm | undefined,
  confirm: Confirm,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  return {
    key: String(index),
    name,
    cells: {
      product: <ProductCell form={form} index={index} confirm={confirm} />,
      location: <LocationCell form={form} index={index} confirm={confirm} />,
      quantity: <QuantityCell form={form} index={index} />,
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail: line?.product?.serialManaged ? <EquipmentCell form={form} index={index} /> : undefined,
  };
}

/** 제품·위치가 바뀌면 골라 둔 장비는 그 재고에 없으니 비운다. 고른 장비가 있으면 먼저 묻는다. */
function lineChanger(form: FormApi, index: number, confirm: Confirm) {
  return (title: string, from: string | undefined, to: string | undefined, apply: () => void) =>
    askBeforeClear(confirm, {
      title,
      from,
      to,
      clears: clearsEquipment(form.getValues(`lines.${index}.equipment`).length),
      apply: () => {
        apply();
        form.setValue(`lines.${index}.equipment`, []);
      },
    });
}

function ProductCell({ form, index, confirm }: { form: FormApi; index: number; confirm: Confirm }) {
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
            change("제품 바꾸기", productLabel(field.value), productLabel(next), () =>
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

function LocationCell({
  form,
  index,
  confirm,
}: {
  form: FormApi;
  index: number;
  confirm: Confirm;
}) {
  const change = lineChanger(form, index, confirm);
  const product = useWatch({ control: form.control, name: `lines.${index}.product` });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.location`}
      render={({ field, fieldState }) => (
        <StockLocationPicker
          label="위치"
          required
          productId={product?.id}
          stockCondition="DEFECTIVE"
          owner={OWN}
          value={field.value}
          onChange={(next) => {
            if (next?.id === field.value?.id) return;
            change("위치 바꾸기", field.value?.locationCode, next?.locationCode, () =>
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

function QuantityCell({ form, index }: { form: FormApi; index: number }) {
  const [product, location, quantity, equipment] = useWatch({
    control: form.control,
    name: [
      `lines.${index}.product`,
      `lines.${index}.location`,
      `lines.${index}.quantity`,
      `lines.${index}.equipment`,
    ],
  });
  const lines = useWatch({ control: form.control, name: "lines" });
  const serial = !!product?.serialManaged;
  const over = useOverStock({
    productId: serial ? undefined : product?.id,
    stockCondition: "DEFECTIVE",
    owner: OWN,
    locationId: location?.id,
    quantity,
    total: sameStockTotal(
      lines.map((l) => ({
        productId: l.product?.serialManaged ? undefined : l.product?.id,
        locationId: l.location?.id,
        quantity: l.quantity,
      })),
      index,
    ),
  });
  if (serial) return <PickedCount count={equipment.length} />;
  const error = form.formState.errors.lines?.[index]?.quantity;
  return (
    <NumberField
      label="불량 수량"
      unit={product?.unit}
      required
      sx={QUANTITY_FIELD}
      {...form.register(`lines.${index}.quantity`)}
      error={!!error || !!over}
      helperText={error?.message ?? over}
    />
  );
}

function EquipmentCell({ form, index }: { form: FormApi; index: number }) {
  const [product, location] = useWatch({
    control: form.control,
    name: [`lines.${index}.product`, `lines.${index}.location`],
  });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.equipment`}
      render={({ field, fieldState }) => (
        <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
          <EquipmentPicker
            label="폐기할 장비"
            required
            productId={product?.id}
            locationId={location?.id}
            stockCondition="DEFECTIVE"
            value={field.value}
            onChange={field.onChange}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
          <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
            불량 장비만
          </Typography>
        </Stack>
      )}
    />
  );
}
