import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReturn } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatQuantityUnit } from "../common/lists";
import { useConfirm } from "../common/ConfirmDialog";
import { LineEntryTable, type EntryLine } from "../common/LineEntryTable";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import {
  BusinessDateField,
  today,
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import type { Equipment } from "../equipment/equipment";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import {
  conditionLabel,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  useTransaction,
  useTransactionList,
  type StockCondition,
  type StockTransaction,
} from "../inventory/inventory";
import { sameStockTotal, useOverStock } from "../inventory/overStock";
import { reversibleLines } from "../inventory/ReversalDialog";
import { useProduct } from "../product/products";
import {
  PURCHASE_SIDE,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { StockLocationPicker } from "../inventory/StockLocationPicker";
import { locationLabel } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { RETURN_TABS, SUPPLIER_RETURN_REASONS, type SupplierReturnReason } from "./returns";
import { PickedCount, QUANTITY_FIELD, QUANTITY_WIDTH } from "../common/lineParts";
import { TOUCH_LINKS } from "../../theme";

// S-65 공급사 반품 (재고 원장 처리 규칙 5.3). 거래 문서 상세(S-33)에서 ?purchase=로, 발주 없이 입고한
// 처리(S-49)에서 ?unplanned=로 출처를 채워 연다. 한 번에 출처 하나에서 돌려보낸다.

const SEARCH_DELAY_MS = 300;

type SourceKind = "PURCHASE" | "UNPLANNED";

/** 돌려보낼 수 있는 품목 하나: 문서 출처면 창고 경유 품목, 발주 없이 입고면 그 입고의 제품. */
interface Candidate {
  key: string;
  tradeLineId?: string;
  productId: string;
  unit?: string;
  /** "C-100 케이블". */
  name: string;
  label: string;
  /** 발주 없이 입고: 들어온 위치·상태(기본값). */
  location?: Location;
}

/** 수리 중인 재고는 돌려보낼 수 없다. */
const RETURNABLE_CONDITIONS = [
  "AVAILABLE",
  "INSPECTION",
  "DEFECTIVE",
] as const satisfies StockCondition[];

const lineSchema = z
  .object({
    candidate: z.string().min(1, "품목을 골라 주세요"),
    location: z.custom<Location | null>(),
    stockCondition: z.enum(RETURNABLE_CONDITIONS),
    quantity: z.string(),
    equipment: z.custom<Equipment[]>(),
    /** 시리얼 제품인지(줄이 제품을 읽어 채운다). */
    serial: z.boolean(),
    /** 보낼 위치를 입고한 위치로 저절로 채웠다(칸 아래에 알린다). */
    filled: z.boolean(),
  })
  .superRefine((line, ctx) => {
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "보낼 위치를 골라 주세요" });
    if (line.serial) {
      if (line.equipment.length === 0)
        ctx.addIssue({ code: "custom", path: ["equipment"], message: "보낼 장비를 골라 주세요" });
      return;
    }
    const problem = quantityProblem(line.quantity);
    if (problem) ctx.addIssue({ code: "custom", path: ["quantity"], message: problem });
  });

const schema = z.object({
  businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
  kind: z.enum(["PURCHASE", "UNPLANNED"]),
  sourceId: z.string().min(1, "출처를 골라 주세요"),
  reasonCode: z.enum(["EXCHANGE_REQUEST", "REFUND"]),
  reason: z
    .string()
    .trim()
    .min(1, "반품 사유를 넣어 주세요")
    .max(500, "500자까지 넣을 수 있습니다"),
  note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
  lines: z.array(lineSchema).min(1),
});
type Form = z.infer<typeof schema>;
type Line = Form["lines"][number];

const emptyLine = (kind: SourceKind): Line => ({
  candidate: "",
  location: null,
  stockCondition: kind === "UNPLANNED" ? "INSPECTION" : "AVAILABLE",
  quantity: "1",
  equipment: [],
  serial: false,
  filled: false,
});

const SOURCE_KINDS: Record<SourceKind, string> = {
  PURCHASE: "발주 문서로 받은 것",
  UNPLANNED: "발주 없이 입고한 것",
};

function documentCandidates(d: TradeDocument | undefined): Candidate[] {
  return (d?.lines ?? [])
    .filter((l) => l.route !== "DIRECT")
    .map((l) => {
      const name = `${l.product?.itemCode ?? ""} ${l.product?.productName ?? ""}`;
      return {
        key: l.id!,
        tradeLineId: l.id!,
        productId: l.product?.id ?? "",
        unit: l.product?.unit,
        name,
        label: `${l.lineNo}번 · ${name} · 입고 ${formatQuantityUnit(l.fulfilledQuantity ?? 0, l.product?.unit)}`,
      };
    });
}

function unplannedCandidates(t: StockTransaction | undefined): Candidate[] {
  const byProduct = new Map<string, Candidate & { quantity: number }>();
  for (const l of t ? reversibleLines(t) : []) {
    if ((l.quantityDelta ?? 0) <= 0 || !l.product?.id) continue;
    const c = byProduct.get(l.product.id) ?? {
      key: l.product.id,
      productId: l.product.id,
      unit: l.product.unit,
      name: `${l.itemCodeSnapshot ?? ""} ${l.productNameSnapshot ?? ""}`,
      label: "",
      location: (l.location ?? undefined) as Location | undefined,
      quantity: 0,
    };
    c.quantity += l.quantityDelta ?? 0;
    c.label = `${c.name} · 입고 ${formatQuantityUnit(c.quantity, c.unit)}`;
    byProduct.set(l.product.id, c);
  }
  return [...byProduct.values()];
}

/**
 * S-65 공급사 반품. 자사 창고의 자사 소유 정상·검수 대기·불량 재고를 공급사로 돌려보낸다. 교환 요청은 발주
 * 처리 수량이 줄어 다시 받을 잔량이 생기고, 반품 환불은 발주 품목 수량이 준다. 발주 없이 입고한 물건은 발주를
 * 바꾸지 않는다. 장비는 공급사 반품으로 끝난다. 끝나면 만든 처리 묶음(S-49)으로 간다.
 */
export function SupplierReturnScreen() {
  const [search] = useSearchParams();
  const purchase = search.get("purchase") ?? "";
  const unplanned = search.get("unplanned") ?? "";
  const kind: SourceKind = unplanned ? "UNPLANNED" : "PURCHASE";
  return (
    <SupplierReturnForm key={purchase || unplanned} kind={kind} sourceId={purchase || unplanned} />
  );
}

function SupplierReturnForm({ kind, sourceId }: { kind: SourceKind; sourceId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const cancelTo = useCancelTo(STOCK_PATH);
  const idempotency = useIdempotencyKey();
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      businessDate: today(),
      kind,
      sourceId,
      reasonCode: "EXCHANGE_REQUEST",
      reason: "",
      note: "",
      lines: [emptyLine(kind)],
    },
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const current = useWatch({ control: form.control, name: "kind" });
  const currentId = useWatch({ control: form.control, name: "sourceId" });
  const document = useTradeDocument(currentId, current === "PURCHASE" && !!currentId);
  const receipt = useTransaction(currentId, current === "UNPLANNED" && !!currentId);
  const candidates =
    current === "PURCHASE" ? documentCandidates(document.data) : unplannedCandidates(receipt.data);
  const supplier =
    current === "PURCHASE"
      ? document.data?.partner?.partnerName
      : receipt.data?.counterpartyPartner?.partnerName;

  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty);

  const { confirm, dialog: confirmDialog } = useConfirm();
  const watchedLines = useWatch({ control: form.control, name: "lines" });

  /** 출처를 바꾸면 줄은 그 출처의 품목이 아니니 비운다. 넣은 줄이 있으면 먼저 묻는다. */
  function changeSource(nextKind: SourceKind, nextId: string, nextName = "") {
    if (nextKind === current && nextId === currentId) return;
    const apply = () => {
      form.setValue("kind", nextKind, { shouldDirty: true });
      form.setValue("sourceId", nextId, {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      });
      form.setValue("lines", [emptyLine(nextKind)], { shouldDirty: true });
    };
    const filled = form.getValues("lines").filter((l) => l.candidate || l.equipment.length);
    if (filled.length === 0) {
      apply();
      return;
    }
    const from =
      (current === "PURCHASE" ? document.data?.documentNo : receipt.data?.transactionNo) ||
      SOURCE_KINDS[current];
    const to = nextKind === current ? nextName : SOURCE_KINDS[nextKind];
    confirm({
      title: "출처 바꾸기",
      message: `${to ? `${from}에서 ${to}(으)로 바꾸면` : `${from}을(를) 지우면`} 넣은 줄 ${filled.length}개를 비웁니다`,
      confirmLabel: "출처 바꾸기",
      onConfirm: apply,
    });
  }

  const send = useMutation({
    mutationFn: async ({ values }: { values: Form; names: string[] }) =>
      unwrap(
        await api.POST("/api/v1/delivery/supplier-return", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            purchaseDocumentId: values.kind === "PURCHASE" ? values.sourceId : undefined,
            unplannedReceiptId: values.kind === "UNPLANNED" ? values.sourceId : undefined,
            reasonCode: values.reasonCode,
            reason: values.reason.trim(),
            note: values.note.trim() || undefined,
            lines: values.lines.map((line) => {
              const c = candidates.find((x) => x.key === line.candidate)!;
              const serial = line.serial;
              return {
                tradeLineId: c.tradeLineId,
                productId: c.tradeLineId ? undefined : c.productId,
                locationId: line.location!.id!,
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
      await afterReturn(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState("공급사에 반품했습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  function submit(values: Form) {
    const names = values.lines.map(
      (line, i) => `${i + 1}번 줄(${candidates.find((c) => c.key === line.candidate)?.name})`,
    );
    send.mutate({ values, names });
  }

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="반품·교체"
        views={<PageTabs label="반품·교체" tabs={RETURN_TABS} />}
        meta="발주로 받은 물건이나 발주 없이 입고한 물건을 교환 요청 또는 반품 환불로 공급사에 돌려보냅니다. 고객사가 돌려준 물건은 고객 반품에서 받습니다."
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="공급사 반품"
        onSubmit={form.handleSubmit(submit, onInvalid)}
      >
        {send.isError && (
          <WorkError
            error={send.error}
            fieldLabel={sentLineLabel(send.variables?.names, {
              purchaseDocumentId: "발주 문서",
              unplannedReceiptId: "발주 없이 입고한 처리",
              reasonCode: "반품 종류",
            })}
          />
        )}
        <RadioGroup
          row
          aria-label="출처"
          value={current}
          onChange={(e) => changeSource(e.target.value as SourceKind, "")}
        >
          <FormControlLabel value="PURCHASE" control={<Radio />} label="발주 문서로 받은 것" />
          <FormControlLabel value="UNPLANNED" control={<Radio />} label="발주 없이 입고한 것" />
        </RadioGroup>
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
          {current === "PURCHASE" ? (
            <PurchaseDocumentPicker
              value={document.data ?? (currentId ? { id: currentId } : null)}
              onChange={(d) => changeSource("PURCHASE", d?.id ?? "", d?.documentNo)}
              error={form.formState.errors.sourceId?.message}
            />
          ) : (
            <UnplannedReceiptPicker
              value={receipt.data ?? (currentId ? { id: currentId } : null)}
              onChange={(t) => changeSource("UNPLANNED", t?.id ?? "", t?.transactionNo)}
              error={form.formState.errors.sourceId?.message}
            />
          )}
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
        </Stack>
        <QueryNotice query={current === "PURCHASE" ? document : receipt} />
        {supplier && (
          <Alert severity="info" sx={TOUCH_LINKS}>
            공급사 {supplier}에 돌려보냅니다.
            {current === "PURCHASE" && document.data && (
              <>
                {" "}
                <Link to={`${TRADE_DOCUMENTS_PATH}/${document.data.id}`}>문서 보기</Link>
              </>
            )}
          </Alert>
        )}
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
          <Controller
            control={form.control}
            name="reasonCode"
            // 두 종류를 견주어 고르게 뜻을 함께 보인다(NE10). 발주가 없으면 문서에 남는 차이가 없어 이름만 보인다.
            render={({ field }) => (
              <FormControl>
                <FormLabel id="supplier-return-reason">반품 종류</FormLabel>
                <RadioGroup
                  aria-labelledby="supplier-return-reason"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as SupplierReturnReason)}
                >
                  {SUPPLIER_RETURN_REASONS.map((r) => (
                    <FormControlLabel
                      key={r.value}
                      value={r.value}
                      control={<Radio size="small" />}
                      label={current === "UNPLANNED" ? r.label : `${r.label} — ${r.help}`}
                    />
                  ))}
                </RadioGroup>
                {current === "UNPLANNED" && (
                  <FormHelperText>발주가 없어 문서는 바뀌지 않습니다</FormHelperText>
                )}
              </FormControl>
            )}
          />
          <TextField
            label="반품 사유"
            required
            sx={{ minWidth: 320, flex: 1 }}
            {...form.register("reason")}
            error={!!form.formState.errors.reason}
            helperText={form.formState.errors.reason?.message}
          />
        </Stack>
        {currentId && (
          <>
            {lines.fields.map((item, index) => (
              <SerialSync key={item.id} form={form} index={index} candidates={candidates} />
            ))}
            <LineEntryTable
              label="돌려보낼 품목"
              columns={LINE_COLUMNS}
              lines={lines.fields.map((item, index) =>
                supplierReturnLine({
                  form,
                  index,
                  key: item.id,
                  line: watchedLines[index] ?? item,
                  candidates,
                  confirm,
                  onRemove: lines.fields.length > 1 ? () => lines.remove(index) : undefined,
                }),
              )}
            />
            <Box>
              <Button onClick={() => lines.append(emptyLine(current))}>줄 추가</Button>
            </Box>
          </>
        )}
        {confirmDialog}
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
          error={!!form.formState.errors.note}
          helperText={form.formState.errors.note?.message}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={send.isPending || lookingUp}>
            공급사에 반품
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

const LINE_COLUMNS = [
  { key: "candidate", header: "품목", minWidth: 200 },
  { key: "condition", header: "상태", width: 140 },
  { key: "location", header: "보낼 위치", width: { xs: 220, lg: 290 } },
  { key: "quantity", header: "수량", align: "right" as const, width: QUANTITY_WIDTH, main: true },
  { key: "remove", header: "" },
];

/** 줄이 고른 품목의 제품을 읽어 시리얼 제품인지 채운다. */
function SerialSync({
  form,
  index,
  candidates,
}: {
  form: UseFormReturn<Form>;
  index: number;
  candidates: Candidate[];
}) {
  const key = useWatch({ control: form.control, name: `lines.${index}.candidate` });
  const candidate = candidates.find((c) => c.key === key);
  const product = useProduct(candidate?.productId ?? "", !!candidate);
  const serial = product.data?.serialManaged === true;
  useEffect(() => {
    form.setValue(`lines.${index}.serial`, serial);
  }, [form, index, serial]);
  return null;
}

type Ask = ReturnType<typeof useConfirm>["confirm"];

function supplierReturnLine({
  form,
  index,
  key,
  line,
  candidates,
  confirm,
  onRemove,
}: {
  form: UseFormReturn<Form>;
  index: number;
  key: string;
  line: Line;
  candidates: Candidate[];
  confirm: Ask;
  onRemove?: () => void;
}): EntryLine {
  const n = index + 1;
  const name = `${n}번 줄`;
  const candidate = candidates.find((c) => c.key === line.candidate);
  const errors = form.formState.errors.lines?.[index];
  const picked = line.equipment.length;
  /** 고른 장비가 지워지는 바꾸기는 먼저 묻는다. 고른 장비가 없으면 바로 바꾼다. */
  const clearing = (what: string, from: string, to: string, apply: () => void) => {
    const change = () => {
      apply();
      form.setValue(`lines.${index}.equipment`, []);
    };
    if (picked === 0) {
      change();
      return;
    }
    confirm({
      title: `${what} 바꾸기`,
      message: `${name}: ${from}에서 ${to}(으)로 바꾸면 고른 장비 ${picked}대를 비웁니다`,
      confirmLabel: `${what} 바꾸기`,
      onConfirm: change,
    });
  };
  const validate = form.formState.isSubmitted;

  return {
    key,
    name,
    cells: {
      candidate: (
        <Controller
          control={form.control}
          name={`lines.${index}.candidate`}
          render={({ field, fieldState }) => (
            <FormControl fullWidth sx={{ minWidth: 200 }} required error={!!fieldState.error}>
              <InputLabel id={`supplier-return-line-${index}`}>품목</InputLabel>
              <Select
                labelId={`supplier-return-line-${index}`}
                label="품목"
                value={field.value}
                onChange={(e) => {
                  const next = candidates.find((c) => c.key === e.target.value);
                  clearing("품목", candidate?.name ?? "빈 칸", next?.name ?? "빈 칸", () => {
                    field.onChange(e.target.value);
                    // 발주 없이 입고한 물건은 들어온 위치로 채우고 칸 아래에 알린다.
                    if (next?.location) {
                      form.setValue(`lines.${index}.location`, next.location, {
                        shouldDirty: true,
                        shouldValidate: validate,
                      });
                      form.setValue(`lines.${index}.filled`, true);
                    }
                  });
                }}
              >
                {candidates.map((c) => (
                  <MenuItem key={c.key} value={c.key}>
                    {c.label}
                  </MenuItem>
                ))}
              </Select>
              <FormHelperText>
                {fieldState.error?.message ?? (candidates.length ? "" : "돌려보낼 품목이 없습니다")}
              </FormHelperText>
            </FormControl>
          )}
        />
      ),
      condition: (
        <Controller
          control={form.control}
          name={`lines.${index}.stockCondition`}
          render={({ field }) => (
            <FormControl sx={{ minWidth: 120 }}>
              <InputLabel id={`supplier-return-condition-${index}`}>상태</InputLabel>
              <Select
                labelId={`supplier-return-condition-${index}`}
                label="상태"
                value={field.value}
                onChange={(e) =>
                  clearing(
                    "상태",
                    conditionLabel(field.value),
                    conditionLabel(e.target.value),
                    () => field.onChange(e.target.value),
                  )
                }
              >
                {RETURNABLE_CONDITIONS.map((c) => (
                  <MenuItem key={c} value={c}>
                    {conditionLabel(c)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
        />
      ),
      location: (
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <StockLocationPicker
              label="보낼 위치"
              required
              productId={candidate?.productId}
              stockCondition={line.stockCondition}
              owner={{ ownerType: "OWN" }}
              value={field.value}
              onChange={(next) => {
                if (next?.id === field.value?.id) return;
                clearing(
                  "위치",
                  locationLabel(field.value) || "빈 칸",
                  locationLabel(next) || "빈 칸",
                  () => {
                    field.onChange(next);
                    form.setValue(`lines.${index}.filled`, false);
                  },
                );
              }}
              error={!!fieldState.error}
              helperText={
                fieldState.error?.message ?? (line.filled ? "입고한 위치로 채웠습니다" : undefined)
              }
            />
          )}
        />
      ),
      quantity: line.serial ? (
        <PickedCount count={picked} />
      ) : (
        <ReturnQuantityField
          form={form}
          index={index}
          candidates={candidates}
          line={line}
          error={errors?.quantity?.message}
        />
      ),
      remove: onRemove ? (
        <IconButton aria-label={`${n}번 줄 빼기`} onClick={onRemove}>
          ✕
        </IconButton>
      ) : (
        false
      ),
    },
    detail: line.serial && (
      <Controller
        control={form.control}
        name={`lines.${index}.equipment`}
        render={({ field, fieldState }) => (
          <EquipmentPicker
            label="보낼 장비"
            required
            productId={candidate?.productId}
            locationId={line.location?.id}
            stockCondition={line.stockCondition}
            value={field.value}
            onChange={field.onChange}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
        )}
      />
    ),
  };
}

/** 수량 칸. 넣은 수가 고른 위치의 그 상태 자사 재고보다 많으면 보내기 전에 칸에 알린다. */
function ReturnQuantityField({
  form,
  index,
  candidates,
  line,
  error,
}: {
  form: UseFormReturn<Form>;
  index: number;
  candidates: Candidate[];
  line: Line;
  error: string | undefined;
}) {
  const lines = useWatch({ control: form.control, name: "lines" });
  const productOf = (l: Line) => candidates.find((c) => c.key === l.candidate)?.productId;
  const over = useOverStock({
    productId: productOf(line),
    stockCondition: line.stockCondition,
    owner: { ownerType: "OWN" },
    locationId: line.location?.id,
    quantity: line.quantity,
    // 발주 품목이 달라도 같은 제품이면 같은 재고에서 나간다.
    total: sameStockTotal(
      lines.map((l) => ({
        productId: l.serial ? undefined : productOf(l),
        locationId: l.location?.id,
        stockCondition: l.stockCondition,
        quantity: l.quantity,
      })),
      index,
    ),
  });
  return (
    <NumberField
      label="수량"
      required
      unit={candidates.find((c) => c.key === line.candidate)?.unit}
      sx={QUANTITY_FIELD}
      {...form.register(`lines.${index}.quantity`)}
      error={!!error || !!over}
      helperText={error ?? over}
    />
  );
}

type DocumentChoice = Pick<TradeDocument, "id" | "documentNo" | "tradeType" | "partner">;

function useKeyword(input: string) {
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  return keyword;
}

const documentLabel = (d: DocumentChoice) =>
  `${d.documentNo ?? ""}${d.partner?.partnerName ? ` · ${d.partner.partnerName}` : ""}`;

/** 확정·완료된 매입·선발주 문서를 문서번호로 찾는다(최근 20개). */
function PurchaseDocumentPicker({
  value,
  onChange,
  error,
}: {
  value: DocumentChoice | null;
  onChange: (value: DocumentChoice | null) => void;
  error?: string;
}) {
  const [input, setInput] = useState("");
  const keyword = useKeyword(input);
  const list = useTradeDocumentList({
    tradeType: PURCHASE_SIDE,
    status: ["CONFIRMED", "COMPLETED"],
    documentNo:
      keyword && keyword !== (value ? documentLabel(value).trim() : "") ? keyword : undefined,
    size: 20,
    sort: ["documentDate,desc"],
  });
  return (
    <Autocomplete<DocumentChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={documentLabel}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {tradeTypeLabel(option.tradeType)} {documentLabel(option)}
        </li>
      )}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(list, "확정·완료된 발주가 없습니다")}
      sx={{ minWidth: 300 }}
      renderInput={(params) => (
        <TextField {...params} label="발주 문서" required error={!!error} helperText={error} />
      )}
    />
  );
}

type ReceiptChoice = Pick<
  StockTransaction,
  "id" | "transactionNo" | "businessDate" | "counterpartyPartner"
>;

const receiptLabel = (t: ReceiptChoice) =>
  `${t.transactionNo ?? ""}${t.counterpartyPartner?.partnerName ? ` · ${t.counterpartyPartner.partnerName}` : ""}`;

/** 발주 없이 입고한 처리를 처리 번호로 찾는다(최근 20개). */
function UnplannedReceiptPicker({
  value,
  onChange,
  error,
}: {
  value: ReceiptChoice | null;
  onChange: (value: ReceiptChoice | null) => void;
  error?: string;
}) {
  const [input, setInput] = useState("");
  const keyword = useKeyword(input);
  const list = useTransactionList({
    transactionType: ["UNPLANNED_RECEIPT"],
    transactionNo: keyword && keyword !== (value ? receiptLabel(value) : "") ? keyword : undefined,
    size: 20,
    sort: ["businessDate,desc"],
  });
  return (
    <Autocomplete<ReceiptChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      filterOptions={(options) => options}
      getOptionLabel={receiptLabel}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {receiptLabel(option)} ({option.businessDate})
        </li>
      )}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(list, "발주 없이 입고한 처리가 없습니다")}
      sx={{ minWidth: 300 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="발주 없이 입고한 처리"
          required
          error={!!error}
          helperText={error}
        />
      )}
    />
  );
}
