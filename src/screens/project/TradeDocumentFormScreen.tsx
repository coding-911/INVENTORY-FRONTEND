import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  ListItemText,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterTradeDocumentChange, tradeDocumentKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useCan } from "../../auth/can";
import { onInvalid, showFailure } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import {
  MIN_DATE,
  preventEnterSubmit,
  SaveButton,
  sentLineLabel,
  today,
  WorkError,
} from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "./ProjectPicker";
import { loanSettlePath, useLoan, type Loan } from "../loan/loans";
import { FormLine } from "../common/FormLine";
import { PageHeader } from "../common/PageHeader";
import { RULED, RULED_ITEM } from "../common/SubjectBar";
import { QueryState, useOpened } from "../common/QueryState";
import { readLatest } from "../common/useEditForm";
import {
  documentStatusLabel,
  preferredRole,
  processedOf,
  PROJECTS_PATH,
  ROUTE_HELP,
  routeLabel,
  ROUTES,
  TRADE_DOCUMENTS_PATH,
  TRADE_TYPE_HELP,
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
    const problems = {
      quantity: quantityProblem(line.quantity),
      opening: quantityProblem(line.opening, { zero: true }),
    };
    for (const [field, message] of Object.entries(problems)) {
      if (message) ctx.addIssue({ code: "custom", path: [field], message });
    }
    if (problems.quantity || problems.opening) return;
    const quantity = Number(line.quantity);
    const opening = Number(line.opening);
    if (quantity < line.otherProcessed + opening) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `처리된 수량(${formatQuantity(line.otherProcessed + opening)})보다 적을 수 없습니다`,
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
 * S-33 거래 문서 만들기. ?projectId=로 프로젝트를, ?tradeType=으로 구분을 미리 고를 수 있다. 프로젝트에서
 * 왔으면 뒤로 가기는 그 프로젝트 상세(S-31)다. ?loanId=면 대차 거래 전환용으로 그 대차의 구분(차입 → 발주서, 대여 →
 * 매출서)·업체·프로젝트와 정산하지 않은 품목을 채우고, 뒤로 가기와 만든 뒤 안내는 대차 정산으로 잇는다(OP10).
 */
export function TradeDocumentCreateScreen() {
  const [search] = useSearchParams();
  const loanId = search.get("loanId") ?? "";
  const loanQuery = useLoan(loanId);
  const loan = loanQuery.data && !loanQuery.data.deletedAt ? loanQuery.data : undefined;
  const projectId = search.get("projectId") ?? loan?.project?.id ?? "";
  const project = useProject(projectId);
  const tradeType = loan
    ? loan.direction === "IN"
      ? "PURCHASE"
      : "SALES"
    : TRADE_TYPES.find((t) => t.value === search.get("tradeType"))?.value;
  const loanLines = loan ? conversionLines(loan) : [];

  const initial: DocumentForm = {
    tradeType: tradeType ?? "PURCHASE",
    // 진행 중인 프로젝트만 문서를 받는다.
    project: project.data?.status === "ACTIVE" ? project.data : null,
    partner: loan?.partner ?? null,
    documentNo: "",
    documentDate: today(),
    note: "",
    lines: loanLines.length > 0 ? loanLines : [EMPTY_LINE],
  };
  const back = loan
    ? { to: loanSettlePath(loanId), label: "대차 정산" }
    : projectId && project.data
      ? { to: `${PROJECTS_PATH}/${projectId}`, label: "프로젝트 상세" }
      : undefined;
  // 프로젝트·대차를 못 읽어도 비워 두고 연다. 읽은 것이 없으면 다시 읽을 때마다 isPending이 되므로, 연 폼을 내리지 않게 붙잡는다.
  const opened = useOpened(
    `${projectId}|${loanId}`,
    (loanId && loanQuery.isPending) || (projectId && project.isPending)
      ? undefined
      : { initial, back, loanId: loan ? loanId : undefined },
    true,
  );
  if (opened) return <DocumentFormBody {...opened} />;
  return (
    <Stack spacing={1} aria-label="불러오는 중" aria-busy>
      <Skeleton variant="text" width={120} />
      <Skeleton variant="text" width={280} height={40} />
      <Skeleton variant="rounded" height={120} />
    </Stack>
  );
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

/** 대차 거래 전환용 품목: 대차 품목마다 정산하지 않은 수량(승인 대기 포함, 0이면 뺀다). */
function conversionLines(loan: Loan): LineForm[] {
  return (loan.lines ?? []).flatMap((line) => {
    const left = (line.quantity ?? 0) - (line.settledQuantity ?? 0);
    if (left <= 0 || !line.product) return [];
    return [{ ...EMPTY_LINE, product: line.product, quantity: String(left) }];
  });
}

const documentTitle = (doc: TradeDocument) =>
  `${tradeTypeLabel(doc.tradeType)} ${doc.documentNo || "(번호 없음)"}`;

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

/** 서버 칸 이름 → 폼 칸 이름. */
const SERVER_FIELDS: Record<string, keyof DocumentForm> = {
  projectId: "project",
  partnerId: "partner",
};
const LINE_FIELDS: Record<string, "product" | "quantity" | "note" | "opening"> = {
  productId: "product",
  quantity: "quantity",
  note: "note",
  openingFulfilledQuantity: "opening",
};

/** 품목 카드의 이름. 서버 오류도 같은 이름으로 짚는다. */
const lineLabel = (line: LineForm) => (line.lineNo ? `${line.lineNo}번 품목` : "새 품목");

function DocumentFormBody(props: {
  initial: DocumentForm;
  document?: TradeDocument;
  back?: { to: string; label: string };
  /** 대차 거래 전환용으로 만들 때. 만든 뒤 문서 상세에서 대차 정산으로 돌아가는 길을 보인다. */
  loanId?: string;
}) {
  // 폼을 연 때의 문서를 붙잡는다. 화면에 돌아올 때 다시 받아 온 문서의 version을 쓰면 다른 사람이 먼저 고친 것을
  // 충돌 없이 덮어쓴다. "최신 내용 다시 보기"로만 새 문서로 바꾸고, 그때 고치던 값도 새 문서로 되돌린다.
  const [{ initial, document, back, loanId }, setBase] = useState(props);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const canCorrect = useCan("RECORD_CORRECT");
  const canAdjust = useCan("STOCK_ADJUST");
  const form = useForm<DocumentForm>({
    resolver: zodResolver(documentSchema),
    defaultValues: initial,
  });
  const release = useLeaveGuard(form.formState.isDirty);
  const lines = useFieldArray({ control: form.control, name: "lines", keyName: "key" });
  const tradeType = useWatch({ control: form.control, name: "tradeType" });
  const status = document?.status;
  const editing = !!document;
  // 만들 때 매출서의 거래처는 거의 늘 프로젝트 고객사라, 비어 있으면 미리 넣는다. 바꿀 수 있다.
  const chosenProject = useWatch({ control: form.control, name: "project" });
  const customer = useProject(editing ? "" : (chosenProject?.id ?? "")).data?.customer;
  useEffect(() => {
    if (editing || tradeType !== "SALES" || !customer?.id || form.getValues("partner")) return;
    // 화면이 채운 값은 넣던 값이 아니다(떠날 때 묻지 않는다).
    form.resetField("partner", {
      defaultValue: { id: customer.id, partnerName: customer.partnerName },
    });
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
      notify({
        message: `${documentTitle(saved ?? {})} 문서를 ${editing ? "저장했" : "만들었"}습니다`,
      });
      release();
      const from = loanId ? `?loanId=${loanId}` : "";
      void navigate(`${TRADE_DOCUMENTS_PATH}/${saved?.id}${from}`, { replace: editing });
    },
    onError: (error, sent) =>
      setFieldErrors(form, error, (field) => {
        const match = /^lines\[(\d+)]\.(\w+)$/.exec(field);
        const lineField = match ? LINE_FIELDS[match[2]!] : undefined;
        if (!match || !lineField) return SERVER_FIELDS[field];
        // 칸이 없거나, 보낸 뒤 줄을 빼 다른 품목이 온 자리면 안내에 나열한다.
        const index = Number(match[1]);
        const now = form.getValues("lines")[index];
        const same =
          now?.id === sent.lines[index]?.id && now?.product?.id === sent.lines[index]?.product?.id;
        if (!same || (lineField === "opening" && !showOpening)) return undefined;
        return `lines.${index}.${lineField}`;
      }),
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

  const title = editing ? `${documentTitle(document)} 수정` : "거래 문서 만들기";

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
        aria-label={editing ? "거래 문서 수정" : "거래 문서 만들기"}
        onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
      >
        {editing && <EditHelp status={status!} headLocked={headLocked} canCorrect={canCorrect} />}
        {save.isError && (
          <SaveError error={save.error} sent={save.variables.lines.map(lineLabel)} />
        )}
        <Box sx={editing ? HEAD_EDIT : HEAD}>
          {!editing && (
            <Controller
              control={form.control}
              name="tradeType"
              render={({ field, fieldState }) => (
                <TextField
                  select
                  label="구분"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as TradeType)}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message ?? "등록한 뒤에는 바꿀 수 없습니다"}
                  slotProps={{
                    select: { renderValue: (v) => tradeTypeLabel(v as TradeType) },
                  }}
                >
                  {TRADE_TYPES.map((t) => (
                    <MenuItem
                      key={t.value}
                      value={t.value}
                      aria-label={t.label}
                      aria-describedby={`trade-type-help-${t.value}`}
                      sx={{ maxWidth: 480 }}
                    >
                      <ListItemText
                        primary={t.label}
                        secondary={TRADE_TYPE_HELP[t.value]}
                        slotProps={{
                          secondary: {
                            id: `trade-type-help-${t.value}`,
                            sx: { whiteSpace: "normal" },
                          },
                        }}
                      />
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
                required={!headLocked}
                value={field.value}
                onChange={field.onChange}
                disabled={headLocked}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
          <Box>
            <Controller
              control={form.control}
              name="partner"
              render={({ field, fieldState }) => (
                <PartnerPicker
                  label="거래처"
                  required={!headLocked}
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
            required={!noteOnly}
            {...form.register("documentDate")}
            error={!!form.formState.errors.documentDate}
            helperText={form.formState.errors.documentDate?.message}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: MIN_DATE, readOnly: noteOnly },
            }}
          />
        </Box>

        <Typography variant="h6" component="h2" sx={{ pt: 2 }}>
          품목
        </Typography>
        <Box sx={RULED}>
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
            <Typography color="text.secondary" sx={RULED_ITEM}>
              품목이 없습니다. 확정하려면 품목이 있어야 합니다.
            </Typography>
          )}
        </Box>
        {!noteOnly && (
          <Box>
            <Button onClick={() => lines.append(EMPTY_LINE)}>품목 추가</Button>
          </Box>
        )}
        <TextField
          label="메모"
          multiline
          {...form.register("note")}
          error={!!form.formState.errors.note}
          helperText={form.formState.errors.note?.message}
        />
        <Box>
          <SaveButton page busy={save.isPending} error={save.error} onReload={() => void reload()}>
            {editing ? "저장" : "만들기"}
          </SaveButton>
        </Box>
      </Stack>
    </Box>
  );
}

/** 머리의 칸들. PC는 한 줄, 태블릿은 세 칸(고칠 때는 두 칸)씩 두 줄로 표 폭에 맞춘다. */
const headGrid = (sm: number, lg: string) =>
  ({
    display: "grid",
    gap: 2,
    gridTemplateColumns: {
      xs: "minmax(0, 1fr)",
      sm: `repeat(${sm}, minmax(0, 1fr))`,
      lg,
    },
    // 고르기 부품의 최소 폭이 칸보다 넓어 옆 칸을 덮지 않게 한다.
    "&& > *, && > .MuiBox-root > *": { minWidth: 0, width: "100%" },
  }) as const;
const HEAD = headGrid(3, "148px minmax(0, 1fr) minmax(0, 1fr) 180px 150px");
const HEAD_EDIT = headGrid(2, "minmax(0, 1fr) minmax(0, 1fr) 180px 150px");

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

/** 저장 실패 안내를 보이는 자리로 옮긴다. 저장 버튼은 긴 폼의 맨 아래에 있다(WorkError와 같다). */
function FailureAlert({ error, children }: { error: unknown; children: ReactNode }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => showFailure(alert.current, false), [error]);
  return (
    <Alert ref={alert} severity="error" sx={{ scrollMarginTop: 64 }}>
      {children}
    </Alert>
  );
}

/**
 * 저장 실패 안내. 문서번호가 겹치면 기존 문서로 가는 길을, 수량을 너무 줄였으면 어느 품목인지 보여 준다. 예정 배정이 걸린
 * 품목을 뺐으면(HAS_PLANNED) 서버가 칸을 "lines"로 준다. sent는 보낸 품목의 이름들.
 */
function SaveError({ error, sent }: { error: unknown; sent: string[] }) {
  const code = error instanceof ApiError ? error.code : undefined;
  const details = error instanceof ApiError ? error.details : undefined;
  if (code === "DOCUMENT_NO_DUPLICATE" && details) {
    const existing = details as DuplicateDetails;
    return (
      <FailureAlert error={error}>
        {errorMessage(error)}{" "}
        <Link to={`${TRADE_DOCUMENTS_PATH}/${existing.id}`}>
          {existing.documentNo} (
          {existing.deleted ? "삭제됨" : documentStatusLabel(existing.status)})
        </Link>
      </FailureAlert>
    );
  }
  if (code === "TRADE_LINE_REDUCE_BLOCKED" && details) {
    const detail = details as ReduceDetails;
    return (
      <FailureAlert error={error}>
        {errorMessage(error)} ({detail.lineNo}번 품목, 처리된 수량{" "}
        {formatQuantity(detail.processedQuantity)}
        {detail.plannedQuantity ? `, 예정 배정 ${formatQuantity(detail.plannedQuantity)}` : ""})
      </FailureAlert>
    );
  }
  return <WorkError error={error} fieldLabel={sentLineLabel(sent, { lines: "품목" })} />;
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
  const label = lineLabel(line);

  return (
    <FormLine
      label={label}
      columns={showOpening ? COLUMNS_WITH_OPENING : COLUMNS}
      onRemove={readOnly ? undefined : onRemove}
      removeDisabled={processed > 0}
    >
      <Controller
        control={form.control}
        name={`lines.${index}.product`}
        render={({ field, fieldState }) => (
          <ProductPicker
            required={!readOnly}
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
      <NumberField
        label="수량"
        required={!readOnly}
        unit={line.product?.unit}
        {...form.register(`lines.${index}.quantity`)}
        error={!!errors?.quantity}
        helperText={
          errors?.quantity?.message ??
          (processed > 0 ? `처리됨 ${formatQuantity(processed)}` : undefined)
        }
        slotProps={{ htmlInput: { readOnly } }}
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
            slotProps={{ select: { renderValue: (v) => routeLabel(v as TradeRoute) } }}
          >
            {ROUTES.map((r) => (
              <MenuItem
                key={r.value}
                value={r.value}
                aria-label={r.label}
                aria-describedby={`route-help-${index}-${r.value}`}
                sx={{ maxWidth: 480 }}
              >
                <ListItemText
                  primary={r.label}
                  secondary={ROUTE_HELP[r.value]}
                  slotProps={{
                    secondary: {
                      id: `route-help-${index}-${r.value}`,
                      sx: { whiteSpace: "normal" },
                    },
                  }}
                />
              </MenuItem>
            ))}
          </TextField>
        )}
      />
      {/* 태블릿은 메모를 둘째 줄에 칸들과 같은 폭으로 둔다. */}
      <Box
        sx={{
          display: { xs: "contents", sm: "flex", lg: "contents" },
          gap: 2,
          gridColumn: "1 / -1",
          "& > *": { minWidth: 0 },
          "& > :last-child": { flexGrow: 1 },
        }}
      >
        {showOpening && (
          <NumberField
            label="기준일 이전 처리"
            {...form.register(`lines.${index}.opening`)}
            error={!!errors?.opening}
            helperText={errors?.opening?.message ?? "첫 월 마감 전까지"}
          />
        )}
        <TextField
          label="품목 메모"
          {...form.register(`lines.${index}.note`)}
          error={!!errors?.note}
          helperText={errors?.note?.message}
          slotProps={{ htmlInput: { readOnly } }}
        />
      </Box>
    </FormLine>
  );
}

const COLUMNS = {
  sm: "minmax(0, 1fr) 120px 140px",
  lg: "minmax(0, 1.2fr) 110px 130px minmax(0, 1fr)",
};
const COLUMNS_WITH_OPENING = {
  sm: COLUMNS.sm,
  lg: "minmax(0, 1.2fr) 110px 130px 130px minmax(0, 1fr)",
};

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
