import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormHelperText,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useReducer, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterReceipt, afterReversal, productKeys } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine } from "../common/LineEntryTable";
import {
  FillAllButton,
  fillLineQuantities,
  overText,
  QUANTITY_FIELD,
  QUANTITY_WIDTH,
} from "../common/lineParts";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { doneState } from "../common/NextSteps";
import { PermissionHint } from "../common/PermissionHint";
import { NumberField, quantityProblem } from "../common/numbers";
import { quantityMissing, SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  BusinessDateField,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { productLabel } from "../product/ProductPicker";
import {
  PURCHASE_SIDE,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
  type TradeLine,
} from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import {
  CorrectionHeader,
  tradeLinePrefill,
  useCorrectionReason,
  type TradeLinePrefill,
} from "./correction";
import {
  conditionLabel,
  STOCK_CONDITIONS,
  TRANSACTIONS_PATH,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { useAvailable } from "../allocation/allocations";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { BeforeOpeningNotice } from "./BeforeOpeningNotice";
import { ExchangeReplacesField } from "./ExchangeReplacesField";
import { productSwapped, QueryState, ReopenGuard, useOpened } from "../common/QueryState";
import { RECEIPT_TABS } from "../inventory/inventory";
import { PendingDocumentList } from "./PendingDocumentList";
import { DocumentBar, DocumentSummary } from "./DocumentBar";
import { TOUCH_LINKS } from "../../theme";

// 입고는 자사 창고 위치로 하므로 수리 중 상태는 없다. 기본은 검수 대기(API "발주 입고").
const CONDITIONS = STOCK_CONDITIONS.filter((c) => c.value !== "IN_REPAIR");
type ReceiptCondition = Exclude<StockCondition, "IN_REPAIR">;

/** 입고 상태를 고르면 달라지는 것(규칙 #88). 고르는 목록에 이름 아래 한 줄로 보인다. */
const CONDITION_HELP: Record<ReceiptCondition, string> = {
  AVAILABLE: "검수 없이 바로 배정·출고할 수 있습니다",
  INSPECTION: "검수 판정을 거쳐야 배정·출고할 수 있습니다",
  DEFECTIVE: "쓸 수 없는 재고로 들어가고, 이 품목의 예정 배정이 받은 수량만큼 풀립니다",
};

const COLUMNS = [
  { key: "product", header: "제품", minWidth: 200 },
  { key: "ordered", header: "주문", align: "right" as const },
  { key: "remaining", header: "잔량", align: "right" as const },
  {
    key: "quantity",
    header: "받은 수량",
    align: "right" as const,
    width: QUANTITY_WIDTH,
    main: true,
  },
  { key: "location", header: "위치", width: { xs: 200, lg: 250 } },
  { key: "condition", header: "상태" },
];

const lineSchema = z
  .object({
    tradeLineId: z.string(),
    lineNo: z.number(),
    product: z.string(),
    ordered: z.number(),
    remaining: z.number(),
    serialManaged: z.boolean(),
    quantity: z.string(),
    location: z.custom<Location | null>(),
    stockCondition: z.enum(["AVAILABLE", "INSPECTION", "DEFECTIVE"]),
    serials: z.string(),
    replaces: z.array(z.string()),
    closeRemaining: z.boolean(),
    closeReason: z.string(),
  })
  .superRefine((line, ctx) => {
    if (line.quantity.trim() === "") {
      // 이번에 받지 않는 품목
      const missing = line.serialManaged ? quantityMissing(line.serials) : undefined;
      if (missing) ctx.addIssue({ code: "custom", path: ["quantity"], message: missing });
      return;
    }
    const problem = quantityProblem(line.quantity, { serial: line.serialManaged });
    if (problem) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: problem });
      return;
    }
    const quantity = Number(line.quantity);
    if (quantity > line.remaining) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `잔량(${formatQuantity(line.remaining)})보다 많습니다`,
      });
    }
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
    if (line.serialManaged) {
      const message = serialProblem(serialsOf(line.serials), quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["serials"], message });
    }
    if (line.replaces.length > quantity) {
      ctx.addIssue({
        code: "custom",
        path: ["replaces"],
        message: `받는 수량(${formatQuantity(quantity)})보다 많이 골랐습니다`,
      });
    }
    if (line.closeRemaining && quantity < line.remaining && !line.closeReason.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["closeReason"],
        message: "잔량 마감 사유를 넣어 주세요",
      });
    }
  });

const receiptSchema = z
  .object({
    businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
    referenceNo: z.string().max(100, "100자까지 넣을 수 있습니다"),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(lineSchema),
  })
  .refine((v) => v.lines.some((line) => line.quantity.trim() !== ""), {
    path: ["lines"],
    message: "받은 품목의 수량을 하나 이상 넣어 주세요",
  });
type ReceiptForm = z.infer<typeof receiptSchema>;

/** 수량을 넣은 품목만 보낸다. */
const sentLines = (values: ReceiptForm | undefined) =>
  values?.lines.filter((line) => line.quantity.trim() !== "") ?? [];

/**
 * S-41 발주 입고. 확정된 발주서·선발주를 고르고(주소 ?documentId=), 받은 품목마다 수량·위치·상태를
 * 넣는다. 부분 입고가 되고, 시리얼 제품은 한 대씩 시리얼을 넣는다(모르면 비워 미확인). 덜 온 잔량을
 * 더 받지 않기로 했으면 CLOSING 권한자가 사유와 함께 마감한다(권한 매트릭스 4절). 끝나면 만든 처리
 * 묶음(S-49)으로 간다. correcting이 있으면 그 입고의 정정이다(같은 문서, 원래 값으로 채운다).
 */
export function ReceiptScreen({ correcting }: { correcting?: StockTransaction }) {
  const [search] = useSearchParams();
  const documentId = search.get("documentId") ?? "";

  if (correcting) {
    return (
      <Box sx={{ maxWidth: 1200 }}>
        <CorrectionHeader transaction={correcting} title="발주 입고" />
        <ReceiptForDocument documentId={correcting.source?.id ?? ""} correcting={correcting} />
      </Box>
    );
  }
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="입고"
        views={<PageTabs label="입고" tabs={RECEIPT_TABS} />}
        meta="확정된 발주서·선발주에서 받은 물건을 창고에 넣습니다. 발주에 없는 물건이나 발주보다 더 온 것은 발주 없이 입고에서 넣습니다."
      />
      <BeforeOpeningNotice />
      {documentId ? (
        <>
          <DocumentBar documentId={documentId} sales={false} />
          <ReceiptForDocument key={documentId} documentId={documentId} />
        </>
      ) : (
        <PendingDocumentList
          label="입고할 문서"
          tradeType={PURCHASE_SIDE}
          route="WAREHOUSE"
          empty="창고 경유 품목에 잔량이 남은 확정 발주서·선발주가 없습니다."
        />
      )}
    </Box>
  );
}

/** 더 받을 수 있는 수량. 정정은 원래 입고를 취소한 수량만큼 잔량이 돌아온 것으로 본다. */
const receivable = (line: TradeLine | undefined, prefill: Map<string, TradeLinePrefill>) =>
  (line?.remainingQuantity ?? 0) + (prefill.get(line?.id ?? "")?.quantity ?? 0);

function ReceiptForDocument({
  documentId,
  correcting,
}: {
  documentId: string;
  correcting?: StockTransaction;
}) {
  const document = useTradeDocument(documentId);
  const [generation, reopen] = useReducer((n: number) => n + 1, 0);
  const prefill = useMemo(
    () => (correcting ? tradeLinePrefill(correcting) : new Map<string, TradeLinePrefill>()),
    [correcting],
  );
  // 창고 경유이고 잔량이 남은 품목만 입고한다(현장 직납·끝난 품목은 서버가 막는다). 정정은 마감된 품목도 받는다.
  const lines = (document.data?.lines ?? []).filter(
    (line) => line.route === "WAREHOUSE" && receivable(line, prefill) > 0,
  );
  // 시리얼 관리 여부는 문서 품목에 없어 제품 상세에서 읽는다(제품 상세 캐시를 같이 쓴다).
  const products = useQueries({
    queries: [...new Set(lines.map((line) => line.product?.id ?? ""))].map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });

  const doc = document.data;
  const receiving =
    !!doc &&
    doc.tradeType !== "SALES" &&
    (doc.status === "CONFIRMED" || (!!correcting && doc.status === "COMPLETED")) &&
    lines.length > 0;
  const serialManaged = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  // 연 때의 품목을 붙잡는다. 연 뒤에 입고할 품목이 없어졌으면 폼 위에 알리기만 하고, 잔량은 새로 읽은 것을 보인다.
  const entry = useOpened(
    `${documentId}#${generation}`,
    receiving && products.every((p) => p.data !== undefined) ? { lines, serialManaged } : undefined,
    !document.isFetching,
  );

  return (
    <QueryState
      query={document}
      others={products}
      opened={!!entry}
      notFound="없는 거래 문서입니다."
      back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
    >
      {(now) => {
        const title = `${tradeTypeLabel(now.tradeType)} ${now.documentNo ?? "(번호 없음)"}`;
        return (
          <>
            {!receiving && (
              <Alert severity="info" sx={{ mb: 2 }}>
                {title}은(는) 입고할 품목이 없습니다. 확정된 발주서·선발주의 창고 경유 품목 중
                잔량이 남은 것만 입고합니다.
              </Alert>
            )}
            {entry && (
              <ReopenGuard
                key={generation}
                changed={
                  productSwapped(entry.lines, now.lines) && "문서 품목의 제품이 바뀌었습니다."
                }
                onReopen={reopen}
              >
                <ReceiptEntry
                  document={now}
                  lines={entry.lines}
                  serialManaged={(id) => entry.serialManaged.get(id) ?? false}
                  correcting={correcting}
                  prefill={prefill}
                />
              </ReopenGuard>
            )}
          </>
        );
      }}
    </QueryState>
  );
}

function ReceiptEntry({
  document,
  lines,
  serialManaged,
  correcting,
  prefill,
}: {
  document: TradeDocument;
  lines: TradeLine[];
  serialManaged: (productId: string | undefined) => boolean;
  correcting?: StockTransaction;
  prefill: Map<string, TradeLinePrefill>;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const form = useForm<ReceiptForm>({
    resolver: zodResolver(receiptSchema),
    defaultValues: {
      businessDate: correcting?.businessDate ?? today(),
      referenceNo: correcting?.referenceNo ?? "",
      note: correcting?.note ?? "",
      lines: lines.map((line) => {
        const before = prefill.get(line.id ?? "");
        return {
          tradeLineId: line.id ?? "",
          lineNo: line.lineNo ?? 0,
          product: productLabel(line.product),
          ordered: line.quantity ?? 0,
          remaining: receivable(line, prefill),
          serialManaged: serialManaged(line.product?.id),
          quantity: before ? String(before.quantity) : "",
          location: before?.location ?? null,
          stockCondition: (before?.stockCondition ?? "INSPECTION") as ReceiptCondition,
          serials: before?.serials.join("\n") ?? "",
          replaces: [],
          closeRemaining: false,
          closeReason: "",
        };
      }),
    },
  });
  const fields = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const productIdOf = (tradeLineId: string) =>
    lines.find((line) => line.id === tradeLineId)?.product?.id;
  const [allLocation, setAllLocation] = useState<Location | null>(null);
  const release = useLeaveGuard(form.formState.isDirty || !!correction.reason);

  const receive = useMutation({
    mutationFn: async (values: ReceiptForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate: values.businessDate,
        tradeDocumentId: document.id!,
        referenceNo: values.referenceNo.trim() || undefined,
        note: values.note.trim() || undefined,
        lines: sentLines(values).map((line) => {
          const quantity = Number(line.quantity);
          const serials = serialsOf(line.serials);
          const close = line.closeRemaining && quantity < line.remaining;
          return {
            tradeLineId: line.tradeLineId,
            locationId: line.location!.id!,
            stockCondition: line.stockCondition,
            quantity,
            // 모르는 시리얼은 빈 칸으로 보내 미확인 장비로 만든다.
            serials: line.serialManaged
              ? Array.from({ length: quantity }, (_, i) => ({
                  serialNo: serials[i],
                  replacesEquipmentId: line.replaces[i],
                }))
              : undefined,
            closeRemaining: close || undefined,
            closeReason: close ? line.closeReason.trim() : undefined,
          };
        }),
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/delivery/receipt/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        return result?.correction;
      }
      return unwrap(await api.POST("/api/v1/delivery/receipt", { params, body }));
    },
    onSuccess: async (transaction) => {
      idempotency.renew();
      await (correcting ? afterReversal(queryClient) : afterReceipt(queryClient, document.id!));
      release();
      // 처리 상세가 검수·이어서 입고·배정 같은 다음 할 일을 보인다.
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState(correcting ? "발주 입고를 정정했습니다" : "발주 입고를 처리했습니다"),
      });
    },
    onError: idempotency.afterError,
  });
  // 수량·잔량은 새로 읽은 문서를 따른다. 보내는 중이거나 보냈으면 그대로 둔다(보낸 것이 빠진 잔량으로 검사하지 않게).
  const sending = receive.isPending || receive.isSuccess;
  useEffect(() => {
    if (sending) return;
    form.getValues("lines").forEach((line, i) => {
      const now = document.lines?.find((l) => l.id === line.tradeLineId);
      form.setValue(`lines.${i}.ordered`, now?.quantity ?? 0);
      form.setValue(`lines.${i}.remaining`, receivable(now, prefill));
    });
    if (form.formState.isSubmitted) void form.trigger();
  }, [form, document, prefill, sending]);

  const linesError =
    form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;
  // 이미 한 번 보내려 했으면 다시 검사한다. setValue로 바꾼 칸에 옛 오류가 남지 않게.
  const recheck = () => {
    if (form.formState.isSubmitted) void form.trigger();
  };
  /** 수량 품목에 잔량을 모두 넣는다. 시리얼 품목은 받은 장비의 시리얼을 넣어야 해 건너뛴다. */
  function fillRemaining() {
    fillLineQuantities(
      form.getValues("lines"),
      (line) => (line.serialManaged ? undefined : line.remaining),
      (_, i, quantity) => form.setValue(`lines.${i}.quantity`, quantity, { shouldDirty: true }),
    );
    recheck();
  }
  const entryLines: EntryLine[] = fields.fields.map((item, index) => {
    const values = watched[index] ?? form.getValues(`lines.${index}`);
    const errors = form.formState.errors.lines?.[index];
    const quantity = Number(values.quantity) || 0;
    const over = overText(quantity, [["잔량", values.remaining]]);
    // 잔량보다 적게 받으면 남은 것을 더 받지 않을지(잔량 마감) 정할 수 있다. CLOSING이 없으면 누가 하는지만 보인다(U4-13).
    const partial = quantity > 0 && quantity < values.remaining;
    const unit = lines.find((l) => l.id === values.tradeLineId)?.product?.unit;
    return {
      key: item.id,
      name: `${values.lineNo}번 품목`,
      active: values.quantity.trim() !== "",
      cells: {
        product: (
          <Box>
            <Typography variant="body2">
              {values.lineNo}. {values.product}
            </Typography>
            {values.serialManaged && (
              <Typography variant="caption" component="div" color="text.secondary">
                시리얼 관리
              </Typography>
            )}
          </Box>
        ),
        ordered: formatQuantityUnit(values.ordered, unit),
        remaining: formatQuantityUnit(values.remaining, unit),
        quantity: (
          <NumberField
            label="받은 수량"
            unit={unit}
            sx={QUANTITY_FIELD}
            {...form.register(`lines.${index}.quantity`)}
            error={!!errors?.quantity || !!over}
            helperText={errors?.quantity?.message ?? over}
          />
        ),
        location: (
          <Controller
            control={form.control}
            name={`lines.${index}.location`}
            render={({ field, fieldState }) => (
              <LocationPicker
                label="위치"
                required={values.quantity.trim() !== ""}
                types={["INTERNAL"]}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
        ),
        condition: (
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
                  onChange={(e) => field.onChange(e.target.value)}
                  renderValue={(value) => conditionLabel(value)}
                  SelectDisplayProps={
                    field.value === "DEFECTIVE"
                      ? { "aria-describedby": `condition-${index}-help` }
                      : undefined
                  }
                >
                  {CONDITIONS.map((c) => (
                    <MenuItem key={c.value} value={c.value}>
                      <ListItemText
                        primary={c.label}
                        secondary={CONDITION_HELP[c.value as ReceiptCondition]}
                      />
                    </MenuItem>
                  ))}
                </Select>
                {field.value === "DEFECTIVE" && (
                  <PlannedRelease
                    id={`condition-${index}-help`}
                    productId={productIdOf(values.tradeLineId)}
                    tradeLineId={values.tradeLineId}
                    quantity={quantity}
                  />
                )}
              </FormControl>
            )}
          />
        ),
      },
      detail: (values.serialManaged || partial) && (
        <Stack spacing={1.5}>
          {values.serialManaged && (
            <Controller
              control={form.control}
              name={`lines.${index}.serials`}
              render={({ field: { ref, ...field } }) => (
                <SerialListField
                  {...field}
                  inputRef={ref}
                  quantity={quantity || undefined}
                  onChange={(text) => {
                    field.onChange(text);
                    // 시리얼만 넣었다는 오류는 수량 칸에 있다. 시리얼을 지우면 그 오류도 지운다.
                    if (form.formState.isSubmitted) void form.trigger(`lines.${index}.quantity`);
                  }}
                />
              )}
            />
          )}
          {values.serialManaged && (
            <Controller
              control={form.control}
              name={`lines.${index}.replaces`}
              render={({ field, fieldState }) => (
                <ExchangeReplacesField
                  documentId={document.id!}
                  productId={productIdOf(values.tradeLineId)}
                  value={field.value}
                  onChange={field.onChange}
                  quantity={quantity}
                  error={fieldState.error?.message}
                />
              )}
            />
          )}
          {partial && (
            <PermissionHint
              need="CLOSING"
              text={`남은 ${formatQuantity(values.remaining - quantity)}개를 더 받지 않으려면 잔량 마감이 필요합니다. 잔량 마감은 마감 권한자가 합니다.`}
            >
              <Stack direction="row" spacing={2} sx={{ alignItems: "flex-start" }}>
                <Controller
                  control={form.control}
                  name={`lines.${index}.closeRemaining`}
                  render={({ field }) => (
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                        />
                      }
                      label={`남은 ${formatQuantity(values.remaining - quantity)}개 더 받지 않음 (잔량 마감)`}
                    />
                  )}
                />
                {values.closeRemaining && (
                  <TextField
                    label="마감 사유"
                    required
                    sx={{ minWidth: 300 }}
                    {...form.register(`lines.${index}.closeReason`)}
                    error={!!errors?.closeReason}
                    helperText={errors?.closeReason?.message}
                  />
                )}
              </Stack>
            </PermissionHint>
          )}
        </Stack>
      ),
    };
  });

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label={correcting ? "발주 입고 정정" : "발주 입고"}
      onSubmit={(e) => {
        const ok = correction.check();
        void form.handleSubmit((values) => {
          if (ok) receive.mutate(values);
          else onInvalid(undefined, e);
        }, onInvalid)(e);
      }}
    >
      {correcting && (
        <Typography sx={{ fontWeight: 500, ...TOUCH_LINKS }}>
          <DocumentSummary document={document} />
        </Typography>
      )}
      {receive.isError && (
        <ReceiptError error={receive.error} sent={receive.variables} correcting={!!correcting} />
      )}
      {correction.field}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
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
        <TextField
          label="거래명세서 번호"
          {...form.register("referenceNo")}
          error={!!form.formState.errors.referenceNo}
          helperText={form.formState.errors.referenceNo?.message}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        이번에 받은 품목만 수량을 넣습니다. 비워 둔 품목은 입고하지 않습니다. 다른 모델이 왔으면
        문서 품목을 먼저 바꿉니다.
      </Typography>
      {linesError && <Alert severity="error">{linesError}</Alert>}
      <LineEntryTable
        label="입고할 품목"
        columns={COLUMNS}
        lines={entryLines}
        actions={
          <>
            {watched.some((line) => !line.serialManaged) && (
              <FillAllButton label="잔량 모두 채우기" onClick={fillRemaining} />
            )}
            <LocationPicker
              label="모든 품목 위치"
              types={["INTERNAL"]}
              value={allLocation}
              onChange={(next) => {
                setAllLocation(next);
                fields.fields.forEach((_, i) =>
                  form.setValue(`lines.${i}.location`, next, { shouldDirty: true }),
                );
                recheck();
              }}
            />
          </>
        }
      />
      <TextField
        label="메모"
        multiline
        minRows={2}
        sx={{ maxWidth: 640 }}
        {...form.register("note")}
      />
      <Box>
        <SubmitButton page busy={receive.isPending}>
          {correcting ? "정정" : "입고"}
        </SubmitButton>
      </Box>
    </Stack>
  );
}

/**
 * 불량으로 받을 때 풀릴 예정 배정. 서버는 받은 불량 수량만큼 나중에 만든 예정 배정부터 푼다(규칙 #88). 그 발주 품목의 예정
 * 배정은 배정 가능 수량 조회(plannedCandidates)에서 읽고, 불량을 고른 줄만 읽는다. 못 읽으면 말하지 않는다(서버가 처리한다).
 */
function PlannedRelease({
  id,
  productId,
  tradeLineId,
  quantity,
}: {
  id: string;
  productId: string | undefined;
  tradeLineId: string;
  quantity: number;
}) {
  const available = useAvailable(productId);
  const planned =
    available.data?.plannedCandidates?.find((c) => c.tradeLine?.id === tradeLineId)
      ?.plannedAllocated ?? 0;
  if (planned <= 0) return null;
  return (
    <FormHelperText id={id} sx={{ color: "warning.main" }}>
      {quantity > 0
        ? `예정 배정 ${formatQuantity(Math.min(quantity, planned))}개가 풀립니다`
        : `예정 배정 ${formatQuantity(planned)}개 중 받은 수량만큼 풀립니다`}
    </FormHelperText>
  );
}

interface ExceedsDetails {
  lineNo?: number;
  remaining?: number;
  requested?: number;
}

/** 잔량 초과는 어느 품목인지와 초과분 처리 방법을 함께 알린다(API "발주 입고"). */
function ReceiptError({
  error,
  sent,
  correcting,
}: {
  error: unknown;
  /** 보낸 내용. */
  sent: ReceiptForm | undefined;
  correcting: boolean;
}) {
  if (error instanceof ApiError && error.code === "RECEIPT_EXCEEDS_REMAINING") {
    const d = (error.details ?? {}) as ExceedsDetails;
    return (
      <Alert severity="error">
        {d.lineNo}번 품목: 잔량 {formatQuantity(d.remaining)}개인데 {formatQuantity(d.requested)}
        개를 넣었습니다. 초과분은 발주 수량을 늘리거나(문서 수정), 발주 없이 입고하거나, 공급사에
        돌려보냅니다.
      </Alert>
    );
  }
  return (
    <WorkError
      error={error}
      fieldLabel={sentLineLabel(
        sentLines(sent).map((line) => `${line.lineNo}번 품목`),
        correcting ? { reason: "정정 사유" } : undefined,
      )}
    />
  );
}
