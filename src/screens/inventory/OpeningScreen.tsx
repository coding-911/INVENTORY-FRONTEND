import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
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
import { useState } from "react";
import { Controller, useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterCutoverChange, afterReversal, afterStockMove } from "../../api/invalidation";
import { formatDateTime } from "../common/lists";
import { today, useIdempotencyKey, WorkError } from "../common/work";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { CorrectionHeader, openingPrefill, useCorrectionReason } from "./correction";
import {
  STOCK_CONDITIONS,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  useCutover,
  type Cutover,
  type StockCondition,
  type StockTransaction,
} from "./inventory";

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
    stockCondition: z.enum(["AVAILABLE", "INSPECTION", "DEFECTIVE", "IN_REPAIR"]),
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

const openingSchema = z.object({
  note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
  lines: z.array(lineSchema).min(1),
});
type OpeningForm = z.infer<typeof openingSchema>;
type LineForm = OpeningForm["lines"][number];

const EMPTY_LINE: LineForm = {
  product: null,
  location: null,
  stockCondition: "AVAILABLE",
  quantity: "1",
  serials: "",
};

/**
 * S-84 초기 재고 넣기. 기준일을 정하고(STOCK_ADJUST), 기준일 날짜로 자사 재고를 넣는다(확정 사항 #53,
 * INV-58). 초기 재고를 넣으면 기준일은 잠긴다. 타사·대여처·고객사 현장 재고는 대차 기능(3단계) 뒤에
 * 넣는다(INV-60). 초기 단가는 금액 묶음에서 더한다.
 */
export function OpeningScreen() {
  const cutover = useCutover();
  const [editing, setEditing] = useState(false);
  const date = cutover.data?.cutoverDate;

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <Button component={Link} to={STOCK_PATH} sx={{ mb: 1 }}>
        ← 재고
      </Button>
      <Typography variant="h5" component="h1" gutterBottom>
        초기 재고 넣기
      </Typography>

      {cutover.isError && <Alert severity="error">{errorMessage(cutover.error)}</Alert>}
      {cutover.data && (
        <Paper component="section" variant="outlined" sx={{ p: 2, mb: 3 }} aria-label="기준일">
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <Typography sx={{ flexGrow: 1 }}>
              기준일: <b>{date ?? "정하지 않음"}</b>
              {cutover.data.locked && " (잠김)"}
              {cutover.data.setBy &&
                ` · ${cutover.data.setBy.name}, ${formatDateTime(cutover.data.setAt)}`}
            </Typography>
            <Button
              variant="outlined"
              disabled={cutover.data.locked}
              onClick={() => setEditing(true)}
            >
              기준일 정하기
            </Button>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            기준일은 보통 달의 마지막 날로 정합니다. 초기 재고는 모두 이 날짜로 들어가고, 초기
            재고를 넣거나 달을 마감하면 기준일을 바꿀 수 없습니다.
          </Typography>
        </Paper>
      )}
      {cutover.data && (
        <CutoverDialog open={editing} cutover={cutover.data} onClose={() => setEditing(false)} />
      )}

      {cutover.data && !date && <Alert severity="info">기준일을 먼저 정해 주세요.</Alert>}
      {date && date > today() && (
        <Alert severity="info">기준일({date})이 지나야 초기 재고를 넣을 수 있습니다.</Alert>
      )}
      {date && date <= today() && <OpeningEntry businessDate={date} />}
    </Box>
  );
}

function CutoverDialog({
  open,
  cutover,
  onClose,
}: {
  open: boolean;
  cutover: Cutover;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(cutover.cutoverDate ?? "");
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/inventory/cutover", {
          body: { cutoverDate: value, version: cutover.version ?? 0 },
        }),
      ),
    onSuccess: async () => {
      await afterCutoverChange(queryClient);
      onClose();
    },
  });

  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="cutover-title">
      <DialogTitle id="cutover-title">기준일 정하기</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {save.isError && <Alert severity="error">{errorMessage(save.error)}</Alert>}
          <TextField
            type="date"
            label="기준일"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            helperText="미래 날짜도 정할 수 있습니다. 그날이 지나야 초기 재고를 넣습니다"
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>취소</Button>
        <Button
          variant="contained"
          disabled={!value || save.isPending}
          onClick={() => save.mutate()}
        >
          저장
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * 초기 재고 정정. 날짜는 원래 처리 날짜(기준일)이고, 원래 값으로 채운 입력 칸을 연다. 같은 시리얼은 원래
 * 장비를 이어 쓴다(재고 원장 처리 규칙 10절).
 */
export function OpeningCorrection({
  correcting,
  product,
}: {
  correcting: StockTransaction;
  product: (id: string) => ProductChoice | null;
}) {
  return (
    <Box sx={{ maxWidth: 1100 }}>
      <CorrectionHeader transaction={correcting} title="초기 재고" />
      <OpeningEntry
        businessDate={correcting.businessDate ?? ""}
        correcting={correcting}
        product={product}
      />
    </Box>
  );
}

function defaultsOf(
  correcting: StockTransaction | undefined,
  product: (id: string) => ProductChoice | null,
): OpeningForm {
  if (!correcting) return { note: "", lines: [EMPTY_LINE] };
  return {
    note: correcting.note ?? "",
    lines: openingPrefill(correcting).map((line) => ({
      product: product(line.productId),
      location: line.location,
      stockCondition: line.stockCondition,
      quantity: String(line.quantity),
      serials: line.serials.join("\n"),
    })),
  };
}

function OpeningEntry({
  businessDate,
  correcting,
  product = () => null,
}: {
  businessDate: string;
  correcting?: StockTransaction;
  product?: (id: string) => ProductChoice | null;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const form = useForm<OpeningForm>({
    resolver: zodResolver(openingSchema),
    defaultValues: defaultsOf(correcting, product),
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });

  const open = useMutation({
    mutationFn: async (values: OpeningForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate,
        note: values.note.trim() || undefined,
        lines: values.lines.map((line) => {
          const quantity = Number(line.quantity);
          const serials = serialsOf(line.serials);
          return {
            productId: line.product!.id!,
            locationId: line.location!.id!,
            stockCondition: line.stockCondition,
            quantity,
            // 모르는 시리얼은 빈 칸으로 보내 미확인 장비로 만든다.
            serials: line.product?.serialManaged
              ? Array.from({ length: quantity }, (_, i) => ({ serialNo: serials[i] }))
              : undefined,
          };
        }),
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/inventory/opening/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        return result?.correction;
      }
      return unwrap(await api.POST("/api/v1/inventory/opening", { params, body }));
    },
    onSuccess: async (transaction) => {
      idempotency.renew();
      await (correcting ? afterReversal(queryClient) : afterStockMove(queryClient, true));
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, { replace: true });
    },
    onError: idempotency.afterError,
  });

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label={correcting ? "초기 재고 정정" : "초기 재고 넣기"}
      onSubmit={(e) => {
        const ok = correction.check();
        void form.handleSubmit((values) => {
          if (ok) open.mutate(values);
        })(e);
      }}
    >
      {open.isError && <WorkError error={open.error} />}
      {correction.field}
      <Typography>처리 날짜: {businessDate} (기준일)</Typography>
      {lines.fields.map((item, index) => (
        <OpeningLineFields
          key={item.id}
          form={form}
          index={index}
          onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
        />
      ))}
      <Box>
        <Button onClick={() => lines.append(EMPTY_LINE)}>줄 더하기</Button>
      </Box>
      <TextField label="메모" multiline minRows={2} {...form.register("note")} />
      <Box>
        <Button type="submit" variant="contained" disabled={open.isPending}>
          {correcting ? "정정" : "초기 재고 넣기"}
        </Button>
      </Box>
    </Stack>
  );
}

function OpeningLineFields({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<OpeningForm>;
  index: number;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const product = form.watch(`lines.${index}.product`);
  const location = form.watch(`lines.${index}.location`);
  const errors = form.formState.errors.lines?.[index];
  // 수리처 위치는 수리 중 상태로만, 자사 창고는 수리 중이 아닌 상태로만 넣는다.
  const repair = location?.locationType === "REPAIR";
  const conditions = STOCK_CONDITIONS.filter((c) => (c.value === "IN_REPAIR") === repair);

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
              types={["INTERNAL", "REPAIR"]}
              value={field.value}
              onChange={(next) => {
                field.onChange(next);
                const condition: StockCondition =
                  next?.locationType === "REPAIR" ? "IN_REPAIR" : "AVAILABLE";
                form.setValue(`lines.${index}.stockCondition`, condition);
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
              <InputLabel id={`condition-${index}`}>상태</InputLabel>
              <Select
                labelId={`condition-${index}`}
                label="상태"
                value={field.value}
                onChange={(e) => field.onChange(e.target.value)}
              >
                {conditions.map((c) => (
                  <MenuItem key={c.value} value={c.value}>
                    {c.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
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
