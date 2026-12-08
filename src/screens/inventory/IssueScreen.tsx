import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  FormHelperText,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Controller, useFieldArray, useForm, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterIssue, afterReversal, productKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { BusinessDateField, today, useIdempotencyKey, WorkError } from "../common/work";
import { EquipmentPicker } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { productLabel } from "../product/ProductPicker";
import {
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  useTradeDocumentList,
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
import { STOCK_PATH, TRANSACTIONS_PATH, type StockTransaction } from "./inventory";

type IssueResult = components["schemas"]["IssueResponse"];

/** 창고 경유이고 잔량이 남은 품목만 출고한다(현장 직납·끝난 품목은 서버가 막는다). 정정은 원래 출고를
 * 취소한 수량만큼 잔량이 돌아온 것으로 본다. */
function issuable(line: TradeLine, prefill: Map<string, TradeLinePrefill>): boolean {
  const back = prefill.get(line.id ?? "")?.quantity ?? 0;
  return line.route === "WAREHOUSE" && (line.remainingQuantity ?? 0) + back > 0;
}

const lineSchema = z
  .object({
    tradeLineId: z.string(),
    lineNo: z.number(),
    productId: z.string(),
    product: z.string(),
    ordered: z.number(),
    remaining: z.number(),
    serialManaged: z.boolean(),
    quantity: z.string(),
    location: z.custom<Location | null>(),
    equipment: z.custom<Equipment[]>(),
    /** 정정하는 출고의 원래 장비(고르기 목록에 항상 보인다). */
    original: z.custom<Equipment[]>(),
  })
  .superRefine((line, ctx) => {
    // 시리얼 제품은 고른 장비 수가 수량이다.
    const quantity = line.serialManaged ? line.equipment.length : Number(line.quantity);
    if (!line.serialManaged) {
      if (line.quantity.trim() === "") return; // 이번에 내보내지 않는 품목
      if (!/^[1-9]\d*$/.test(line.quantity)) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: "1 이상의 수량을 넣어 주세요",
        });
        return;
      }
    } else if (quantity === 0) {
      return;
    }
    if (quantity > line.remaining) {
      ctx.addIssue({
        code: "custom",
        path: [line.serialManaged ? "equipment" : "quantity"],
        message: `잔량(${line.remaining})보다 많습니다`,
      });
    }
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
  });

type IssueFormLine = z.infer<typeof lineSchema>;

function isIssued(line: IssueFormLine): boolean {
  return line.serialManaged ? line.equipment.length > 0 : line.quantity.trim() !== "";
}

const issueSchema = z
  .object({
    businessDate: z.string().min(1, "납품일을 넣어 주세요"),
    place: z.string().max(300, "300자까지 넣을 수 있습니다"),
    referenceNo: z.string().max(100, "100자까지 넣을 수 있습니다"),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(lineSchema),
  })
  .refine((v) => v.lines.some(isIssued), {
    path: ["lines"],
    message: "내보낼 품목의 수량(시리얼 제품은 장비)을 하나 이상 넣어 주세요",
  });
type IssueForm = z.infer<typeof issueSchema>;

/**
 * S-60 창고 출고. 확정된 매출 문서를 고르고(주소 ?documentId=), 내보낼 품목마다 자사 창고 위치와 수량을
 * 넣는다. 그 위치의 정상 재고에서 나가고, 시리얼 제품은 장비를 고른다(고른 장비가 납품 완료가 된다).
 * 부분 출고가 된다. 끝나면 만든 납품 번호와 처리 묶음(S-49)을 보여 준다.
 */
export function IssueScreen({ correcting }: { correcting?: StockTransaction }) {
  const [search, setSearch] = useSearchParams();
  const documentId = search.get("documentId") ?? "";
  const [result, setResult] = useState<IssueResult | null>(null);

  if (correcting) {
    return (
      <Box sx={{ maxWidth: 1200 }}>
        <CorrectionHeader transaction={correcting} title="창고 출고" />
        <IssueForDocument
          documentId={correcting.source?.id ?? ""}
          correcting={correcting}
          onDone={() => undefined}
        />
      </Box>
    );
  }
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <Button component={Link} to={STOCK_PATH} sx={{ mb: 1 }}>
        ← 재고
      </Button>
      <Typography variant="h5" component="h1" gutterBottom>
        창고 출고
      </Typography>
      {result ? (
        <IssueDone result={result} onNext={() => setResult(null)} />
      ) : (
        <>
          <IssueDocumentPicker
            onChange={(id) => setSearch(id ? { documentId: id } : {}, { replace: true })}
          />
          {documentId && (
            <IssueForDocument key={documentId} documentId={documentId} onDone={setResult} />
          )}
        </>
      )}
    </Box>
  );
}

function IssueDone({ result, onNext }: { result: IssueResult; onNext: () => void }) {
  const delivery = result.delivery;
  return (
    <Stack spacing={2}>
      <Alert severity="success">
        납품 {delivery?.deliveryNo}을(를) 만들었습니다 · {delivery?.customer?.partnerName} ·{" "}
        {delivery?.deliveryDate}
      </Alert>
      <Stack direction="row" spacing={2}>
        <Button component={Link} to={`${TRANSACTIONS_PATH}/${result.transaction?.id}`}>
          처리 보기
        </Button>
        <Button component={Link} to={`${TRADE_DOCUMENTS_PATH}/${delivery?.salesDocument?.id}`}>
          매출 문서 보기
        </Button>
        <Button variant="contained" onClick={onNext}>
          이 문서에서 더 출고
        </Button>
      </Stack>
    </Stack>
  );
}

const SEARCH_DELAY_MS = 300;

/** 출고할 문서 고르기: 확정된 매출 문서 중 잔량이 남은 것을 문서번호로 찾는다. */
function IssueDocumentPicker({ onChange }: { onChange: (id: string | null) => void }) {
  const [input, setInput] = useState("");
  const [documentNo, setDocumentNo] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDocumentNo(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const sales = useTradeDocumentList({
    tradeType: "SALES",
    status: ["CONFIRMED"],
    hasRemaining: true,
    documentNo: documentNo || undefined,
    size: 20,
    sort: ["documentDate,desc"],
  });

  return (
    <Autocomplete<TradeDocument>
      onChange={(_, next) => onChange(next?.id ?? null)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={sales.data?.items ?? []}
      filterOptions={(o) => o}
      getOptionLabel={(d) =>
        `${tradeTypeLabel(d.tradeType)} ${d.documentNo ?? "(번호 없음)"} · ${d.partner?.partnerName ?? ""} · ${projectLabel(d.project)}`
      }
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={sales.isFetching}
      noOptionsText="잔량이 남은 확정 매출 문서가 없습니다"
      loadingText="찾는 중…"
      sx={{ maxWidth: 640, mb: 2 }}
      renderInput={(params) => <TextField {...params} label="매출 문서 (문서번호로 찾기)" />}
    />
  );
}

function IssueForDocument({
  documentId,
  correcting,
  onDone,
}: {
  documentId: string;
  correcting?: StockTransaction;
  onDone: (result: IssueResult) => void;
}) {
  const document = useTradeDocument(documentId);
  const prefill = useMemo(
    () => (correcting ? tradeLinePrefill(correcting) : new Map<string, TradeLinePrefill>()),
    [correcting],
  );
  const lines = (document.data?.lines ?? []).filter((line) => issuable(line, prefill));
  // 시리얼 관리 여부는 문서 품목에 없어 제품 상세에서 읽는다(제품 상세 캐시를 같이 쓴다).
  const products = useQueries({
    queries: [...new Set(lines.map((line) => line.product?.id ?? ""))].map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });

  if (document.isPending || products.some((p) => p.isPending)) return <CircularProgress />;
  if (document.isError) return <Alert severity="error">{errorMessage(document.error)}</Alert>;
  const failed = products.find((p) => p.isError);
  if (failed) return <Alert severity="error">{errorMessage(failed.error)}</Alert>;

  const doc = document.data;
  const title = `${tradeTypeLabel(doc.tradeType)} ${doc.documentNo ?? "(번호 없음)"}`;
  const open = doc.status === "CONFIRMED" || (!!correcting && doc.status === "COMPLETED");
  if (doc.tradeType !== "SALES" || !open || lines.length === 0) {
    return (
      <Alert severity="info">
        {title}은(는) 출고할 품목이 없습니다. 확정된 매출 문서의 창고 경유 품목 중 잔량이 남은 것만
        출고합니다.
      </Alert>
    );
  }
  const serialManaged = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  return (
    <IssueEntry
      document={doc}
      title={title}
      lines={lines}
      serialManaged={(id) => serialManaged.get(id) ?? false}
      onDone={onDone}
      correcting={correcting}
      prefill={prefill}
    />
  );
}

function IssueEntry({
  document,
  title,
  lines,
  serialManaged,
  onDone,
  correcting,
  prefill,
}: {
  document: TradeDocument;
  title: string;
  lines: TradeLine[];
  serialManaged: (productId: string | undefined) => boolean;
  onDone: (result: IssueResult) => void;
  correcting?: StockTransaction;
  prefill: Map<string, TradeLinePrefill>;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const form = useForm<IssueForm>({
    resolver: zodResolver(issueSchema),
    defaultValues: {
      businessDate: correcting?.businessDate ?? today(),
      place: "",
      referenceNo: correcting?.referenceNo ?? "",
      note: correcting?.note ?? "",
      lines: lines.map((line) => {
        const before = prefill.get(line.id ?? "");
        const serial = serialManaged(line.product?.id);
        return {
          tradeLineId: line.id ?? "",
          lineNo: line.lineNo ?? 0,
          productId: line.product?.id ?? "",
          product: productLabel(line.product),
          ordered: line.quantity ?? 0,
          remaining: (line.remainingQuantity ?? 0) + (before?.quantity ?? 0),
          serialManaged: serial,
          quantity: before && !serial ? String(before.quantity) : "",
          location: before?.location ?? null,
          equipment: before?.equipment ?? [],
          original: before?.equipment ?? [],
        };
      }),
    },
  });
  const fields = useFieldArray({ control: form.control, name: "lines" });
  const [allLocation, setAllLocation] = useState<Location | null>(null);

  const issue = useMutation({
    mutationFn: async (values: IssueForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate: values.businessDate,
        tradeDocumentId: document.id!,
        place: values.place.trim() || undefined,
        referenceNo: values.referenceNo.trim() || undefined,
        note: values.note.trim() || undefined,
        lines: values.lines.filter(isIssued).map((line) => ({
          tradeLineId: line.tradeLineId,
          locationId: line.location!.id!,
          quantity: line.serialManaged ? line.equipment.length : Number(line.quantity),
          equipmentIds: line.serialManaged ? line.equipment.map((e) => e.id!) : undefined,
        })),
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/delivery/issue/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        // 정정은 새 출고 처리 상세로 간다(새 납품 회차는 그 처리에 딸린다).
        return { delivery: result?.delivery, transaction: result?.correction } as IssueResult;
      }
      return unwrap(await api.POST("/api/v1/delivery/issue", { params, body }));
    },
    onSuccess: async (result) => {
      idempotency.renew();
      if (correcting) {
        await afterReversal(queryClient);
        void navigate(`${TRANSACTIONS_PATH}/${result?.transaction?.id}`, { replace: true });
        return;
      }
      await afterIssue(queryClient, document.id!);
      onDone(result!);
    },
    onError: idempotency.afterError,
  });

  const linesError =
    form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label={correcting ? "창고 출고 정정" : "창고 출고"}
      onSubmit={(e) => {
        const ok = correction.check();
        void form.handleSubmit((values) => {
          if (ok) issue.mutate(values);
        })(e);
      }}
    >
      <Typography>
        <Link to={`${TRADE_DOCUMENTS_PATH}/${document.id}`}>{title}</Link> · 납품처{" "}
        {document.partner?.partnerName} · {projectLabel(document.project)}
      </Typography>
      {issue.isError && <IssueError error={issue.error} />}
      {correction.field}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <Controller
          control={form.control}
          name="businessDate"
          render={({ field, fieldState }) => (
            <BusinessDateField
              label="납품일"
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="납품 장소"
          sx={{ minWidth: 280 }}
          {...form.register("place")}
          error={!!form.formState.errors.place}
          helperText={
            form.formState.errors.place?.message ??
            (correcting ? "정정하면 납품 회차가 새로 생깁니다. 장소를 다시 넣어 주세요" : undefined)
          }
        />
        <TextField
          label="거래명세서 번호"
          {...form.register("referenceNo")}
          error={!!form.formState.errors.referenceNo}
          helperText={form.formState.errors.referenceNo?.message}
        />
        <LocationPicker
          label="모든 품목 위치"
          types={["INTERNAL"]}
          value={allLocation}
          onChange={(next) => {
            setAllLocation(next);
            fields.fields.forEach((_, i) => {
              form.setValue(`lines.${i}.location`, next);
              form.setValue(`lines.${i}.equipment`, []);
              form.setValue(`lines.${i}.original`, []);
            });
          }}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        이번에 내보낼 품목만 수량을 넣습니다(시리얼 제품은 장비를 고릅니다). 고른 위치의 정상
        재고에서 나갑니다. 비워 둔 품목은 출고하지 않습니다.
      </Typography>
      {linesError && <Alert severity="error">{linesError}</Alert>}
      {fields.fields.map((item, index) => (
        <IssueLineFields key={item.id} form={form} index={index} projectId={document.project?.id} />
      ))}
      <TextField label="메모" multiline minRows={2} {...form.register("note")} />
      <Box>
        <Button type="submit" variant="contained" disabled={issue.isPending}>
          {correcting ? "정정" : "출고"}
        </Button>
      </Box>
    </Stack>
  );
}

// 품목 정보는 폼 값에서 읽는다. 출고가 끝나면 문서를 다시 읽어 내보낼 품목이 줄어든다.
function IssueLineFields({
  form,
  index,
  projectId,
}: {
  form: UseFormReturn<IssueForm>;
  index: number;
  projectId?: string;
}) {
  const values = form.watch(`lines.${index}`);
  const errors = form.formState.errors.lines?.[index];
  const name = `${values.lineNo}번 품목`;

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={name}>
      <Typography sx={{ mb: 1 }}>
        {values.lineNo}. {values.product} · 수량 {values.ordered} · 잔량 <b>{values.remaining}</b>
        {values.serialManaged && " · 시리얼 관리"}
      </Typography>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <Controller
          control={form.control}
          name={`lines.${index}.location`}
          render={({ field, fieldState }) => (
            <LocationPicker
              label="위치"
              types={["INTERNAL"]}
              value={field.value}
              onChange={(next) => {
                field.onChange(next);
                // 장비는 위치에 딸리므로 위치를 바꾸면 다시 고른다(원래 장비도 그 위치 것이다).
                form.setValue(`lines.${index}.equipment`, []);
                form.setValue(`lines.${index}.original`, []);
              }}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        {values.serialManaged ? (
          <Controller
            control={form.control}
            name={`lines.${index}.equipment`}
            render={({ field, fieldState }) => (
              <Box>
                <EquipmentPicker
                  label="내보낼 장비"
                  original={values.original}
                  projectId={projectId}
                  productId={values.productId}
                  locationId={values.location?.id}
                  stockCondition="AVAILABLE"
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
          <TextField
            label="내보낼 수량"
            type="number"
            sx={{ width: 140 }}
            slotProps={{ htmlInput: { min: 1, max: values.remaining } }}
            {...form.register(`lines.${index}.quantity`)}
            error={!!errors?.quantity}
            helperText={errors?.quantity?.message}
          />
        )}
      </Stack>
    </Paper>
  );
}

interface ExceedsDetails {
  lineNo?: number;
  remaining?: number;
  requested?: number;
}

/** 잔량 초과는 어느 품목인지 함께 알린다(API "창고 출고"). */
function IssueError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === "DELIVERY_EXCEEDS_REMAINING") {
    const d = (error.details ?? {}) as ExceedsDetails;
    return (
      <Alert severity="error">
        {d.lineNo}번 품목: 잔량 {d.remaining}개인데 {d.requested}개를 내보내려 했습니다. 문서를 다시
        보고 수량을 줄여 주세요.
      </Alert>
    );
  }
  return <WorkError error={error} />;
}
