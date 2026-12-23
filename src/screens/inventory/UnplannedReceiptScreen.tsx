import { zodResolver } from "@hookform/resolvers/zod";
import {
  Autocomplete,
  Box,
  Button,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterUnplannedReceipt } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine, type LineColumn } from "../common/LineEntryTable";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { SerialListField, serialProblem, serialsOf } from "../common/serials";
import {
  BusinessDateField,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import {
  projectLabel,
  PURCHASE_SIDE,
  tradeTypeLabel,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { TRANSACTIONS_PATH, UNPLANNED_REASONS, type UnplannedReason } from "./inventory";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { RECEIPT_TABS } from "../inventory/inventory";
import {
  removeColumn,
  RemoveLineButton,
  QUANTITY_FIELD,
  QUANTITY_WIDTH,
} from "../common/lineParts";

const SEARCH_DELAY_MS = 300;

const lineSchema = z
  .object({
    product: z.custom<ProductChoice | null>(),
    location: z.custom<Location | null>(),
    quantity: z.string(),
    serials: z.string(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
    const problem = quantityProblem(line.quantity, { serial: line.product?.serialManaged });
    if (problem) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: problem });
      return;
    }
    if (line.product?.serialManaged) {
      const message = serialProblem(serialsOf(line.serials), Number(line.quantity));
      if (message) ctx.addIssue({ code: "custom", path: ["serials"], message });
    }
  });

const schema = z
  .object({
    businessDate: z.string().min(1, "처리 날짜를 골라 주세요"),
    partner: z.custom<PartnerChoice | null>(),
    document: z.custom<TradeDocument | null>(),
    referenceNo: z.string().max(100, "100자까지 넣을 수 있습니다"),
    reasonCode: z.custom<UnplannedReason | "">(),
    reason: z.string(),
    note: z.string(),
    reviewer: z.custom<Approver | null>(),
    lines: z.array(lineSchema).min(1),
  })
  .superRefine((form, ctx) => {
    if (!form.partner)
      ctx.addIssue({ code: "custom", path: ["partner"], message: "거래처를 골라 주세요" });
    if (!form.reasonCode)
      ctx.addIssue({ code: "custom", path: ["reasonCode"], message: "사유 구분을 골라 주세요" });
    if (!form.reason.trim())
      ctx.addIssue({ code: "custom", path: ["reason"], message: "사유를 넣어 주세요" });
    if (!form.reviewer)
      ctx.addIssue({ code: "custom", path: ["reviewer"], message: "승인자를 골라 주세요" });
  });
type Form = z.infer<typeof schema>;
type LineForm = Form["lines"][number];

const EMPTY_LINE: LineForm = { product: null, location: null, quantity: "1", serials: "" };

/**
 * S-42 발주 없이 입고 (기능별 가이드 C4, 재고 원장 처리 규칙 #9). 발주 없는 물건·다른 물건·샘플 등을
 * 자사 창고 위치에 검수 대기로 넣는다. 저장하면 사후 확인 요청이 같이 생기고 고른 승인자에게 알림이
 * 가며, APPROVE 권한자가 S-90에서 확인한다(INV-77). 관련 발주를 고르면 출처로만 남고 발주 잔량은 바뀌지 않는다(#82).
 */
export function UnplannedReceiptScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      businessDate: today(),
      partner: null,
      document: null,
      referenceNo: "",
      reasonCode: "",
      reason: "",
      note: "",
      reviewer: null,
      lines: [EMPTY_LINE],
    },
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const errors = form.formState.errors;
  const release = useLeaveGuard(form.formState.isDirty);

  const receive = useMutation({
    mutationFn: async (values: Form) =>
      unwrap(
        await api.POST("/api/v1/inventory/unplanned-receipt", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            counterpartyPartnerId: values.partner!.id!,
            tradeDocumentId: values.document?.id,
            referenceNo: values.referenceNo.trim() || undefined,
            reasonCode: values.reasonCode as UnplannedReason,
            reason: values.reason.trim(),
            note: values.note.trim() || undefined,
            reviewerId: values.reviewer!.id!,
            lines: values.lines.map((line) => {
              const quantity = Number(line.quantity);
              const serials = serialsOf(line.serials);
              return {
                productId: line.product!.id!,
                locationId: line.location!.id!,
                quantity,
                // 모르는 시리얼은 빈 칸으로 보내 미확인 장비로 만든다.
                serials: line.product?.serialManaged
                  ? Array.from({ length: quantity }, (_, i) => serials[i] ?? "")
                  : undefined,
              };
            }),
          },
        }),
      ),
    onSuccess: async (result) => {
      idempotency.renew();
      await afterUnplannedReceipt(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${result?.transaction?.id}`, {
        replace: true,
        state: doneState("발주 없이 입고를 처리했습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="입고"
        views={<PageTabs label="입고" tabs={RECEIPT_TABS} />}
        meta="발주 없이 들어온 물건(발주보다 더 온 것·다른 물건·무상 교체품·샘플 등)을 검수 대기로 넣습니다. 고른 승인자에게 사후 확인 요청 알림이 가고, 관련 발주를 골라도 발주 잔량은 바뀌지 않습니다."
      />

      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="발주 없이 입고"
        onSubmit={form.handleSubmit((values) => receive.mutate(values), onInvalid)}
      >
        {receive.isError && (
          <WorkError
            error={receive.error}
            fieldLabel={sentLineLabel(
              receive.variables.lines.map((l, i) => `${i + 1}번 줄 (${productLabel(l.product)})`),
              { counterpartyPartnerId: "거래처", tradeDocumentId: "관련 발주" },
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
            name="partner"
            render={({ field, fieldState }) => (
              <PartnerPicker
                label="거래처"
                required
                preferRole="SUPPLIER"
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
            error={!!errors.referenceNo}
            helperText={errors.referenceNo?.message}
          />
        </Stack>
        <Controller
          control={form.control}
          name="document"
          render={({ field }) => <PurchasePicker value={field.value} onChange={field.onChange} />}
        />
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
          <Controller
            control={form.control}
            name="reasonCode"
            render={({ field, fieldState }) => (
              <FormControl required sx={{ minWidth: 280 }} error={!!fieldState.error}>
                <InputLabel id="reason-code">사유 구분</InputLabel>
                <Select
                  labelId="reason-code"
                  label="사유 구분"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value)}
                >
                  {UNPLANNED_REASONS.map((r) => (
                    <MenuItem key={r.value} value={r.value}>
                      {r.label}
                    </MenuItem>
                  ))}
                </Select>
                {fieldState.error && <FormHelperText>{fieldState.error.message}</FormHelperText>}
              </FormControl>
            )}
          />
          <TextField
            label="사유"
            required
            sx={{ flexGrow: 1, minWidth: 320 }}
            {...form.register("reason")}
            error={!!errors.reason}
            helperText={errors.reason?.message}
          />
        </Stack>
        <LineEntryTable
          label="받을 품목"
          columns={[...COLUMNS, ...removeColumn(lines.fields.length)]}
          lines={lines.fields.map((item, index) => ({
            ...receiptLine(
              form,
              index,
              watched?.[index],
              lines.fields.length > 1 ? () => lines.remove(index) : undefined,
            ),
            key: item.id,
          }))}
        />
        <Box>
          <Button onClick={() => lines.append(EMPTY_LINE)}>줄 추가</Button>
        </Box>
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
          error={!!errors.note}
          helperText={errors.note?.message}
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
        <Box>
          <SubmitButton page busy={receive.isPending}>
            입고
          </SubmitButton>
        </Box>
      </Stack>
    </Box>
  );
}

/**
 * 관련 발주 고르기(선택). 지워지지 않은 매입·선발주 문서를 상태·거래처와 상관없이 문서번호로 찾는다
 * (완료·잔량 마감된 발주 뒤에 더 온 물건도 연결한다, #12).
 */
function PurchasePicker({
  value,
  onChange,
}: {
  value: TradeDocument | null;
  onChange: (value: TradeDocument | null) => void;
}) {
  const [input, setInput] = useState("");
  const [documentNo, setDocumentNo] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDocumentNo(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const query = { documentNo: documentNo || undefined, size: 20, sort: ["documentDate,desc"] };
  const documents = useTradeDocumentList({ ...query, tradeType: PURCHASE_SIDE });
  const options = documents.data?.items ?? [];

  return (
    <Autocomplete<TradeDocument>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={options}
      filterOptions={(o) => o}
      getOptionLabel={(d) =>
        `${tradeTypeLabel(d.tradeType)} ${d.documentNo ?? "(번호 없음)"} · ${d.partner?.partnerName ?? ""} · ${projectLabel(d.project)}`
      }
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(documents, "발주서·선발주가 없습니다")}
      sx={{ maxWidth: 640 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="관련 발주 (선택, 문서번호로 찾기)"
          helperText="출처로만 남고 발주 잔량은 바뀌지 않습니다"
        />
      )}
    />
  );
}

type FormApi = UseFormReturn<Form>;

const COLUMNS: LineColumn[] = [
  { key: "product", header: "제품", minWidth: 200 },
  { key: "location", header: "위치", width: { xs: 220, lg: 320 } },
  { key: "quantity", header: "수량", align: "right", width: QUANTITY_WIDTH, main: true },
];

/** 받을 줄. 시리얼 제품은 시리얼 칸을 줄 아래에 펼친다. */
function receiptLine(
  form: FormApi,
  index: number,
  line: LineForm | undefined,
  onRemove: (() => void) | undefined,
): EntryLine {
  const name = `${index + 1}번 줄`;
  const errors = form.formState.errors.lines?.[index];
  return {
    key: String(index),
    name,
    cells: {
      product: (
        <Controller
          control={form.control}
          name={`lines.${index}.product`}
          render={({ field, fieldState }) => (
            <ProductPicker
              required
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
      ),
      location: (
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="위치"
              required
              types={["INTERNAL"]}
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
          label="수량"
          unit={line?.product?.unit}
          required
          sx={QUANTITY_FIELD}
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity}
          helperText={errors?.quantity?.message}
        />
      ),
      remove: onRemove && <RemoveLineButton name={name} onRemove={onRemove} />,
    },
    detail: line?.product?.serialManaged ? (
      <Controller
        control={form.control}
        name={`lines.${index}.serials`}
        render={({ field: { ref, ...field } }) => (
          <SerialListField
            {...field}
            inputRef={ref}
            quantity={Number(line.quantity) || undefined}
          />
        )}
      />
    ) : undefined,
  };
}
