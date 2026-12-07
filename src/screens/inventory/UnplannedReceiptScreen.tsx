import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Autocomplete,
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
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Controller, useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterUnplannedReceipt } from "../../api/invalidation";
import { BusinessDateField, today, useIdempotencyKey, WorkError } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import {
  projectLabel,
  tradeTypeLabel,
  useTradeDocumentList,
  type TradeDocument,
} from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import {
  STOCK_PATH,
  TRANSACTIONS_PATH,
  UNPLANNED_REASONS,
  type UnplannedReason,
} from "./inventory";

const SEARCH_DELAY_MS = 300;

/** 시리얼 칸의 한 줄 = 시리얼 하나. 빈 줄은 무시한다. */
function serialsOf(text: string): string[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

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
    if (!/^[1-9]\d*$/.test(line.quantity)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "1 이상의 수량을 넣어 주세요" });
      return;
    }
    if (line.product?.serialManaged) {
      const serials = serialsOf(line.serials);
      if (serials.length > Number(line.quantity)) {
        ctx.addIssue({ code: "custom", path: ["serials"], message: "시리얼이 수량보다 많습니다" });
      } else if (new Set(serials).size !== serials.length) {
        ctx.addIssue({
          code: "custom",
          path: ["serials"],
          message: "같은 시리얼이 두 번 있습니다",
        });
      }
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
  const errors = form.formState.errors;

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
      void navigate(`${TRANSACTIONS_PATH}/${result?.transaction?.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <Button component={Link} to={STOCK_PATH} sx={{ mb: 1 }}>
        ← 재고
      </Button>
      <Typography variant="h5" component="h1" gutterBottom>
        발주 없이 입고
      </Typography>
      <Alert severity="info" sx={{ mb: 2 }}>
        검수 대기로 들어가고, 고른 승인자에게 확인 요청 알림이 갑니다. 관련 발주를 골라도 발주
        잔량은 바뀌지 않습니다.
      </Alert>

      <Stack
        component="form"
        noValidate
        spacing={2}
        aria-label="발주 없이 입고"
        onSubmit={form.handleSubmit((values) => receive.mutate(values))}
      >
        {receive.isError && <WorkError error={receive.error} />}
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
              <FormControl sx={{ minWidth: 280 }} error={!!fieldState.error}>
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
        {lines.fields.map((item, index) => (
          <LineFields
            key={item.id}
            form={form}
            index={index}
            onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
          />
        ))}
        <Box>
          <Button onClick={() => lines.append(EMPTY_LINE)}>줄 더하기</Button>
        </Box>
        <TextField
          label="메모"
          multiline
          minRows={2}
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
          <Button type="submit" variant="contained" disabled={receive.isPending}>
            입고
          </Button>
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
  const purchases = useTradeDocumentList({ ...query, tradeType: "PURCHASE" });
  const preOrders = useTradeDocumentList({ ...query, tradeType: "PRE_ORDER" });
  const options = useMemo(
    () => [...(purchases.data?.items ?? []), ...(preOrders.data?.items ?? [])],
    [purchases.data, preOrders.data],
  );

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
      loading={purchases.isFetching || preOrders.isFetching}
      noOptionsText="발주서·선발주가 없습니다"
      loadingText="찾는 중…"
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

function LineFields({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<Form>;
  index: number;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const product = form.watch(`lines.${index}.product`);
  const errors = form.formState.errors.lines?.[index];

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
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="위치"
              types={["INTERNAL"]}
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="수량"
          type="number"
          sx={{ width: 110 }}
          slotProps={{ htmlInput: { min: 1 } }}
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity}
          helperText={errors?.quantity?.message}
        />
        {product?.serialManaged && (
          <TextField
            label="시리얼 (한 줄에 하나)"
            multiline
            minRows={2}
            sx={{ minWidth: 240 }}
            {...form.register(`lines.${index}.serials`)}
            error={!!errors?.serials}
            helperText={errors?.serials?.message ?? "모르는 시리얼은 비워 두면 미확인으로 넣습니다"}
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
