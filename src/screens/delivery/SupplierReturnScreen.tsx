import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  FormHelperText,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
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
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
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
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { RETURN_TABS, SUPPLIER_RETURN_REASONS, type SupplierReturnReason } from "./returns";

// S-65 공급사 반품 (재고 원장 처리 규칙 5.3). 거래 문서 상세(S-33)에서 ?purchase=로, 발주 없이 입고한
// 처리(S-49)에서 ?unplanned=로 출처를 채워 연다. 한 번에 출처 하나에서 돌려보낸다.

const SEARCH_DELAY_MS = 300;

type SourceKind = "PURCHASE" | "UNPLANNED";

/** 돌려보낼 수 있는 품목 하나: 문서 출처면 창고 경유 품목, 발주 없이 입고면 그 입고의 제품. */
interface Candidate {
  key: string;
  tradeLineId?: string;
  productId: string;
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
});

function documentCandidates(d: TradeDocument | undefined): Candidate[] {
  return (d?.lines ?? [])
    .filter((l) => l.route !== "DIRECT")
    .map((l) => {
      const name = `${l.product?.itemCode ?? ""} ${l.product?.productName ?? ""}`;
      return {
        key: l.id!,
        tradeLineId: l.id!,
        productId: l.product?.id ?? "",
        name,
        label: `${l.lineNo}번 · ${name} · 입고 ${formatQuantity(l.fulfilledQuantity ?? 0)}`,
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
      name: `${l.itemCodeSnapshot ?? ""} ${l.productNameSnapshot ?? ""}`,
      label: "",
      location: (l.location ?? undefined) as Location | undefined,
      quantity: 0,
    };
    c.quantity += l.quantityDelta ?? 0;
    c.label = `${c.name} · 입고 ${formatQuantity(c.quantity)}`;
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
  const notify = useNotice();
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
  const reasonCode = useWatch({ control: form.control, name: "reasonCode" });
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

  /** 출처를 바꾸면 줄은 그 출처의 품목이 아니니 비운다. */
  function changeSource(nextKind: SourceKind, nextId: string) {
    if (nextKind === current && nextId === currentId) return;
    form.setValue("kind", nextKind, { shouldDirty: true });
    form.setValue("sourceId", nextId, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
    form.setValue("lines", [emptyLine(nextKind)], { shouldDirty: true });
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
      notify({ message: "공급사에 반품했습니다" });
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  function submit(values: Form) {
    const names = values.lines.map(
      (line, i) => `${i + 1}번 줄(${candidates.find((c) => c.key === line.candidate)?.name})`,
    );
    send.mutate({ values, names });
  }

  const reasonHelp = SUPPLIER_RETURN_REASONS.find((r) => r.value === reasonCode)?.help;
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader title="반품·교체" />
      <PageTabs label="반품·교체" tabs={RETURN_TABS} />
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
              onChange={(d) => changeSource("PURCHASE", d?.id ?? "")}
              error={form.formState.errors.sourceId?.message}
            />
          ) : (
            <UnplannedReceiptPicker
              value={receipt.data ?? (currentId ? { id: currentId } : null)}
              onChange={(t) => changeSource("UNPLANNED", t?.id ?? "")}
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
          <Alert severity="info">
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
            render={({ field }) => (
              <FormControl sx={{ minWidth: 160 }}>
                <InputLabel id="supplier-return-reason">반품 종류</InputLabel>
                <Select
                  labelId="supplier-return-reason"
                  label="반품 종류"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as SupplierReturnReason)}
                >
                  {SUPPLIER_RETURN_REASONS.map((r) => (
                    <MenuItem key={r.value} value={r.value}>
                      {r.label}
                    </MenuItem>
                  ))}
                </Select>
                <FormHelperText>
                  {current === "UNPLANNED" ? "발주가 없어 문서는 바뀌지 않습니다" : reasonHelp}
                </FormHelperText>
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
        {currentId &&
          lines.fields.map((item, index) => (
            <SupplierReturnLineFields
              key={item.id}
              form={form}
              index={index}
              candidates={candidates}
              onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
            />
          ))}
        {currentId && (
          <Box>
            <Button onClick={() => lines.append(emptyLine(current))}>줄 추가</Button>
          </Box>
        )}
        <TextField
          label="메모"
          multiline
          minRows={2}
          {...form.register("note")}
          error={!!form.formState.errors.note}
          helperText={form.formState.errors.note?.message}
        />
        <Stack direction="row" spacing={1}>
          <SubmitButton busy={send.isPending || lookingUp}>공급사에 반품</SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

function SupplierReturnLineFields({
  form,
  index,
  candidates,
  onRemove,
}: {
  form: UseFormReturn<Form>;
  index: number;
  candidates: Candidate[];
  onRemove?: () => void;
}) {
  const n = index + 1;
  const line = useWatch({ control: form.control, name: `lines.${index}` });
  const candidate = candidates.find((c) => c.key === line?.candidate);
  const product = useProduct(candidate?.productId ?? "", !!candidate);
  const serial = product.data?.serialManaged === true;
  useEffect(() => {
    form.setValue(`lines.${index}.serial`, serial);
  }, [form, index, serial]);
  const errors = form.formState.errors.lines?.[index];
  const clearEquipment = () => form.setValue(`lines.${index}.equipment`, []);

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={`${n}번 줄`}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <Controller
          control={form.control}
          name={`lines.${index}.candidate`}
          render={({ field, fieldState }) => (
            <FormControl sx={{ minWidth: 280 }} required error={!!fieldState.error}>
              <InputLabel id={`supplier-return-line-${index}`}>품목</InputLabel>
              <Select
                labelId={`supplier-return-line-${index}`}
                label="품목"
                value={field.value}
                onChange={(e) => {
                  field.onChange(e.target.value);
                  const next = candidates.find((c) => c.key === e.target.value);
                  if (next?.location) {
                    form.setValue(`lines.${index}.location`, next.location, {
                      shouldDirty: true,
                      shouldValidate: form.formState.isSubmitted,
                    });
                  }
                  clearEquipment();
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
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="보낼 위치"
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
          name={`lines.${index}.stockCondition`}
          render={({ field }) => (
            <FormControl sx={{ minWidth: 130 }}>
              <InputLabel id={`supplier-return-condition-${index}`}>상태</InputLabel>
              <Select
                labelId={`supplier-return-condition-${index}`}
                label="상태"
                value={field.value}
                onChange={(e) => {
                  field.onChange(e.target.value);
                  clearEquipment();
                }}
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
        {serial ? (
          <Controller
            control={form.control}
            name={`lines.${index}.equipment`}
            render={({ field, fieldState }) => (
              <Box>
                <EquipmentPicker
                  label="보낼 장비"
                  required
                  productId={candidate?.productId}
                  locationId={line?.location?.id}
                  stockCondition={line?.stockCondition ?? "AVAILABLE"}
                  value={field.value}
                  onChange={field.onChange}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
                <FormHelperText>{field.value.length}대</FormHelperText>
              </Box>
            )}
          />
        ) : (
          <NumberField
            label="수량"
            required
            sx={{ width: 110 }}
            {...form.register(`lines.${index}.quantity`)}
            error={!!errors?.quantity}
            helperText={errors?.quantity?.message}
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
