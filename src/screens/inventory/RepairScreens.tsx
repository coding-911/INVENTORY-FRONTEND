import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import type { ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterStockMove } from "../../api/invalidation";
import { useConfirm } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine, type LineColumn } from "../common/LineEntryTable";
import { formatQuantity } from "../common/lists";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";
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
import {
  serialLabel,
  useEquipment,
  useEquipmentList,
  type Equipment,
} from "../equipment/equipment";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import {
  conditionLabel,
  REPAIR_TABS,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  REPAIR_IN_PATH,
  useStockList,
  useTransaction,
  type StockTransaction,
} from "./inventory";
import {
  askBeforeClear,
  clearsEquipment,
  PickedCount,
  removeColumn,
  RemoveLineButton,
  FillAllButton,
  fillLineQuantities,
  QUANTITY_FIELD,
  QUANTITY_WIDTH,
} from "../common/lineParts";
import { sameStockTotal, useOverStock } from "./overStock";
import { RepairOutstanding, type OutstandingStock } from "./RepairOutstanding";
import { reversibleLines } from "./ReversalDialog";
import { StockLocationPicker } from "./StockLocationPicker";

// S-66 수리 보내기·받기 (재고 원장 처리 규칙 5.4). 장비 상세(S-46)에서 장비를, 수리 보낸 처리(S-49)에서
// 원래 처리를 주소(?equipment=, ?source=)로 넘겨 채워 연다.

/** 장비 하나 → 그 장비의 제품 고르기 값(시리얼 장비라 시리얼 제품이다). */
export function productOfEquipment(e: Equipment): ProductChoice {
  return {
    id: e.product?.id,
    itemCode: e.product?.itemCode,
    productName: e.product?.productName,
    serialManaged: true,
  };
}

/** 장비의 지금 위치 → 위치 고르기 값(고르기에 필요한 칸만 있다). */
export const locationOfEquipment = (e: Equipment) => (e.currentLocation ?? null) as Location | null;

/** 주소의 equipment=id 장비를 읽어 폼을 채울 값으로 준다(폼을 연 때의 것). 없으면 바로 children(undefined). */
export function WithPrefillEquipment({
  children,
}: {
  children: (equipment: Equipment | undefined) => ReactNode;
}) {
  const [search] = useSearchParams();
  const id = search.get("equipment") ?? "";
  if (!id) return <>{children(undefined)}</>;
  return (
    <PrefillEquipment key={id} id={id}>
      {children}
    </PrefillEquipment>
  );
}

function PrefillEquipment({
  id,
  children,
}: {
  id: string;
  children: (equipment: Equipment | undefined) => ReactNode;
}) {
  const equipment = useEquipment(id);
  const opened = useOpened(id, equipment.data, !equipment.isFetching);
  return (
    <QueryState
      query={equipment}
      opened={!!opened}
      notFound="없는 장비입니다."
      back={{ to: STOCK_PATH, label: "재고" }}
    >
      {() => opened && children(opened)}
    </QueryState>
  );
}

// ── 수리 보내기 ─────────────────────────────────────────────────────────────

const outLineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    from: z.custom<Location | null>(),
    stockCondition: z.enum(["AVAILABLE", "DEFECTIVE"]),
    quantity: z.string(),
    equipment: z.custom<Equipment[]>(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!line.from)
      ctx.addIssue({ code: "custom", path: ["from"], message: "보낼 위치를 골라 주세요" });
    if (line.product?.serialManaged) {
      if (line.equipment.length === 0)
        ctx.addIssue({ code: "custom", path: ["equipment"], message: "보낼 장비를 골라 주세요" });
    } else {
      const message = quantityProblem(line.quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["quantity"], message });
    }
  });

const outSchema = z
  .object({
    businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
    repairLocation: z.custom<Location | null>(),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(outLineSchema).min(1),
  })
  .superRefine((form, ctx) => {
    if (!form.repairLocation)
      ctx.addIssue({ code: "custom", path: ["repairLocation"], message: "수리처를 골라 주세요" });
  });
type OutForm = z.infer<typeof outSchema>;
type OutLine = OutForm["lines"][number];

const EMPTY_OUT_LINE: OutLine = {
  product: null,
  from: null,
  stockCondition: "DEFECTIVE",
  quantity: "1",
  equipment: [],
};

function outDefaults(e: Equipment | undefined): OutForm {
  const line: OutLine = e
    ? {
        product: productOfEquipment(e),
        from: locationOfEquipment(e),
        stockCondition: e.status === "IN_STOCK" ? "AVAILABLE" : "DEFECTIVE",
        quantity: "1",
        equipment: [e],
      }
    : EMPTY_OUT_LINE;
  return { businessDate: today(), repairLocation: null, note: "", lines: [line] };
}

/** 수리 화면 머리의 하는 일 한 줄(탭마다). */
const REPAIR_OUT_PURPOSE =
  "자사 창고의 정상·불량 재고를 수리처로 보냅니다. 보낸 재고는 수리처에서 수리 중이 되고 회사 자산은 그대로입니다. 돌아오면 수리 받기에서 받습니다.";
const REPAIR_IN_PURPOSE =
  "수리처의 수리 중 재고를 자사 창고에 검수 대기로 받습니다. 다른 시리얼로 돌아온 장비는 새 시리얼을 넣고, 새 장비가 원래 장비의 보증을 이어받습니다.";

/**
 * S-66 수리 보내기. 자사 창고의 정상·불량 재고를 수리처(외부 위치, 유형 수리처)에 수리 중으로 옮긴다. 회사
 * 자산은 그대로다. 시리얼 제품은 보낼 장비를 고른다. 끝나면 만든 처리 묶음(S-49)으로 간다.
 */
export function RepairOutScreen() {
  return <WithPrefillEquipment>{(e) => <RepairOutForm equipment={e} />}</WithPrefillEquipment>;
}

function RepairOutForm({ equipment }: { equipment: Equipment | undefined }) {
  const cancelTo = useCancelTo(STOCK_PATH);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const { confirm, dialog } = useConfirm();
  const form = useForm<OutForm>({
    resolver: zodResolver(outSchema),
    defaultValues: outDefaults(equipment),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty);

  const send = useMutation({
    mutationFn: async (values: OutForm) =>
      unwrap(
        await api.POST("/api/v1/inventory/repair-out", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            repairLocationId: values.repairLocation!.id!,
            note: values.note.trim() || undefined,
            lines: values.lines.map((line) => {
              const serial = line.product?.serialManaged === true;
              return {
                productId: line.product!.id!,
                fromLocationId: line.from!.id!,
                stockCondition: line.stockCondition,
                quantity: serial ? line.equipment.length : Number(line.quantity),
                equipmentIds: serial ? line.equipment.map((e) => e.id!) : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async (transaction) => {
      idempotency.renew();
      await afterStockMove(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState("수리 보내기를 처리했습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="수리"
        views={<PageTabs label="수리" tabs={REPAIR_TABS} />}
        meta={REPAIR_OUT_PURPOSE}
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="수리 보내기"
        onSubmit={form.handleSubmit((values) => send.mutate(values), onInvalid)}
      >
        {send.isError && (
          <WorkError
            error={send.error}
            fieldLabel={sentLineLabel(
              send.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
              { repairLocationId: "수리처" },
            )}
          />
        )}
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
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
          <Controller
            control={form.control}
            name="repairLocation"
            render={({ field, fieldState }) => (
              <LocationPicker
                label="수리처"
                required
                types={["REPAIR"]}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
        </Stack>
        <LineEntryTable
          label="수리 보낼 품목"
          columns={[...OUT_COLUMNS, ...removeColumn(lines.fields.length)]}
          lines={lines.fields.map((item, index) => ({
            ...repairOutLine(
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
          <Button onClick={() => lines.append(EMPTY_OUT_LINE)}>줄 추가</Button>
        </Box>
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={send.isPending || lookingUp}>
            수리 보내기
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

type OutApi = UseFormReturn<OutForm>;
type Confirm = ReturnType<typeof useConfirm>["confirm"];

const OUT_COLUMNS: LineColumn[] = [
  { key: "product", header: "제품", minWidth: 200 },
  { key: "condition", header: "상태", width: 130 },
  { key: "from", header: "보낼 위치", width: { xs: 220, lg: 320 } },
  { key: "quantity", header: "수량", align: "right", width: QUANTITY_WIDTH, main: true },
];

/** 수리 보낼 줄. 위치마다 보이는 재고 수가 상태에 따라 달라 상태를 보낼 위치보다 앞에 둔다. */
function repairOutLine(
  form: OutApi,
  index: number,
  line: OutLine | undefined,
  confirm: Confirm,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  return {
    key: String(index),
    name,
    cells: {
      product: <OutProductCell form={form} index={index} confirm={confirm} />,
      condition: <OutConditionCell form={form} index={index} confirm={confirm} />,
      from: <OutFromCell form={form} index={index} confirm={confirm} />,
      quantity: <OutQuantityCell form={form} index={index} />,
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail: line?.product?.serialManaged ? (
      <OutEquipmentCell form={form} index={index} />
    ) : undefined,
  };
}

/** 제품·위치·상태가 바뀌면 골라 둔 장비는 그 재고에 없으니 비운다. 고른 장비가 있으면 먼저 묻는다. */
function outChanger(form: OutApi, index: number, confirm: Confirm) {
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

function OutProductCell({
  form,
  index,
  confirm,
}: {
  form: OutApi;
  index: number;
  confirm: Confirm;
}) {
  const change = outChanger(form, index, confirm);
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

function OutConditionCell({
  form,
  index,
  confirm,
}: {
  form: OutApi;
  index: number;
  confirm: Confirm;
}) {
  const change = outChanger(form, index, confirm);
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.stockCondition`}
      render={({ field }) => (
        <FormControl sx={{ minWidth: 110 }}>
          <InputLabel id={`repair-condition-${index}`}>상태</InputLabel>
          <Select
            labelId={`repair-condition-${index}`}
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
            <MenuItem value="DEFECTIVE">불량</MenuItem>
            <MenuItem value="AVAILABLE">정상</MenuItem>
          </Select>
        </FormControl>
      )}
    />
  );
}

function OutFromCell({ form, index, confirm }: { form: OutApi; index: number; confirm: Confirm }) {
  const change = outChanger(form, index, confirm);
  const [product, condition] = useWatch({
    control: form.control,
    name: [`lines.${index}.product`, `lines.${index}.stockCondition`],
  });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.from`}
      render={({ field, fieldState }) => (
        <StockLocationPicker
          label="보낼 위치"
          required
          productId={product?.id}
          stockCondition={condition}
          value={field.value}
          onChange={(next) => {
            if (next?.id === field.value?.id) return;
            change("보낼 위치 바꾸기", field.value?.locationCode, next?.locationCode, () =>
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

function OutQuantityCell({ form, index }: { form: OutApi; index: number }) {
  const [product, from, condition, quantity, equipment] = useWatch({
    control: form.control,
    name: [
      `lines.${index}.product`,
      `lines.${index}.from`,
      `lines.${index}.stockCondition`,
      `lines.${index}.quantity`,
      `lines.${index}.equipment`,
    ],
  });
  const lines = useWatch({ control: form.control, name: "lines" });
  const serial = !!product?.serialManaged;
  const over = useOverStock({
    productId: serial ? undefined : product?.id,
    stockCondition: condition,
    locationId: from?.id,
    quantity,
    total: sameStockTotal(
      lines.map((l) => ({
        productId: l.product?.serialManaged ? undefined : l.product?.id,
        locationId: l.from?.id,
        stockCondition: l.stockCondition,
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

function OutEquipmentCell({ form, index }: { form: OutApi; index: number }) {
  const [product, from, condition] = useWatch({
    control: form.control,
    name: [`lines.${index}.product`, `lines.${index}.from`, `lines.${index}.stockCondition`],
  });
  return (
    <Controller
      control={form.control}
      name={`lines.${index}.equipment`}
      render={({ field, fieldState }) => (
        <EquipmentPicker
          label="보낼 장비"
          required
          productId={product?.id}
          locationId={from?.id}
          stockCondition={condition}
          value={field.value}
          onChange={field.onChange}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

// ── 수리 받기 ─────────────────────────────────────────────────────────────

const inLineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    quantity: z.string(),
    equipment: z.custom<Equipment[]>(),
    /** 장비 id → 다른 시리얼로 돌아왔을 때 그 시리얼. */
    newSerials: z.custom<Record<string, string>>(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (line.product?.serialManaged) {
      if (line.equipment.length === 0)
        ctx.addIssue({ code: "custom", path: ["equipment"], message: "받을 장비를 골라 주세요" });
    } else {
      const message = quantityProblem(line.quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["quantity"], message });
    }
  });

const inSchema = z
  .object({
    businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
    repairLocation: z.custom<Location | null>(),
    to: z.custom<Location | null>(),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(inLineSchema).min(1),
  })
  .superRefine((form, ctx) => {
    if (!form.repairLocation)
      ctx.addIssue({ code: "custom", path: ["repairLocation"], message: "수리처를 골라 주세요" });
    if (!form.to)
      ctx.addIssue({ code: "custom", path: ["to"], message: "받을 위치를 골라 주세요" });
  });
type InForm = z.infer<typeof inSchema>;
type InLine = InForm["lines"][number];

const EMPTY_IN_LINE: InLine = { product: null, quantity: "1", equipment: [], newSerials: {} };

/**
 * 수리 보낸 처리의 아직 취소되지 않은 들어간 줄(수리처 +)을 받을 줄로 모은다. 시리얼 장비는 장비마다
 * 줄이 있어 제품별로 모은다.
 */
function sourceLines(t: StockTransaction): { repair: Location | null; lines: InLine[] } {
  const arrived = reversibleLines(t).filter((l) => (l.quantityDelta ?? 0) > 0);
  const byProduct = new Map<string, InLine>();
  for (const l of arrived) {
    const id = l.product?.id ?? "";
    const line = byProduct.get(id) ?? {
      product: {
        id,
        itemCode: l.itemCodeSnapshot,
        productName: l.productNameSnapshot,
        serialManaged: !!l.equipment,
      },
      quantity: "0",
      equipment: [],
      newSerials: {},
    };
    line.quantity = String(Number(line.quantity) + (l.quantityDelta ?? 0));
    if (l.equipment) {
      line.equipment = [
        ...line.equipment,
        { id: l.equipment.id, serialNo: l.equipment.serialNo } as Equipment,
      ];
    }
    byProduct.set(id, line);
  }
  return {
    repair: (arrived[0]?.location ?? null) as Location | null,
    lines: [...byProduct.values()],
  };
}

type Remaining = { repair: Location | null; lines: InLine[] };

/** 수리처 한 곳의 재고·장비를 한 번에 읽는 최대 건수(목록 최대 크기). */
const REPAIR_STOCK_SIZE = 200;

/**
 * 수리 보낸 처리 중 지금 그 수리처에 남은 것. 시리얼 장비는 아직 그 수리처에서 수리 중인 장비만, 수량
 * 제품은 보낸 수량과 그 수리처의 수리 중 재고 중 작은 쪽이다. 서버는 수리 받기를 출처별로 세지 않으므로
 * (같은 수리처의 재고에서 받는다) 같은 수리처로 따로 보낸 수량 제품은 구분하지 못한다. 이미 받았거나
 * 취소된 것을 다시 채우지 않기 위한 것이고, 최종 검사는 서버가 한다. 한 번 읽은 뒤에는 다시 읽다 실패해도 앞서 읽은
 * 것으로 센다.
 */
export function useRepairRemaining(t: StockTransaction, enabled = true) {
  const sent = sourceLines(t);
  const repairId = sent.repair?.id ?? "";
  const serial = sent.lines.some((l) => l.product?.serialManaged);
  const counted = sent.lines.some((l) => !l.product?.serialManaged);
  const equipment = useEquipmentList(
    { status: ["IN_REPAIR"], locationId: repairId, size: REPAIR_STOCK_SIZE },
    enabled && !!repairId && serial,
  );
  const stock = useStockList(
    {
      locationId: repairId,
      stockCondition: ["IN_REPAIR"],
      ownerType: "OWN",
      size: REPAIR_STOCK_SIZE,
    },
    enabled && !!repairId && counted,
  );
  const needs = [...(serial ? [equipment] : []), ...(counted ? [stock] : [])];
  const failed = needs.find((q) => q.isError);
  let data: Remaining | undefined;
  if (needs.every((q) => q.data !== undefined)) {
    const inRepair = new Set((equipment.data?.items ?? []).map((e) => e.id));
    const lines: InLine[] = [];
    for (const line of sent.lines) {
      if (line.product?.serialManaged) {
        const left = line.equipment.filter((e) => inRepair.has(e.id));
        if (left.length) lines.push({ ...line, equipment: left, quantity: String(left.length) });
      } else {
        const onHand = (stock.data?.items ?? [])
          .filter((b) => b.product?.id === line.product?.id)
          .reduce((sum, b) => sum + (b.quantity ?? 0), 0);
        const left = Math.min(Number(line.quantity), onHand);
        if (left > 0) lines.push({ ...line, quantity: String(left) });
      }
    }
    data = { repair: sent.repair, lines };
  }
  return {
    isFetching: needs.some((q) => q.isFetching),
    isFetchedAfterMount: needs.every((q) => q.isFetchedAfterMount),
    isError: !!failed,
    error: failed?.error,
    data,
    refetch: () => needs.forEach((q) => void q.refetch()),
  };
}

/** S-49 수리 보낸 처리의 "수리 받기": 그 처리로 보낸 것이 수리처에 남아 있을 때만. */
export function RepairInButton({ transaction }: { transaction: StockTransaction }) {
  const remaining = useRepairRemaining(transaction);
  if (!remaining.data?.lines.length) return null;
  return (
    <Button variant="outlined" component={Link} to={`${REPAIR_IN_PATH}?source=${transaction.id}`}>
      수리 받기
    </Button>
  );
}

function inDefaults(source: Remaining | undefined, e: Equipment | undefined): InForm {
  const base = { businessDate: today(), to: null, note: "" };
  if (source) {
    return {
      ...base,
      repairLocation: source.repair,
      lines: source.lines.length ? source.lines : [EMPTY_IN_LINE],
    };
  }
  if (e) {
    return {
      ...base,
      repairLocation: locationOfEquipment(e),
      lines: [{ product: productOfEquipment(e), quantity: "1", equipment: [e], newSerials: {} }],
    };
  }
  return { ...base, repairLocation: null, lines: [EMPTY_IN_LINE] };
}

/**
 * S-66 수리 받기. 수리처의 수리 중 재고를 자사 창고에 검수 대기로 받는다. 수리처 재고보다 많이 받을 수
 * 없다(STOCK_INSUFFICIENT). 다른 시리얼로 돌아온 장비는 새 시리얼을 넣는다: 새 장비가 들어오고 원래 장비는
 * 교체됨으로 끝나며 보증을 넘겨받는다. 수리 보낸 처리(S-49)에서 열면 그 처리를 출처로 남긴다.
 */
export function RepairInScreen() {
  const [search] = useSearchParams();
  const sourceId = search.get("source") ?? "";
  if (sourceId) return <RepairInFromSource id={sourceId} />;
  return (
    <WithPrefillEquipment>
      {(e) => <RepairInForm source={undefined} equipment={e} />}
    </WithPrefillEquipment>
  );
}

function RepairInFromSource({ id }: { id: string }) {
  const transaction = useTransaction(id);
  return (
    <QueryState
      query={transaction}
      notFound="없는 처리입니다."
      back={{ to: TRANSACTIONS_PATH, label: "처리 이력" }}
    >
      {(t) => <RepairInFromRemaining key={t.id} source={t} transaction={transaction} />}
    </QueryState>
  );
}

function RepairInFromRemaining({
  source,
  transaction,
}: {
  source: StockTransaction;
  /** source를 읽은 조회. */
  transaction: ReturnType<typeof useTransaction>;
}) {
  const remaining = useRepairRemaining(source);
  const left = remaining.data?.lines.length ? remaining.data : undefined;
  // 연 뒤에 다시 읽어 남은 것이 없어졌으면 폼 위에 알리기만 하고 넣던 값은 그대로 둔다.
  const opened = useOpened(source.id ?? "", left, !transaction.isFetching && !remaining.isFetching);
  // 줄마다 보이는 남은 수는 다시 읽은 것이다(연 뒤에 받았거나 취소됐으면 줄어든다).
  const leftByProduct = new Map<string, number>();
  for (const line of remaining.data?.lines ?? []) {
    const id = line.product?.id ?? "";
    leftByProduct.set(id, (leftByProduct.get(id) ?? 0) + Number(line.quantity));
  }
  const back = { to: `${TRANSACTIONS_PATH}/${source.id}`, label: "원래 처리" };
  const notice = (
    <Alert severity="info" sx={{ mb: 2 }}>
      수리 보낸 처리 <Link to={back.to}>{source.transactionNo}</Link>
      {left
        ? "에서 받습니다. 이 처리로 보낸 것 중 수리처에 남은 것을 채웠습니다. 이 처리가 출처로 남습니다."
        : "로 보낸 것 중 수리처에 남은 것이 없습니다(이미 받았거나 취소됨)."}
    </Alert>
  );
  return (
    <QueryState
      query={remaining}
      others={[transaction]}
      opened={!!opened}
      notFound="없는 처리입니다."
      back={back}
    >
      {() =>
        opened ? (
          <RepairInForm
            source={{ transaction: source, remaining: opened, left: leftByProduct }}
            notice={notice}
            equipment={undefined}
          />
        ) : (
          <Box sx={{ maxWidth: 1200 }}>
            <PageHeader
              title="수리"
              views={<PageTabs label="수리" tabs={REPAIR_TABS} />}
              meta={REPAIR_IN_PURPOSE}
            />
            {notice}
          </Box>
        )
      }
    </QueryState>
  );
}

function RepairInForm({
  source,
  notice,
  equipment,
}: {
  /** remaining은 폼을 연 때 채운 것, left는 다시 읽은 제품별 남은 수. */
  source:
    { transaction: StockTransaction; remaining: Remaining; left: Map<string, number> } | undefined;
  /** 폼 위에 보일 안내. */
  notice?: ReactNode;
  equipment: Equipment | undefined;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const cancelTo = useCancelTo(
    source ? `${TRANSACTIONS_PATH}/${source.transaction.id}` : STOCK_PATH,
  );
  const idempotency = useIdempotencyKey();
  const { confirm, dialog } = useConfirm();
  const form = useForm<InForm>({
    resolver: zodResolver(inSchema),
    defaultValues: inDefaults(source?.remaining, equipment),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const repair = useWatch({ control: form.control, name: "repairLocation" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const left = source?.left;
  // 시리얼 줄은 장비를 골라야 하니 건너뛴다.
  const fillRemaining = () =>
    fillLineQuantities(
      form.getValues("lines"),
      (line) =>
        line.product?.id && !line.product.serialManaged ? left?.get(line.product.id) : undefined,
      (_, i, quantity) => form.setValue(`lines.${i}.quantity`, quantity, { shouldDirty: true }),
    );
  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty);

  // "수리처에 나가 있는 것" 표의 체크로 받을 줄을 채우고 뺀다(OP5). 제품을 아직 고르지 않은 빈 줄이 있으면 그 줄을 쓴다.
  const currentLines = () => form.getValues("lines");
  const putLine = (line: InLine) => {
    const empty = currentLines().findIndex((l) => !l.product);
    if (empty >= 0) lines.update(empty, line);
    else lines.append(line);
  };
  const dropLine = (index: number) => {
    if (currentLines().length > 1) lines.remove(index);
    else lines.update(index, EMPTY_IN_LINE);
  };
  const toggleEquipment = (e: Equipment, checked: boolean) => {
    const all = currentLines();
    const index = all.findIndex((l) => l.product?.serialManaged && l.product.id === e.product?.id);
    const line = all[index];
    if (checked) {
      if (!line) {
        putLine({ product: productOfEquipment(e), quantity: "1", equipment: [e], newSerials: {} });
      } else if (!line.equipment.some((x) => x.id === e.id)) {
        form.setValue(`lines.${index}.equipment`, [...line.equipment, e], { shouldDirty: true });
      }
      return;
    }
    if (!line) return;
    const rest = line.equipment.filter((x) => x.id !== e.id);
    if (rest.length === 0) dropLine(index);
    else form.setValue(`lines.${index}.equipment`, rest, { shouldDirty: true });
  };
  const toggleStock = (s: OutstandingStock, checked: boolean) => {
    const index = currentLines().findIndex(
      (l) => l.product && !l.product.serialManaged && l.product.id === s.product.id,
    );
    if (checked && index < 0) {
      putLine({ ...EMPTY_IN_LINE, product: s.product, quantity: String(s.quantity) });
    } else if (!checked && index >= 0) {
      dropLine(index);
    }
  };

  const receive = useMutation({
    mutationFn: async (values: InForm) =>
      unwrap(
        await api.POST("/api/v1/inventory/repair-in", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            repairLocationId: values.repairLocation!.id!,
            toLocationId: values.to!.id!,
            sourceTransactionId: source?.transaction.id,
            note: values.note.trim() || undefined,
            lines: values.lines.map((line) => {
              const serial = line.product?.serialManaged === true;
              return {
                productId: line.product!.id!,
                quantity: serial ? line.equipment.length : Number(line.quantity),
                equipment: serial
                  ? line.equipment.map((e) => ({
                      equipmentId: e.id!,
                      newSerialNo: line.newSerials[e.id!]?.trim() || undefined,
                    }))
                  : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async (transaction) => {
      idempotency.renew();
      await afterStockMove(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState("수리 받기를 처리했습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="수리"
        views={<PageTabs label="수리" tabs={REPAIR_TABS} />}
        meta={REPAIR_IN_PURPOSE}
      />
      {notice}
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="수리 받기"
        onSubmit={form.handleSubmit((values) => receive.mutate(values), onInvalid)}
      >
        {receive.isError && (
          <WorkError
            error={receive.error}
            fieldLabel={sentLineLabel(
              receive.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
              { repairLocationId: "수리처", toLocationId: "받을 위치" },
            )}
          />
        )}
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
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
          <Controller
            control={form.control}
            name="repairLocation"
            render={({ field, fieldState }) => (
              <LocationPicker
                label="수리처"
                required
                types={["REPAIR"]}
                value={field.value}
                onChange={(next) => {
                  if (next?.id === field.value?.id) return;
                  // 다른 수리처의 장비는 고를 수 없으니 비운다. 고른 장비가 있으면 먼저 묻는다.
                  askBeforeClear(confirm, {
                    title: "수리처 바꾸기",
                    from: field.value?.locationCode,
                    to: next?.locationCode,
                    clears: clearsReceived(form.getValues("lines")),
                    apply: () => {
                      field.onChange(next);
                      form.getValues("lines").forEach((_, i) => {
                        form.setValue(`lines.${i}.equipment`, []);
                        form.setValue(`lines.${i}.newSerials`, {});
                      });
                    },
                  });
                }}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
          <Controller
            control={form.control}
            name="to"
            render={({ field, fieldState }) => (
              <LocationPicker
                label="받을 위치"
                required
                types={["INTERNAL"]}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message ?? "검수 대기로 들어옵니다"}
              />
            )}
          />
        </Stack>
        {!source && repair?.id && (
          <RepairOutstanding
            repairLocationId={repair.id}
            isEquipmentChosen={(e) =>
              (watched ?? []).some((l) => l.equipment.some((x) => x.id === e.id))
            }
            isStockChosen={(productId) =>
              (watched ?? []).some(
                (l) => l.product && !l.product.serialManaged && l.product.id === productId,
              )
            }
            onEquipment={toggleEquipment}
            onStock={toggleStock}
          />
        )}
        <LineEntryTable
          label="받을 품목"
          columns={[
            { key: "product", header: "제품", minWidth: 200 },
            ...(left ? [{ key: "remaining", header: "남은 수", align: "right" as const }] : []),
            {
              key: "quantity",
              header: "받을 수량",
              align: "right",
              width: QUANTITY_WIDTH,
              main: true,
            },
            ...removeColumn(lines.fields.length),
          ]}
          actions={
            left &&
            watched?.some((l) => l.product && !l.product.serialManaged) && (
              <FillAllButton label="남은 수 모두 채우기" onClick={fillRemaining} />
            )
          }
          lines={lines.fields.map((item, index) => ({
            ...repairInLine(
              form,
              index,
              watched?.[index],
              repair?.id,
              left,
              confirm,
              lines.fields.length > 1 ? () => lines.remove(index) : undefined,
            ),
            key: item.id,
          }))}
        />
        {dialog}
        <Box>
          <Button onClick={() => lines.append(EMPTY_IN_LINE)}>줄 추가</Button>
        </Box>
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={receive.isPending || lookingUp}>
            수리 받기
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

type InApi = UseFormReturn<InForm>;

/**
 * 받을 줄. 수리 보낸 처리에서 열었으면(?source=) 그 처리로 보낸 것 중 수리처에 남은 수를 받을 수량 옆에 보인다. 남은 수는
 * 다시 읽은 것이다. 같은 수리처에 따로 보낸 것과 구분하지 못해 넘겨도 막지 않고(서버가 수리처 재고로 본다) 알리기만 한다.
 */
function repairInLine(
  form: InApi,
  index: number,
  line: InLine | undefined,
  repairLocationId: string | undefined,
  remaining: Map<string, number> | undefined,
  confirm: Confirm,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  const left = remaining && line?.product?.id ? (remaining.get(line.product.id) ?? 0) : undefined;
  return {
    key: String(index),
    name,
    cells: {
      product: <InProductCell form={form} index={index} confirm={confirm} />,
      remaining: left !== undefined ? formatQuantity(left) : undefined,
      quantity: <InQuantityCell form={form} index={index} remaining={left} />,
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail: line?.product?.serialManaged ? (
      <InEquipmentCell form={form} index={index} repairLocationId={repairLocationId} />
    ) : undefined,
  };
}

/** 받을 줄의 고른 장비와 넣은 새 시리얼. 비우게 되면 먼저 묻는다. */
function clearsReceived(lines: InLine[]) {
  const equipment = lines.reduce((n, l) => n + l.equipment.length, 0);
  const serials = lines.reduce(
    (n, l) => n + Object.values(l.newSerials).filter((s) => s.trim()).length,
    0,
  );
  if (equipment === 0) return undefined;
  return serials > 0
    ? `고른 장비 ${formatQuantity(equipment)}대와 넣은 새 시리얼 ${formatQuantity(serials)}개를 비웁니다`
    : `고른 장비 ${formatQuantity(equipment)}대를 비웁니다`;
}

function InProductCell({ form, index, confirm }: { form: InApi; index: number; confirm: Confirm }) {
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
            askBeforeClear(confirm, {
              title: "제품 바꾸기",
              from: productLabel(field.value),
              to: productLabel(next),
              clears: clearsReceived([form.getValues(`lines.${index}`)]),
              apply: () => {
                field.onChange(next);
                form.setValue(`lines.${index}.equipment`, []);
                form.setValue(`lines.${index}.newSerials`, {});
              },
            });
          }}
          error={!!fieldState.error}
          helperText={fieldState.error?.message}
        />
      )}
    />
  );
}

function InQuantityCell({
  form,
  index,
  remaining,
}: {
  form: InApi;
  index: number;
  remaining: number | undefined;
}) {
  const [product, quantity, equipment] = useWatch({
    control: form.control,
    name: [`lines.${index}.product`, `lines.${index}.quantity`, `lines.${index}.equipment`],
  });
  const serial = !!product?.serialManaged;
  const count = serial ? equipment.length : Number(quantity);
  const over =
    remaining !== undefined && Number.isFinite(count) && count > remaining
      ? `${formatQuantity(count)} / 남은 수 ${formatQuantity(remaining)}`
      : undefined;
  if (serial)
    return (
      <Box>
        <PickedCount count={equipment.length} />
        {over && <FormHelperText error>{over}</FormHelperText>}
      </Box>
    );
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

function InEquipmentCell({
  form,
  index,
  repairLocationId,
}: {
  form: InApi;
  index: number;
  repairLocationId: string | undefined;
}) {
  const [product, equipment, newSerials] = useWatch({
    control: form.control,
    name: [`lines.${index}.product`, `lines.${index}.equipment`, `lines.${index}.newSerials`],
  });
  return (
    <Stack spacing={2}>
      <Controller
        control={form.control}
        name={`lines.${index}.equipment`}
        render={({ field, fieldState }) => (
          <EquipmentPicker
            label="받을 장비"
            required
            productId={product?.id}
            locationId={repairLocationId}
            stockCondition="IN_REPAIR"
            value={field.value}
            onChange={field.onChange}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
        )}
      />
      {equipment.length > 0 && (
        <Box>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            다른 시리얼로 돌아온 장비만 새 시리얼을 넣습니다. 원래 장비는 교체됨으로 끝나고 새
            장비가 보증을 넘겨받습니다.
          </Typography>
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
            {equipment.map((e) => (
              <TextField
                key={e.id}
                size="small"
                label={`${serialLabel(e.serialNo)} 새 시리얼`}
                value={newSerials[e.id!] ?? ""}
                onChange={(ev) =>
                  form.setValue(
                    `lines.${index}.newSerials`,
                    { ...newSerials, [e.id!]: ev.target.value },
                    { shouldDirty: true },
                  )
                }
                slotProps={{ htmlInput: { maxLength: 100 } }}
              />
            ))}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
