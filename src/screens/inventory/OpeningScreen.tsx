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
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Can } from "../../auth/can";
import { OPENING_COSTS_PATH } from "../cost/prices";
import { z } from "zod";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import {
  afterCutoverChange,
  afterReversal,
  afterStockMove,
  loanKeys,
  productKeys,
} from "../../api/invalidation";
import { loanTitle, LOANS_PATH, movableQuantity, useLoan, type Loan } from "../loan/loans";
import { formatDateTime } from "../common/lists";
import { today, useIdempotencyKey, WorkError } from "../common/work";
import { ProductPicker, productLabel, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location, LocationType } from "../warehouse/warehouses";
import { CorrectionHeader, openingPrefill, useCorrectionReason } from "./correction";
import {
  STOCK_CONDITIONS,
  TRANSACTIONS_PATH,
  useCutover,
  type Cutover,
  type StockCondition,
  type StockTransaction,
} from "./inventory";
import { HubTabs, PageHeader } from "../common/PageHeader";
import { ADMIN_HUB } from "../common/menu";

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
    /** 대차에 연결해 넣을 때 고른 대차 품목. 제품은 그 품목의 제품이다. */
    loanLineId: z.string(),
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
  loanLineId: "",
};

/**
 * S-84 초기 재고 넣기. 기준일을 정하고(STOCK_ADJUST), 기준일 날짜로 자사 재고를 넣는다(확정 사항 #53,
 * INV-58). 초기 재고를 넣으면 기준일은 잠긴다. 타사 소유·대여처·고객사 현장 재고는 기준일 전 대차 문서 상세(S-72)의
 * "초기 재고 넣기"로 열어(?loanId=) 그 대차 품목에 연결해 넣는다(대차 문서 하나씩, INV-60). 초기 단가는 COST_VIEW에게
 * "초기 단가"(S-84-cost)로 보인다.
 */
export function OpeningScreen() {
  const cutover = useCutover();
  const [search] = useSearchParams();
  const loanId = search.get("loanId") ?? "";
  const [editing, setEditing] = useState(false);
  const date = cutover.data?.cutoverDate;

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        title="초기 재고"
        actions={
          <Can need="COST_VIEW">
            <Button variant="outlined" component={Link} to={OPENING_COSTS_PATH}>
              초기 단가
            </Button>
          </Can>
        }
      />
      <HubTabs hub={ADMIN_HUB} />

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
      {date && date <= today() && !loanId && <OpeningEntry businessDate={date} />}
      {date && date <= today() && loanId && <LoanOpening businessDate={date} loanId={loanId} />}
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

/** 기준일 전 대차의 재고를 그 대차 품목에 연결해 넣는다. 품목 제품의 시리얼 관리 여부는 제품 상세에서 읽는다. */
function LoanOpening({ businessDate, loanId }: { businessDate: string; loanId: string }) {
  const loan = useLoan(loanId);
  const ids = [...new Set((loan.data?.lines ?? []).map((l) => l.product?.id ?? ""))];
  const products = useQueries({
    queries: ids.map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });
  if (loan.isPending || products.some((p) => p.isPending)) return null;
  const failed = loan.isError ? loan : products.find((p) => p.isError);
  if (failed) return <Alert severity="error">{errorMessage(failed.error)}</Alert>;
  const doc = loan.data!;
  const link = <Link to={`${LOANS_PATH}/${doc.id}`}>{loanTitle(doc)}</Link>;
  if (!doc.preCutover || doc.status !== "OPEN" || doc.deletedAt) {
    return (
      <Alert severity="info">
        {link}은(는) 진행 중인 기준일 전 대차가 아니라 초기 재고를 연결할 수 없습니다.
      </Alert>
    );
  }
  const productOf = (id?: string) => products.find((p) => p.data?.id === id)?.data ?? null;
  return (
    <>
      <Alert severity="info" sx={{ mb: 2 }}>
        {link} · {doc.partner?.partnerName}의 재고를 넣습니다.{" "}
        {doc.direction === "IN"
          ? "그 업체 소유로 자사 창고·수리처에 넣습니다(원물 반환이면 고객사 현장도)."
          : "자사 소유로 그 업체의 대여처 위치에 넣습니다."}{" "}
        대차 품목의 {doc.direction === "IN" ? "받은" : "내보낸"} 수량이 오릅니다.
      </Alert>
      <OpeningEntry key={doc.id} businessDate={businessDate} loan={doc} product={productOf} />
    </>
  );
}

/** 대차에 연결해 넣을 수 있는 위치 종류. 차입은 자사 창고·수리처(③은 고객사 현장도), 대여는 대여처. */
function loanLocationTypes(loan: Loan): LocationType[] {
  if (loan.direction === "OUT") return ["LOAN_OUT"];
  return loan.settlementMethod === "RETURN_ORIGINAL"
    ? ["INTERNAL", "REPAIR", "CUSTOMER_SITE"]
    : ["INTERNAL", "REPAIR"];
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
      loanLineId: "",
    })),
  };
}

function OpeningEntry({
  businessDate,
  correcting,
  loan,
  product = () => null,
}: {
  businessDate: string;
  correcting?: StockTransaction;
  loan?: Loan;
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
            // 차입은 빌려준 업체 소유, 대여는 자사 소유(기본)다.
            ownerType: loan
              ? loan.direction === "IN"
                ? ("THIRD_PARTY" as const)
                : ("OWN" as const)
              : undefined,
            ownerPartnerId: loan?.direction === "IN" ? loan.partner?.id : undefined,
            loanLineId: line.loanLineId || undefined,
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
      if (loan) await queryClient.invalidateQueries({ queryKey: loanKeys.all });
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
          loan={loan}
          product={product}
          onRemove={lines.fields.length > 1 ? () => lines.remove(index) : undefined}
        />
      ))}
      <Box>
        <Button onClick={() => lines.append(EMPTY_LINE)}>줄 추가</Button>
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
  loan,
  product: productOf,
  onRemove,
}: {
  form: UseFormReturn<OpeningForm>;
  index: number;
  loan?: Loan;
  product: (id: string) => ProductChoice | null;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const product = form.watch(`lines.${index}.product`);
  const location = form.watch(`lines.${index}.location`);
  const errors = form.formState.errors.lines?.[index];
  const loanLineId = form.watch(`lines.${index}.loanLineId`);
  // 수리처 위치는 수리 중 상태로만, 대여처·고객사 현장은 정상으로만, 자사 창고는 수리 중이 아닌 상태로만 넣는다.
  const repair = location?.locationType === "REPAIR";
  const external =
    location?.locationType === "LOAN_OUT" || location?.locationType === "CUSTOMER_SITE";
  const conditions = STOCK_CONDITIONS.filter((c) =>
    external ? c.value === "AVAILABLE" : (c.value === "IN_REPAIR") === repair,
  );
  const loanLines = (loan?.lines ?? []).filter((l) => movableQuantity(l) > 0);

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={`${n}번 줄`}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        {loan ? (
          <FormControl sx={{ minWidth: 260 }} error={!!errors?.product}>
            <InputLabel id={`loan-line-${index}`}>대차 품목</InputLabel>
            <Select
              labelId={`loan-line-${index}`}
              label="대차 품목"
              value={loanLineId}
              onChange={(e) => {
                const line = loanLines.find((l) => l.id === e.target.value);
                form.setValue(`lines.${index}.loanLineId`, e.target.value);
                form.setValue(`lines.${index}.product`, productOf(line?.product?.id ?? ""));
              }}
            >
              {loanLines.map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.lineNo}. {productLabel(l.product)} · 남은 {movableQuantity(l)}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {errors?.product ? "대차 품목을 골라 주세요" : undefined}
            </FormHelperText>
          </FormControl>
        ) : (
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
        )}
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="위치"
              types={loan ? loanLocationTypes(loan) : ["INTERNAL", "REPAIR"]}
              partnerId={loan?.direction === "OUT" ? loan.partner?.id : undefined}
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
