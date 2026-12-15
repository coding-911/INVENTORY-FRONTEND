import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterTradeDocumentChange, tradeDocumentKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useCan } from "../../auth/can";
import { setFieldErrors } from "../common/forms";
import { today, WorkError, preventEnterSubmit } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "./ProjectPicker";
import { PageHeader } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";
import { readLatest } from "../common/useEditForm";
import {
  documentStatusLabel,
  preferredRole,
  processedOf,
  PROJECTS_PATH,
  ROUTES,
  TRADE_DOCUMENTS_PATH,
  TRADE_TYPES,
  tradeTypeLabel,
  useProject,
  useTradeDocument,
  type TradeDocument,
  type TradeRoute,
  type TradeType,
} from "./projects";

type CreateBody = components["schemas"]["TradeDocumentCreateRequest"];
type UpdateBody = components["schemas"]["TradeDocumentUpdateRequest"];

const WHOLE = /^\d+$/;

const lineSchema = z
  .object({
    id: z.string().optional(),
    lineNo: z.number().optional(),
    product: z.custom<ProductChoice | null>(),
    quantity: z.string(),
    route: z.enum(["WAREHOUSE", "DIRECT"]),
    note: z.string(),
    opening: z.string(),
    // 처리된 수량(기준일 이전 처리 + 처리 + 마감). 줄일 수 있는 하한이고, 0보다 크면 제품을 바꾸거나 뺄 수 없다.
    processed: z.number(),
    // 기준일 이전 처리를 뺀 처리 + 마감. 기준일 이전 처리 수량을 바꿀 때의 하한 계산에 쓴다.
    otherProcessed: z.number(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!/^[1-9]\d*$/.test(line.quantity)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "1 이상의 수량을 넣어 주세요" });
      return;
    }
    if (!WHOLE.test(line.opening)) {
      ctx.addIssue({ code: "custom", path: ["opening"], message: "0 이상의 수량을 넣어 주세요" });
      return;
    }
    const quantity = Number(line.quantity);
    const opening = Number(line.opening);
    if (quantity < line.otherProcessed + opening) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `처리된 수량(${line.otherProcessed + opening})보다 적을 수 없습니다`,
      });
    }
  });

const documentSchema = z.object({
  tradeType: z.enum(["PURCHASE", "SALES", "PRE_ORDER"]),
  project: z.custom<ProjectChoice | null>().refine((v): boolean => !!v, "프로젝트를 골라 주세요"),
  partner: z.custom<PartnerChoice | null>().refine((v): boolean => !!v, "거래처를 골라 주세요"),
  documentNo: z.string().trim().max(50, "50자까지 넣을 수 있습니다"),
  documentDate: z.string().min(1, "문서일을 넣어 주세요"),
  note: z.string(),
  lines: z.array(lineSchema),
});
type DocumentForm = z.infer<typeof documentSchema>;
type LineForm = DocumentForm["lines"][number];

const EMPTY_LINE: LineForm = {
  product: null,
  quantity: "1",
  route: "WAREHOUSE",
  note: "",
  opening: "0",
  processed: 0,
  otherProcessed: 0,
};

/**
 * S-33 거래 문서 등록. ?projectId=로 프로젝트를, ?tradeType=으로 구분을 미리 고를 수 있다. 프로젝트에서
 * 왔으면 뒤로 가기는 그 프로젝트 상세(S-31)다.
 */
export function TradeDocumentCreateScreen() {
  const [search] = useSearchParams();
  const projectId = search.get("projectId") ?? "";
  const project = useProject(projectId);
  const tradeType = TRADE_TYPES.find((t) => t.value === search.get("tradeType"))?.value;

  const initial: DocumentForm = {
    tradeType: tradeType ?? "PURCHASE",
    // 진행 중인 프로젝트만 문서를 받는다.
    project: project.data?.status === "ACTIVE" ? project.data : null,
    partner: null,
    documentNo: "",
    documentDate: today(),
    note: "",
    lines: [EMPTY_LINE],
  };
  const back =
    projectId && project.data
      ? { to: `${PROJECTS_PATH}/${projectId}`, label: "프로젝트 상세" }
      : undefined;
  // 프로젝트를 못 읽어도 비워 두고 연다. 읽은 것이 없으면 다시 읽을 때마다 isPending이 되므로, 연 폼을 내리지 않게 붙잡는다.
  const opened = useOpened(
    projectId,
    projectId && project.isPending ? undefined : { initial, back },
    true,
  );
  return opened ? <DocumentFormBody {...opened} /> : <CircularProgress />;
}

/** S-33 거래 문서 수정. 상태별로 고칠 수 있는 것이 다르다(원장 규칙 11절). */
export function TradeDocumentEditScreen() {
  const { id = "" } = useParams();
  const document = useTradeDocument(id);
  const editable =
    !!document.data && !document.data.deletedAt && document.data.status !== "CANCELLED";
  // 연 뒤에 다시 읽어 고칠 수 없게 됐으면 폼 위에 알리기만 하고 넣던 값은 그대로 둔다.
  const opened = useOpened(id, editable ? document.data : undefined, !document.isFetching);

  return (
    <QueryState
      query={document}
      opened={!!opened}
      notFound="없는 거래 문서입니다."
      back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
    >
      {(doc) => (
        <>
          {!editable && (
            <Stack spacing={2} sx={{ alignItems: "flex-start", mb: 2 }}>
              <Alert severity="info">
                {doc.deletedAt
                  ? "삭제된 문서는 고칠 수 없습니다."
                  : "취소된 문서는 고칠 수 없습니다."}
              </Alert>
              <Button component={Link} to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                문서 상세
              </Button>
            </Stack>
          )}
          {opened && <DocumentFormBody key={id} initial={toForm(opened)} document={opened} />}
        </>
      )}
    </QueryState>
  );
}

function toForm(doc: TradeDocument): DocumentForm {
  return {
    tradeType: doc.tradeType ?? "PURCHASE",
    project: doc.project ?? null,
    partner: doc.partner ?? null,
    documentNo: doc.documentNo ?? "",
    documentDate: doc.documentDate ?? "",
    note: doc.note ?? "",
    lines: (doc.lines ?? []).map((line) => ({
      id: line.id,
      lineNo: line.lineNo,
      product: line.product ?? null,
      quantity: String(line.quantity ?? 0),
      route: line.route ?? "WAREHOUSE",
      note: line.note ?? "",
      opening: String(line.openingFulfilledQuantity ?? 0),
      processed: processedOf(line),
      otherProcessed: processedOf(line) - (line.openingFulfilledQuantity ?? 0),
    })),
  };
}

/** 서버 칸 이름 → 폼 칸 이름. 품목 칸(lines[i].…)은 WorkError가 줄 번호와 함께 보여 준다. */
const SERVER_FIELDS: Record<string, keyof DocumentForm> = {
  projectId: "project",
  partnerId: "partner",
};

function DocumentFormBody(props: {
  initial: DocumentForm;
  document?: TradeDocument;
  back?: { to: string; label: string };
}) {
  // 폼을 연 때의 문서를 붙잡는다. 화면에 돌아올 때 다시 받아 온 문서의 version을 쓰면 다른 사람이 먼저 고친 것을
  // 충돌 없이 덮어쓴다. "다시 불러오기"로만 새 문서로 바꾸고, 그때 고치던 값도 새 문서로 되돌린다.
  const [{ initial, document, back }, setBase] = useState(props);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canCorrect = useCan("RECORD_CORRECT");
  const canAdjust = useCan("STOCK_ADJUST");
  const form = useForm<DocumentForm>({
    resolver: zodResolver(documentSchema),
    defaultValues: initial,
  });
  const lines = useFieldArray({ control: form.control, name: "lines", keyName: "key" });
  const tradeType = useWatch({ control: form.control, name: "tradeType" });
  const status = document?.status;
  const editing = !!document;
  // 등록할 때 매출 문서의 거래처는 거의 늘 프로젝트 고객사라, 비어 있으면 미리 넣는다. 바꿀 수 있다.
  const chosenProject = useWatch({ control: form.control, name: "project" });
  const customer = useProject(editing ? "" : (chosenProject?.id ?? "")).data?.customer;
  useEffect(() => {
    if (editing || tradeType !== "SALES" || !customer?.id || form.getValues("partner")) return;
    form.setValue("partner", { id: customer.id, partnerName: customer.partnerName });
  }, [editing, tradeType, customer?.id, customer?.partnerName, form]);
  const hasProcessing = initial.lines.some((line) => line.processed > 0);
  // 완료 문서는 메모만 고친다. 확정 문서의 거래처·프로젝트는 RECORD_CORRECT가 있고 처리가 없을 때만.
  const noteOnly = status === "COMPLETED";
  const headLocked = noteOnly || (status === "CONFIRMED" && (!canCorrect || hasProcessing));
  const showOpening = editing && canAdjust && !noteOnly;

  const save = useMutation({
    mutationFn: async (values: DocumentForm) => {
      if (!document) {
        return unwrap(
          await api.POST("/api/v1/project/trade-document", { body: toCreateBody(values) }),
        );
      }
      return unwrap(
        await api.PATCH("/api/v1/project/trade-document/{id}", {
          params: { path: { id: document.id! } },
          body: toUpdateBody(initial, values, document.version!, noteOnly),
        }),
      );
    },
    onSuccess: async (saved) => {
      await afterTradeDocumentChange(queryClient, saved?.id);
      void navigate(`${TRADE_DOCUMENTS_PATH}/${saved?.id}`, { replace: editing });
    },
    onError: (error) => {
      setFieldErrors(form, error);
      if (error instanceof ApiError) {
        for (const e of error.fieldErrors) {
          const field = SERVER_FIELDS[e.field];
          if (field) form.setError(field, { message: e.message });
        }
      }
    },
  });

  async function reload() {
    if (!document) return;
    const fresh = await readLatest<TradeDocument>(
      queryClient,
      tradeDocumentKeys.detail(document.id!),
    );
    // 못 읽었으면 넣던 값과 오류를 그대로 둔다. 다시 누를 수 있다.
    if (!fresh) return;
    save.reset();
    setBase({ initial: toForm(fresh), document: fresh, back });
    form.reset(toForm(fresh));
  }

  const title = editing
    ? `${tradeTypeLabel(document.tradeType)} ${document.documentNo ?? ""} 수정`.replace(/\s+/g, " ")
    : "거래 문서 등록";

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={
          editing
            ? { to: `${TRADE_DOCUMENTS_PATH}/${document.id}`, label: "문서 상세" }
            : (back ?? { to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" })
        }
        title={title}
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label={editing ? "거래 문서 수정" : "거래 문서 등록"}
        onSubmit={form.handleSubmit((values) => save.mutate(values))}
      >
        {editing && <EditHelp status={status!} headLocked={headLocked} canCorrect={canCorrect} />}
        {save.isError && <SaveError error={save.error} onReload={() => void reload()} />}
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
          {!editing && (
            <Controller
              control={form.control}
              name="tradeType"
              render={({ field }) => (
                <TextField
                  select
                  label="구분"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as TradeType)}
                  sx={{ minWidth: 140 }}
                >
                  {TRADE_TYPES.map((t) => (
                    <MenuItem key={t.value} value={t.value}>
                      {t.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          )}
          <Controller
            control={form.control}
            name="project"
            render={({ field, fieldState }) => (
              <ProjectPicker
                value={field.value}
                onChange={field.onChange}
                disabled={headLocked}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
          <Box sx={{ minWidth: 260 }}>
            <Controller
              control={form.control}
              name="partner"
              render={({ field, fieldState }) => (
                <PartnerPicker
                  label="거래처"
                  preferRole={preferredRole(tradeType)}
                  value={field.value}
                  onChange={field.onChange}
                  disabled={headLocked}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
              )}
            />
          </Box>
        </Stack>
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
          <TextField
            label="문서번호"
            {...form.register("documentNo")}
            error={!!form.formState.errors.documentNo}
            helperText={
              form.formState.errors.documentNo?.message ?? "거래처가 준 번호. 없으면 비워 둡니다"
            }
            slotProps={{ htmlInput: { readOnly: noteOnly } }}
          />
          <TextField
            type="date"
            label="문서일"
            {...form.register("documentDate")}
            error={!!form.formState.errors.documentDate}
            helperText={form.formState.errors.documentDate?.message}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { readOnly: noteOnly } }}
          />
        </Stack>

        <Typography variant="h6" component="h2">
          품목
        </Typography>
        {lines.fields.map((item, index) => (
          <LineFields
            key={item.key}
            form={form}
            index={index}
            readOnly={noteOnly}
            showOpening={showOpening}
            onRemove={() => lines.remove(index)}
          />
        ))}
        {lines.fields.length === 0 && (
          <Typography color="text.secondary">
            품목이 없습니다. 확정하려면 품목이 있어야 합니다.
          </Typography>
        )}
        {!noteOnly && (
          <Box>
            <Button onClick={() => lines.append(EMPTY_LINE)}>품목 추가</Button>
          </Box>
        )}
        <TextField label="메모" multiline minRows={2} {...form.register("note")} />
        <Box>
          <Button type="submit" variant="contained" disabled={save.isPending}>
            {editing ? "저장" : "등록"}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}

function EditHelp({
  status,
  headLocked,
  canCorrect,
}: {
  status: NonNullable<TradeDocument["status"]>;
  headLocked: boolean;
  canCorrect: boolean;
}) {
  const text =
    status === "DRAFT"
      ? "작성 중인 문서는 모두 고칠 수 있습니다. 재고는 확정하고 처리해야 바뀝니다."
      : status === "COMPLETED"
        ? "완료된 문서는 메모만 고칠 수 있습니다."
        : [
            "확정 문서는 품목 추가·수량 늘리기·날짜를 고칠 수 있고, 모든 변경은 이력에 남습니다.",
            "처리된 수량보다 적게 줄이거나 처리된 품목의 제품을 바꾸거나 뺄 수 없습니다.",
            headLocked
              ? canCorrect
                ? "처리된 것이 있어 거래처·프로젝트는 바꿀 수 없습니다."
                : "거래처·프로젝트는 기록 정정 권한이 있어야 바꿀 수 있습니다."
              : "",
          ]
            .filter(Boolean)
            .join(" ");
  return (
    <Alert severity="info">
      {documentStatusLabel(status)} 문서. {text}
    </Alert>
  );
}

interface DuplicateDetails {
  id?: string;
  documentNo?: string;
  status?: NonNullable<TradeDocument["status"]>;
  deleted?: boolean;
}

interface ReduceDetails {
  lineNo?: number;
  processedQuantity?: number;
  /** 예정 배정이 걸린 품목만 */
  plannedQuantity?: number;
}

/** 예정 배정이 걸린 품목을 뺐으면(HAS_PLANNED) 서버가 칸을 "lines"로 준다. */
function saveFieldLabel(field: string): string {
  const match = /^lines\[(\d+)]/.exec(field);
  if (match) return `${Number(match[1]) + 1}번 줄`;
  return field === "lines" ? "품목" : field;
}

/** 저장 실패 안내. 문서번호가 겹치면 기존 문서로 가는 길을, 수량을 너무 줄였으면 어느 품목인지 보여 준다. */
function SaveError({ error, onReload }: { error: unknown; onReload: () => void }) {
  if (!(error instanceof ApiError)) {
    return <WorkError error={error} />;
  }
  if (error.code === "VERSION_CONFLICT") {
    return (
      <Alert
        severity="error"
        action={
          <Button color="inherit" size="small" onClick={onReload}>
            최신 내용 다시 보기
          </Button>
        }
      >
        {error.message}
      </Alert>
    );
  }
  if (error.code === "DOCUMENT_NO_DUPLICATE" && error.details) {
    const existing = error.details as DuplicateDetails;
    return (
      <Alert severity="error">
        {error.message}{" "}
        <Link to={`${TRADE_DOCUMENTS_PATH}/${existing.id}`}>
          {existing.documentNo} (
          {existing.deleted ? "삭제됨" : documentStatusLabel(existing.status)})
        </Link>
      </Alert>
    );
  }
  if (error.code === "TRADE_LINE_REDUCE_BLOCKED" && error.details) {
    const detail = error.details as ReduceDetails;
    return (
      <Alert severity="error">
        {error.message} ({detail.lineNo}번 품목, 처리된 수량 {detail.processedQuantity}
        {detail.plannedQuantity ? `, 예정 배정 ${detail.plannedQuantity}` : ""})
      </Alert>
    );
  }
  return <WorkError error={error} fieldLabel={saveFieldLabel} />;
}

function LineFields({
  form,
  index,
  readOnly,
  showOpening,
  onRemove,
}: {
  form: UseFormReturn<DocumentForm>;
  index: number;
  readOnly: boolean;
  showOpening: boolean;
  onRemove: () => void;
}) {
  const line = useWatch({ control: form.control, name: `lines.${index}` });
  const errors = form.formState.errors.lines?.[index];
  const processed = line.processed;
  const label = line.lineNo ? `${line.lineNo}번 품목` : "새 품목";

  return (
    <Paper variant="outlined" sx={{ p: 2 }} role="group" aria-label={label}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
      >
        <Typography sx={{ pt: 2, minWidth: 64 }}>{label}</Typography>
        <Controller
          control={form.control}
          name={`lines.${index}.product`}
          render={({ field, fieldState }) => (
            <ProductPicker
              value={field.value}
              onChange={field.onChange}
              disabled={readOnly || processed > 0}
              error={!!fieldState.error}
              helperText={
                fieldState.error?.message ??
                (processed > 0 && !readOnly ? "처리된 품목은 제품을 바꿀 수 없습니다" : undefined)
              }
            />
          )}
        />
        <TextField
          label="수량"
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity}
          helperText={
            errors?.quantity?.message ?? (processed > 0 ? `처리됨 ${processed}` : undefined)
          }
          sx={{ width: 120 }}
          slotProps={{ htmlInput: { inputMode: "numeric", readOnly } }}
        />
        <Controller
          control={form.control}
          name={`lines.${index}.route`}
          render={({ field }) => (
            <TextField
              select
              label="경로"
              value={field.value}
              onChange={(e) => field.onChange(e.target.value as TradeRoute)}
              disabled={readOnly}
              sx={{ minWidth: 130 }}
            >
              {ROUTES.map((r) => (
                <MenuItem key={r.value} value={r.value}>
                  {r.label}
                </MenuItem>
              ))}
            </TextField>
          )}
        />
        {showOpening && (
          <TextField
            label="기준일 이전 처리"
            {...form.register(`lines.${index}.opening`)}
            error={!!errors?.opening}
            helperText={errors?.opening?.message ?? "첫 월 마감 전까지"}
            sx={{ width: 150 }}
            slotProps={{ htmlInput: { inputMode: "numeric" } }}
          />
        )}
        <TextField
          label="품목 메모"
          {...form.register(`lines.${index}.note`)}
          sx={{ flexGrow: 1, minWidth: 160 }}
          slotProps={{ htmlInput: { readOnly } }}
        />
        {!readOnly && (
          <Button
            color="error"
            onClick={onRemove}
            disabled={processed > 0}
            aria-label={`${label} 빼기`}
            sx={{ mt: 1 }}
          >
            빼기
          </Button>
        )}
      </Stack>
    </Paper>
  );
}

function toCreateBody(values: DocumentForm): CreateBody {
  return {
    tradeType: values.tradeType,
    projectId: values.project!.id!,
    partnerId: values.partner!.id!,
    documentNo: values.documentNo.trim() || undefined,
    documentDate: values.documentDate,
    note: values.note.trim() || undefined,
    lines: values.lines.map((line) => ({
      productId: line.product!.id!,
      quantity: Number(line.quantity),
      route: line.route,
      note: line.note.trim() || undefined,
    })),
  };
}

/** 품목의 비교용 값. 이 값이 그대로면 품목을 보내지 않는다. */
function lineKey(line: LineForm): string {
  return JSON.stringify([
    line.id,
    line.product?.id,
    line.quantity,
    line.route,
    line.note.trim(),
    line.opening,
  ]);
}

/**
 * 바꾼 머리 칸만 보낸다. 비운 문서번호·메모는 빈 문자열로 보내 서버가 비운다(API 명세서 1.9). 품목은
 * 하나라도 바뀌면 전체 목록으로 보낸다(id 없는 줄은 추가, 빠진 줄은 빼기). 기준일 이전 처리 수량은
 * 바꾼 줄에만 넣는다(STOCK_ADJUST 검사는 바꾼 값에만 한다).
 */
function toUpdateBody(
  original: DocumentForm,
  values: DocumentForm,
  version: number,
  noteOnly: boolean,
): UpdateBody {
  const body: UpdateBody = { version };
  if (values.note.trim() !== original.note) body.note = values.note.trim();
  if (noteOnly) return body;
  if (values.project?.id !== original.project?.id) body.projectId = values.project!.id;
  if (values.partner?.id !== original.partner?.id) body.partnerId = values.partner!.id;
  if (values.documentNo.trim() !== original.documentNo) body.documentNo = values.documentNo.trim();
  if (values.documentDate !== original.documentDate) body.documentDate = values.documentDate;
  const linesChanged =
    values.lines.length !== original.lines.length ||
    values.lines.some((line, i) => lineKey(line) !== lineKey(original.lines[i]!));
  if (linesChanged) {
    const before = new Map(original.lines.map((line) => [line.id, line]));
    body.lines = values.lines.map((line) => {
      const opening = Number(line.opening);
      const previous = line.id ? Number(before.get(line.id)?.opening ?? 0) : 0;
      return {
        id: line.id,
        productId: line.product!.id!,
        quantity: Number(line.quantity),
        route: line.route,
        note: line.note.trim(),
        openingFulfilledQuantity: opening !== previous ? opening : undefined,
      };
    });
  }
  return body;
}
