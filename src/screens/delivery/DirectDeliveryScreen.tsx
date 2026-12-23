import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { useLocation, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterDirectDelivery, productKeys } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { LineEntryTable, type EntryLine } from "../common/LineEntryTable";
import { FillAllButton, fillLineQuantities, overText } from "../common/lineParts";
import { NextSteps } from "../common/NextSteps";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { productSwapped, QueryState, ReopenGuard, useOpened } from "../common/QueryState";
import {
  BusinessDateField,
  today,
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { quantityMissing, serialProblem, SerialListField, serialsOf } from "../common/serials";
import { IssueDocumentBar } from "../inventory/IssueScreen";
import { PendingDocumentList } from "../inventory/PendingDocumentList";
import { productLabel } from "../product/ProductPicker";
import {
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
  type TradeLine,
} from "../project/projects";
import { deliveryPath, DIRECT_DELIVERY_PATH, ISSUE_TABS, type Delivery } from "./deliveries";
import { PurchaseLinePicker, type PurchaseChoice } from "./PurchaseLinePicker";
import { LoanLinePicker, type LoanLineChoice } from "../loan/LoanPicker";

const lineSchema = z
  .object({
    salesLineId: z.string(),
    lineNo: z.number(),
    productId: z.string(),
    product: z.string(),
    unit: z.string(),
    ordered: z.number(),
    remaining: z.number(),
    serialManaged: z.boolean(),
    /** 받은 곳: 공급사 발주 품목, 또는 빌려준 업체의 대차 품목(차입 직납). */
    source: z.enum(["PURCHASE", "LOAN"]),
    purchase: z.custom<PurchaseChoice | null>(),
    loan: z.custom<LoanLineChoice | null>(),
    quantity: z.string(),
    serials: z.string(),
  })
  .superRefine((line, ctx) => {
    if (line.quantity.trim() === "") {
      // 이번에 기록하지 않는 품목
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
        message: `매출 잔량(${formatQuantity(line.remaining)})보다 많습니다`,
      });
    }
    if (line.source === "LOAN") {
      if (!line.loan) {
        ctx.addIssue({ code: "custom", path: ["loan"], message: "대차 품목을 골라 주세요" });
      } else if (quantity > line.loan.movable) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: `대차 남은 수량(${formatQuantity(line.loan.movable)})보다 많습니다`,
        });
      }
    } else if (!line.purchase) {
      ctx.addIssue({ code: "custom", path: ["purchase"], message: "발주 품목을 골라 주세요" });
    } else if (quantity > line.purchase.remaining) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `발주 잔량(${formatQuantity(line.purchase.remaining)})보다 많습니다`,
      });
    }
    if (line.serialManaged) {
      const message = serialProblem(serialsOf(line.serials), quantity);
      if (message) ctx.addIssue({ code: "custom", path: ["serials"], message });
    }
  });

type DirectFormLine = z.infer<typeof lineSchema>;
const isDelivered = (line: DirectFormLine) => line.quantity.trim() !== "";

const directSchema = z
  .object({
    deliveryDate: z.string().min(1, "납품일을 넣어 주세요"),
    place: z.string().max(300, "300자까지 넣을 수 있습니다"),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(lineSchema),
  })
  .refine((v) => v.lines.some(isDelivered), {
    path: ["lines"],
    message: "현장에서 받은 수량을 하나 이상 넣어 주세요",
  });
type DirectForm = z.infer<typeof directSchema>;

/**
 * S-61 현장 직납. 공급사에서 고객사 현장으로 바로 간 물건을 기록한다. 확정 매출서를 고르고(주소 ?documentId=),
 * 직납 경로 품목마다 공급사 발주 품목과 현장에서 받은 수량을 넣는다. 창고 재고는 바뀌지 않고(INV-34) 매출·발주
 * 처리 수량이 오른다. 시리얼 제품은 시리얼을 넣으면 납품 완료 장비로 남는다(모르면 비워 미확인). 빌려 온 물건이
 * 고객사로 바로 갔으면 발주 대신 차입 문서의 품목을 고른다(차입 직납: 대차 품목의 받은 수량이 오르고 장비는 빌려준
 * 업체 소유로 남는다). 원물 반환 차입은 납품이 아니라 차입 받기(현장)로 기록한다(INV-40).
 */
export function DirectDeliveryScreen() {
  const [search] = useSearchParams();
  const documentId = search.get("documentId") ?? "";
  // 끝 화면은 기록한 그 주소에서만 보인다. "이 문서에서 더 직납"으로 같은 주소를 새로 열면 폼이 다시 열린다.
  const at = useLocation().key;
  const [result, setResult] = useState<{ delivery: Delivery; at: string } | null>(null);
  const done = result?.at === at ? result.delivery : null;

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="출고"
        meta="공급사가 고객사로 바로 보낸 물건을 확정된 매출서의 직납 품목에 기록합니다. 창고 재고는 바뀌지 않습니다. 창고에서 내보낸 것은 창고 출고에서 기록합니다."
        views={<PageTabs label="출고" tabs={ISSUE_TABS} />}
      />
      {done ? (
        <DirectDone delivery={done} />
      ) : documentId ? (
        <>
          <IssueDocumentBar documentId={documentId} />
          <DirectForDocument
            key={documentId}
            documentId={documentId}
            onDone={(delivery) => setResult({ delivery, at })}
          />
        </>
      ) : (
        <PendingDocumentList
          label="직납할 문서"
          tradeType={["SALES"]}
          route="DIRECT"
          empty="직납 품목에 잔량이 남은 확정 매출서가 없습니다."
        />
      )}
    </Box>
  );
}

/** 기록한 품목과 수량. 시리얼 제품은 장비마다 한 줄이라 제품별로 더한다. */
function deliveredSummary(delivery: Delivery): string {
  const byProduct = new Map<string, { label: string; quantity: number }>();
  for (const line of delivery.lines ?? []) {
    const id = line.product?.id ?? "";
    const at = byProduct.get(id);
    if (at) at.quantity += line.quantity ?? 0;
    else byProduct.set(id, { label: productLabel(line.product), quantity: line.quantity ?? 0 });
  }
  return [...byProduct.values()]
    .map((p) => `${p.label} ${formatQuantity(p.quantity)}개`)
    .join(", ");
}

function DirectDone({ delivery }: { delivery: Delivery }) {
  const salesId = delivery.salesDocument?.id ?? "";
  // 기록 뒤 다시 읽은 매출서로 직납할 잔량이 남았는지 본다.
  const sales = useTradeDocument(salesId);
  const more = (sales.data?.lines ?? []).some(directable);
  return (
    <NextSteps
      message={`직납 ${delivery.deliveryNo}을(를) 기록했습니다 · ${delivery.customer?.partnerName ?? ""} · ${delivery.deliveryDate}`}
      steps={[
        { label: "납품 보기", to: deliveryPath(delivery.id!), primary: true },
        ...(more
          ? [
              {
                label: "이 문서에서 더 직납",
                to: `${DIRECT_DELIVERY_PATH}?documentId=${salesId}`,
              },
            ]
          : []),
        { label: "매출서 보기", to: `${TRADE_DOCUMENTS_PATH}/${salesId}` },
      ]}
    >
      {deliveredSummary(delivery)}
    </NextSteps>
  );
}

const directable = (line: TradeLine) =>
  line.route === "DIRECT" && (line.remainingQuantity ?? 0) > 0;

function DirectForDocument({
  documentId,
  onDone,
}: {
  documentId: string;
  onDone: (delivery: Delivery) => void;
}) {
  const document = useTradeDocument(documentId);
  const [generation, reopen] = useReducer((n: number) => n + 1, 0);
  const lines = (document.data?.lines ?? []).filter(directable);
  // 시리얼 관리 여부는 문서 품목에 없어 제품 상세에서 읽는다(제품 상세 캐시를 같이 쓴다).
  const products = useQueries({
    queries: [...new Set(lines.map((line) => line.product?.id ?? ""))].map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });

  const doc = document.data;
  const delivering = doc?.tradeType === "SALES" && doc.status === "CONFIRMED" && lines.length > 0;
  const serialManaged = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  // 연 때의 품목을 붙잡는다. 연 뒤에 직납할 품목이 없어졌으면 폼 위에 알리기만 하고, 잔량은 새로 읽은 것을 보인다.
  const entry = useOpened(
    `${documentId}#${generation}`,
    delivering && products.every((p) => p.data !== undefined)
      ? { lines, serialManaged }
      : undefined,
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
            {!delivering && (
              <Alert severity="info" sx={{ mb: 2 }}>
                {title}은(는) 직납할 품목이 없습니다. 확정된 매출서의 직납 경로 품목 중 잔량이 남은
                것만 기록합니다.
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
                <DirectEntry
                  document={now}
                  lines={entry.lines}
                  serialManaged={(id) => entry.serialManaged.get(id) ?? false}
                  onDone={onDone}
                />
              </ReopenGuard>
            )}
          </>
        );
      }}
    </QueryState>
  );
}

function DirectEntry({
  document,
  lines,
  serialManaged,
  onDone,
}: {
  document: TradeDocument;
  lines: TradeLine[];
  serialManaged: (productId: string | undefined) => boolean;
  onDone: (delivery: Delivery) => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const form = useForm<DirectForm>({
    resolver: zodResolver(directSchema),
    defaultValues: {
      deliveryDate: today(),
      place: "",
      note: "",
      lines: lines.map((line) => ({
        salesLineId: line.id ?? "",
        lineNo: line.lineNo ?? 0,
        productId: line.product?.id ?? "",
        product: productLabel(line.product),
        unit: line.product?.unit ?? "",
        ordered: line.quantity ?? 0,
        remaining: line.remainingQuantity ?? 0,
        serialManaged: serialManaged(line.product?.id),
        source: "PURCHASE",
        purchase: null,
        loan: null,
        quantity: "",
        serials: "",
      })),
    },
  });
  const fields = useFieldArray({ control: form.control, name: "lines" });
  useLeaveGuard(form.formState.isDirty);

  const direct = useMutation({
    mutationFn: async (values: DirectForm) =>
      unwrap(
        await api.POST("/api/v1/delivery/direct", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            salesDocumentId: document.id!,
            deliveryDate: values.deliveryDate,
            place: values.place.trim() || undefined,
            note: values.note.trim() || undefined,
            lines: values.lines.filter(isDelivered).map((line) => {
              const quantity = Number(line.quantity);
              const serials = serialsOf(line.serials);
              return {
                salesLineId: line.salesLineId,
                purchaseLineId: line.source === "PURCHASE" ? line.purchase!.lineId : undefined,
                loanLineId: line.source === "LOAN" ? line.loan!.lineId : undefined,
                quantity,
                // 시리얼 제품은 수량만큼 보낸다. 넣지 않은 칸은 미확인 장비가 된다.
                serials: line.serialManaged
                  ? Array.from({ length: quantity }, (_, i) => ({ serialNo: serials[i] }))
                  : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async (delivery) => {
      idempotency.renew();
      await afterDirectDelivery(queryClient);
      onDone(delivery!);
    },
    onError: idempotency.afterError,
  });
  // 수량·잔량은 새로 읽은 문서를 따른다. 보내는 동안은 그대로 둔다(보낸 것이 빠진 잔량으로 검사하지 않게).
  useEffect(() => {
    if (direct.isPending) return;
    form.getValues("lines").forEach((line, i) => {
      const now = document.lines?.find((l) => l.id === line.salesLineId);
      form.setValue(`lines.${i}.ordered`, now?.quantity ?? 0);
      form.setValue(`lines.${i}.remaining`, now?.remainingQuantity ?? 0);
    });
    if (form.formState.isSubmitted) void form.trigger();
  }, [form, document, direct.isPending]);

  const linesError =
    form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;
  const watched = useWatch({ control: form.control, name: "lines" });
  // 시리얼 품목은 시리얼을 넣어야 하니 수량 품목만 채운다. 고른 발주·대차 품목의 잔량이 더 적으면 그만큼만.
  const fillRemaining = () => {
    fillLineQuantities(
      form.getValues("lines"),
      (line) => (line.serialManaged ? undefined : Math.min(...limitsOf(line).map(([, n]) => n))),
      (_, i, quantity) => form.setValue(`lines.${i}.quantity`, quantity, { shouldDirty: true }),
    );
    if (form.formState.isSubmitted) void form.trigger();
  };

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="현장 직납"
      onSubmit={form.handleSubmit((values) => direct.mutate(values), onInvalid)}
    >
      {direct.isError && <DirectError error={direct.error} sent={direct.variables} />}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <Controller
          control={form.control}
          name="deliveryDate"
          render={({ field, fieldState }) => (
            <BusinessDateField
              label="납품일"
              required
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message ?? "현장에 도착한 날"}
            />
          )}
        />
        <TextField
          label="납품 장소"
          sx={{ minWidth: 280 }}
          {...form.register("place")}
          error={!!form.formState.errors.place}
          helperText={form.formState.errors.place?.message}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        현장에서 받은 품목만 공급사 발주 품목(빌려 온 것이면 차입 문서의 품목)과 수량을 넣습니다.
        창고 재고는 바뀌지 않고, 매출·발주(대차) 품목의 처리 수량이 오릅니다. 비워 둔 품목은
        기록하지 않습니다.
      </Typography>
      {linesError && <Alert severity="error">{linesError}</Alert>}
      <LineEntryTable
        label="직납할 품목"
        columns={DIRECT_COLUMNS}
        lines={fields.fields.map((item, index) =>
          directLine(form, index, item.id, watched[index] ?? item, document.project?.id ?? ""),
        )}
        actions={
          watched.some((line) => !line.serialManaged) && (
            <FillAllButton label="잔량 모두 채우기" onClick={fillRemaining} />
          )
        }
      />
      <TextField
        label="메모"
        multiline
        minRows={2}
        sx={{ maxWidth: 640 }}
        {...form.register("note")}
        error={!!form.formState.errors.note}
        helperText={form.formState.errors.note?.message}
      />
      <Box>
        <SubmitButton page busy={direct.isPending}>
          직납 기록
        </SubmitButton>
      </Box>
    </Stack>
  );
}

const DIRECT_COLUMNS = [
  { key: "product", header: "제품", minWidth: 180 },
  { key: "ordered", header: "주문", align: "right" as const },
  { key: "remaining", header: "잔량", align: "right" as const },
  { key: "source", header: "받은 곳", minWidth: 200 },
  { key: "sourceLine", header: "발주·대차 품목", minWidth: 240 },
  { key: "quantity", header: "받은 수량", align: "right" as const, minWidth: 130, main: true },
];

/** 받은 수량이 넘지 말아야 할 수: 매출 잔량과 고른 발주 잔량(또는 대차 남은 수량). */
function limitsOf(line: DirectFormLine): [string, number][] {
  const limits: [string, number][] = [["잔량", line.remaining]];
  if (line.source === "PURCHASE" && line.purchase)
    limits.push(["발주 잔량", line.purchase.remaining]);
  if (line.source === "LOAN" && line.loan) limits.push(["대차 남은", line.loan.movable]);
  return limits;
}

/** 넘은 수를 누르기 전에 그 칸에 바로 보인다("6 / 잔량 5"). */
function overOf(line: DirectFormLine): string | undefined {
  if (!isDelivered(line) || quantityProblem(line.quantity, { serial: line.serialManaged })) {
    return undefined;
  }
  return overText(Number(line.quantity), limitsOf(line));
}

function directLine(
  form: UseFormReturn<DirectForm>,
  index: number,
  key: string,
  values: DirectFormLine,
  projectId: string,
): EntryLine {
  const errors = form.formState.errors.lines?.[index];
  const quantity = quantityProblem(values.quantity) ? undefined : Number(values.quantity);
  const over = overOf(values);
  const name = `${values.lineNo}번 품목`;

  return {
    key,
    name,
    active: isDelivered(values),
    cells: {
      product: (
        <>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {values.product}
          </Typography>
          {values.serialManaged && (
            <Typography variant="caption" component="div" color="text.secondary">
              시리얼 관리
            </Typography>
          )}
        </>
      ),
      ordered: formatQuantityUnit(values.ordered, values.unit),
      remaining: <b>{formatQuantityUnit(values.remaining, values.unit)}</b>,
      source: (
        <Controller
          control={form.control}
          name={`lines.${index}.source`}
          render={({ field }) => (
            <RadioGroup
              row
              value={field.value}
              onChange={(e) => field.onChange(e.target.value)}
              aria-label={`${name} 받은 곳`}
            >
              <FormControlLabel value="PURCHASE" control={<Radio />} label="공급사 발주" />
              <FormControlLabel value="LOAN" control={<Radio />} label="차입" />
            </RadioGroup>
          )}
        />
      ),
      sourceLine:
        values.source === "LOAN" ? (
          <Controller
            control={form.control}
            name={`lines.${index}.loan`}
            render={({ field, fieldState }) => (
              <LoanLinePicker
                productId={values.productId}
                // 비워 둔 품목은 기록하지 않으니 수량을 넣은 품목만 꼭 고른다.
                required={isDelivered(values)}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
        ) : (
          <Controller
            control={form.control}
            name={`lines.${index}.purchase`}
            render={({ field, fieldState }) => (
              <PurchaseLinePicker
                productId={values.productId}
                projectId={projectId}
                required={isDelivered(values)}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
        ),
      quantity: (
        <NumberField
          label="받은 수량"
          unit={values.unit}
          sx={{ width: 130 }}
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity || !!over}
          helperText={errors?.quantity?.message ?? over}
        />
      ),
    },
    detail: values.serialManaged && (
      <Controller
        control={form.control}
        name={`lines.${index}.serials`}
        render={({ field: { ref, ...field }, fieldState }) => (
          <SerialListField
            {...field}
            inputRef={ref}
            quantity={quantity}
            onChange={(text) => {
              field.onChange(text);
              // 시리얼만 넣었다는 오류는 수량 칸에 있다. 시리얼을 지우면 그 오류도 지운다.
              if (form.formState.isSubmitted) void form.trigger(`lines.${index}.quantity`);
            }}
            error={fieldState.error?.message}
          />
        )}
      />
    ),
  };
}

interface ExceedsDetails {
  tradeType?: string;
  tradeLineId?: string;
  lineNo?: number;
  remaining?: number;
  requested?: number;
}

/** 잔량 초과는 매출·발주 중 어느 품목인지 함께 알린다(API "현장 직납 기록"). */
function DirectError({ error, sent }: { error: unknown; sent: DirectForm | undefined }) {
  if (error instanceof ApiError && error.code === "DELIVERY_EXCEEDS_REMAINING") {
    const d = (error.details ?? {}) as ExceedsDetails;
    const purchase = sent?.lines.find((l) => l.purchase?.lineId === d.tradeLineId)?.purchase;
    const where =
      d.tradeType === "SALES"
        ? `매출 ${d.lineNo}번 품목`
        : `발주 ${purchase?.documentNo ?? ""} ${d.lineNo}번 품목`;
    return (
      <Alert severity="error">
        {where}: 잔량 {formatQuantity(d.remaining)}개인데 {formatQuantity(d.requested)}개를 기록하려
        했습니다. 다른 사람이 먼저 처리했을 수 있으니 수량을 줄여 주세요.
      </Alert>
    );
  }
  // 수량을 넣은 줄만 보내 서버의 줄 번호가 화면의 품목 번호와 다르다.
  const names = sent?.lines.filter(isDelivered).map((l) => `${l.lineNo}번 품목`);
  return <WorkError error={error} fieldLabel={sentLineLabel(names)} />;
}
