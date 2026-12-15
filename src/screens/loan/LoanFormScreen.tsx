import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterLoanChange, loanKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useCan } from "../../auth/can";
import { PageHeader } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";
import { readLatest } from "../common/useEditForm";
import { WorkError, preventEnterSubmit } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import {
  DIRECTIONS,
  lineMinimum,
  loanTitle,
  LOANS_PATH,
  movedLabel,
  SETTLEMENT_METHODS,
  useLoan,
  type Loan,
  type LoanDirection,
  type SettlementMethod,
} from "./loans";

type CreateBody = components["schemas"]["LoanCreateRequest"];
type UpdateBody = components["schemas"]["LoanUpdateRequest"];

const lineSchema = z
  .object({
    id: z.string().optional(),
    lineNo: z.number().optional(),
    product: z.custom<ProductChoice | null>(),
    quantity: z.string(),
    note: z.string(),
    /** 받은·내보낸 수량과 정산 수량 중 큰 것. 0보다 크면 제품을 바꾸거나 뺄 수 없고, 이만큼 아래로 줄일 수 없다. */
    minimum: z.number(),
  })
  .superRefine((line, ctx) => {
    if (!line.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
    if (!/^[1-9]\d*$/.test(line.quantity)) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "1 이상의 수량을 넣어 주세요" });
    } else if (Number(line.quantity) < line.minimum) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: `처리된 수량(${line.minimum})보다 적을 수 없습니다`,
      });
    }
  });

const loanSchema = z.object({
  direction: z.enum(["IN", "OUT"]),
  preCutover: z.boolean(),
  partner: z.custom<PartnerChoice | null>().refine((v): boolean => !!v, "상대 업체를 골라 주세요"),
  project: z.custom<ProjectChoice | null>(),
  settlementMethod: z.enum(["IN_KIND", "CONVERT", "RETURN_ORIGINAL"]),
  dueDate: z.string(),
  note: z.string(),
  reviewer: z.custom<Approver | null>(),
  lines: z.array(lineSchema).min(1, "품목을 하나 이상 넣어 주세요"),
});
type LoanForm = z.infer<typeof loanSchema>;
type LineForm = LoanForm["lines"][number];

const EMPTY_LINE: LineForm = { product: null, quantity: "1", note: "", minimum: 0 };

/** 서버 칸 이름 → 폼 칸 이름. 품목 칸(lines[i].…)은 따로 붙인다. */
const SERVER_FIELDS: Record<string, keyof LoanForm> = {
  partnerId: "partner",
  projectId: "project",
  reviewerId: "reviewer",
  dueDate: "dueDate",
  settlementMethod: "settlementMethod",
};
const LINE_FIELDS: Record<string, "product" | "quantity"> = {
  productId: "product",
  quantity: "quantity",
};

/** S-71 대차 문서 만들기. ?projectId=로 프로젝트를, ?direction=으로 차입·대여를 미리 고를 수 있다. */
export function LoanCreateScreen() {
  const [search] = useSearchParams();
  const projectId = search.get("projectId") ?? "";
  const project = useProject(projectId);
  const initial: LoanForm = {
    direction: DIRECTIONS.find((d) => d.value === search.get("direction"))?.value ?? "IN",
    preCutover: false,
    partner: null,
    project: project.data?.status === "ACTIVE" ? project.data : null,
    settlementMethod: "RETURN_ORIGINAL",
    dueDate: "",
    note: "",
    reviewer: null,
    lines: [EMPTY_LINE],
  };
  // 프로젝트를 못 읽어도 비워 두고 연다. 읽은 것이 없으면 다시 읽을 때마다 isPending이 되므로, 연 폼을 내리지 않게 붙잡는다.
  const opened = useOpened(projectId, projectId && project.isPending ? undefined : initial, true);
  return opened ? <LoanFormBody initial={opened} /> : <CircularProgress />;
}

/** S-71 대차 문서 수정. 진행 중인 문서만 고친다. 기한은 상세(S-72)에서 사유와 함께 바꾼다. */
export function LoanEditScreen() {
  const { id = "" } = useParams();
  const loan = useLoan(id);
  const editable = !!loan.data && !loan.data.deletedAt && loan.data.status === "OPEN";
  // 연 뒤에 다시 읽어 고칠 수 없게 됐으면 폼 위에 알리기만 하고 넣던 값은 그대로 둔다.
  const opened = useOpened(id, editable ? loan.data : undefined, !loan.isFetching);
  return (
    <QueryState
      query={loan}
      opened={!!opened}
      notFound="없는 대차 문서입니다."
      back={{ to: LOANS_PATH, label: "대차 목록" }}
    >
      {(doc) => (
        <>
          {!editable && (
            <Stack spacing={2} sx={{ alignItems: "flex-start", mb: 2 }}>
              <Alert severity="info">
                {doc.deletedAt
                  ? "삭제된 문서는 고칠 수 없습니다."
                  : "진행 중인 대차 문서만 고칠 수 있습니다."}
              </Alert>
              <Button component={Link} to={`${LOANS_PATH}/${doc.id}`}>
                대차 상세
              </Button>
            </Stack>
          )}
          {opened && <LoanFormBody key={id} initial={toForm(opened)} loan={opened} />}
        </>
      )}
    </QueryState>
  );
}

function toForm(doc: Loan): LoanForm {
  return {
    direction: doc.direction ?? "IN",
    preCutover: !!doc.preCutover,
    partner: doc.partner ?? null,
    project: doc.project ?? null,
    settlementMethod: doc.settlementMethod ?? "RETURN_ORIGINAL",
    dueDate: doc.dueDate ?? "",
    note: doc.note ?? "",
    reviewer: null,
    lines: (doc.lines ?? []).map((line) => ({
      id: line.id,
      lineNo: line.lineNo,
      product: line.product ?? null,
      quantity: String(line.quantity ?? 0),
      note: line.note ?? "",
      minimum: lineMinimum(line),
    })),
  };
}

/** 대여 승인을 다시 받아야 하는 수정: 상대 업체가 바뀌었거나 품목을 더하거나 빼거나 제품·수량을 바꿨다. 메모만 바꾼 것은 아니다. */
function needsReapproval(original: LoanForm, values: LoanForm): boolean {
  if (values.partner?.id !== original.partner?.id) return true;
  const before = new Map(original.lines.map((line) => [line.id, line]));
  if (values.lines.length !== original.lines.length) return true;
  return values.lines.some((line) => {
    const old = line.id ? before.get(line.id) : undefined;
    return !old || old.product?.id !== line.product?.id || old.quantity !== line.quantity;
  });
}

function lineFieldLabel(field: string): string {
  const match = /^lines\[(\d+)]/.exec(field);
  if (match) return `${Number(match[1]) + 1}번 줄`;
  return field === "lines" ? "품목" : field;
}

function LoanFormBody(props: { initial: LoanForm; loan?: Loan }) {
  // 폼을 연 때의 문서를 붙잡는다. 화면에 돌아올 때 다시 받아 온 문서의 version을 쓰면 다른 사람이 먼저 고친 것을
  // 충돌 없이 덮어쓴다. "다시 불러오기"로만 새 문서로 바꾸고, 그때 고치던 값도 새 문서로 되돌린다.
  const [{ initial, loan }, setBase] = useState(props);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canAdjust = useCan("STOCK_ADJUST");
  const form = useForm<LoanForm>({ resolver: zodResolver(loanSchema), defaultValues: initial });
  const lines = useFieldArray({ control: form.control, name: "lines", keyName: "key" });
  const values = useWatch({ control: form.control }) as LoanForm;
  const editing = !!loan;
  const moved = initial.lines.some((line) => line.minimum > 0);
  // 승인이 필요한 대여: 기준일 전이 아닌 대여. 고칠 때는 상대 업체·품목이 바뀐 경우에만 승인자를 받는다.
  const approvalNeeded = editing
    ? !!loan.approval && needsReapproval(initial, values)
    : values.direction === "OUT" && !values.preCutover;

  const save = useMutation({
    mutationFn: async (v: LoanForm) => {
      if (!loan) {
        return unwrap(await api.POST("/api/v1/loan", { body: toCreateBody(v, approvalNeeded) }));
      }
      return unwrap(
        await api.PATCH("/api/v1/loan/{id}", {
          params: { path: { id: loan.id! } },
          body: toUpdateBody(v, loan.version!, approvalNeeded),
        }),
      );
    },
    onSuccess: async (saved) => {
      await afterLoanChange(queryClient, saved?.id);
      void navigate(`${LOANS_PATH}/${saved?.id}`, { replace: editing });
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return;
      for (const e of error.fieldErrors) {
        const field = SERVER_FIELDS[e.field];
        if (field) {
          form.setError(field, { message: e.message });
          continue;
        }
        const match = /^lines\[(\d+)]\.(\w+)$/.exec(e.field);
        const lineField = match ? LINE_FIELDS[match[2]!] : undefined;
        if (match && lineField) {
          form.setError(`lines.${Number(match[1])}.${lineField}`, { message: e.message });
        }
      }
    },
  });

  function submit(v: LoanForm) {
    if (approvalNeeded && !v.reviewer) {
      form.setError("reviewer", { message: "승인자를 골라 주세요" });
      return;
    }
    save.mutate(v);
  }

  async function reload() {
    if (!loan) return;
    const fresh = await readLatest<Loan>(queryClient, loanKeys.detail(loan.id!));
    // 못 읽었으면 넣던 값과 오류를 그대로 둔다. 다시 누를 수 있다.
    if (!fresh) return;
    save.reset();
    setBase({ initial: toForm(fresh), loan: fresh });
    form.reset(toForm(fresh));
  }

  const title = editing ? `${loanTitle(loan)} 수정` : "대차 문서 만들기";
  const errors = form.formState.errors;

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={
          editing
            ? { to: `${LOANS_PATH}/${loan.id}`, label: "대차 상세" }
            : { to: LOANS_PATH, label: "대차 목록" }
        }
        title={title}
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label={editing ? "대차 문서 수정" : "대차 문서 만들기"}
        onSubmit={form.handleSubmit(submit)}
      >
        {editing && (
          <Alert severity="info">
            상대 업체·프로젝트·품목·메모를 고칠 수 있고, 모든 변경은 이력에 남습니다. 기한은
            상세에서 사유와 함께 바꿉니다.
            {moved &&
              " 받거나 내보낸 것이 있어 상대 업체는 바꿀 수 없고, 처리된 품목은 제품을 바꾸거나 뺄 수 없습니다."}
            {loan.approval && " 대여의 상대 업체·품목을 바꾸면 승인을 다시 받습니다."}
          </Alert>
        )}
        {save.isError && <SaveError error={save.error} onReload={() => void reload()} />}
        {!editing && (
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
            <Controller
              control={form.control}
              name="direction"
              render={({ field }) => (
                <TextField
                  select
                  label="구분"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as LoanDirection)}
                  helperText={
                    field.value === "IN" ? "다른 업체에서 빌려 온다" : "다른 업체에 빌려준다"
                  }
                  sx={{ minWidth: 140 }}
                >
                  {DIRECTIONS.map((d) => (
                    <MenuItem key={d.value} value={d.value}>
                      {d.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Controller
              control={form.control}
              name="settlementMethod"
              render={({ field, fieldState }) => (
                <TextField
                  select
                  label="정산 방식"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value as SettlementMethod)}
                  error={!!fieldState.error}
                  helperText={
                    fieldState.error?.message ??
                    SETTLEMENT_METHODS.find((m) => m.value === field.value)?.help
                  }
                  sx={{ minWidth: 200 }}
                >
                  {SETTLEMENT_METHODS.map((m) => (
                    <MenuItem key={m.value} value={m.value}>
                      {m.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField
              type="date"
              label="기한"
              {...form.register("dueDate")}
              error={!!errors.dueDate}
              helperText={errors.dueDate?.message ?? "없으면 비워 둡니다"}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            {canAdjust && (
              <Controller
                control={form.control}
                name="preCutover"
                render={({ field }) => (
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={field.value}
                        onChange={(e) => field.onChange(e.target.checked)}
                      />
                    }
                    label="기준일 전 대차 (이미 받았거나 내보낸 것, 승인 없음)"
                  />
                )}
              />
            )}
          </Stack>
        )}
        <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
          <Box sx={{ minWidth: 260 }}>
            <Controller
              control={form.control}
              name="partner"
              render={({ field, fieldState }) => (
                <PartnerPicker
                  label="상대 업체"
                  value={field.value}
                  onChange={field.onChange}
                  disabled={moved}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
              )}
            />
          </Box>
          <Controller
            control={form.control}
            name="project"
            render={({ field, fieldState }) => (
              <ProjectPicker
                label="프로젝트 (선택)"
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message ?? "현장에 쓰려고 빌리거나 빌려줄 때"}
              />
            )}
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
            direction={values.direction}
            onRemove={() => lines.remove(index)}
          />
        ))}
        {errors.lines?.root?.message || errors.lines?.message ? (
          <Typography color="error">
            {errors.lines?.root?.message ?? errors.lines?.message}
          </Typography>
        ) : null}
        <Box>
          <Button onClick={() => lines.append(EMPTY_LINE)}>품목 추가</Button>
        </Box>
        <TextField label="메모" multiline minRows={2} {...form.register("note")} />
        {approvalNeeded && (
          <Controller
            control={form.control}
            name="reviewer"
            render={({ field, fieldState }) => (
              <Box>
                <ApproverPicker
                  value={field.value}
                  onChange={field.onChange}
                  error={!!fieldState.error}
                  helperText={
                    fieldState.error?.message ??
                    "대여는 승인을 받아야 내보낼 수 있습니다. 고른 사람에게 요청 알림이 갑니다"
                  }
                />
              </Box>
            )}
          />
        )}
        <Box>
          <Button type="submit" variant="contained" disabled={save.isPending}>
            {editing ? "저장" : "만들기"}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}

function SaveError({ error, onReload }: { error: unknown; onReload: () => void }) {
  if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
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
  return <WorkError error={error} fieldLabel={lineFieldLabel} />;
}

function LineFields({
  form,
  index,
  direction,
  onRemove,
}: {
  form: UseFormReturn<LoanForm>;
  index: number;
  direction: LoanDirection;
  onRemove: () => void;
}) {
  const line = useWatch({ control: form.control, name: `lines.${index}` });
  const errors = form.formState.errors.lines?.[index];
  const label = line.lineNo ? `${line.lineNo}번 품목` : "새 품목";
  const moved = line.minimum > 0;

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
              disabled={moved}
              error={!!fieldState.error}
              helperText={
                fieldState.error?.message ??
                (moved ? "처리된 품목은 제품을 바꿀 수 없습니다" : undefined)
              }
            />
          )}
        />
        <TextField
          label="수량"
          {...form.register(`lines.${index}.quantity`)}
          error={!!errors?.quantity}
          helperText={
            errors?.quantity?.message ??
            (moved ? `${movedLabel(direction)}·정산 ${line.minimum}` : undefined)
          }
          sx={{ width: 120 }}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
        />
        <TextField
          label="품목 메모"
          {...form.register(`lines.${index}.note`)}
          sx={{ flexGrow: 1, minWidth: 160 }}
        />
        <Button
          color="error"
          onClick={onRemove}
          disabled={moved}
          aria-label={`${label} 빼기`}
          sx={{ mt: 1 }}
        >
          빼기
        </Button>
      </Stack>
    </Paper>
  );
}

function toCreateBody(values: LoanForm, approvalNeeded: boolean): CreateBody {
  return {
    direction: values.direction,
    partnerId: values.partner!.id!,
    projectId: values.project?.id,
    settlementMethod: values.settlementMethod,
    dueDate: values.dueDate || undefined,
    preCutover: values.preCutover || undefined,
    note: values.note.trim() || undefined,
    reviewerId: approvalNeeded ? values.reviewer?.id : undefined,
    lines: values.lines.map((line) => ({
      productId: line.product!.id!,
      quantity: Number(line.quantity),
      note: line.note.trim() || undefined,
    })),
  };
}

/** 폼 전체를 보낸다(API 명세서 "대차 문서 수정"). 프로젝트·메모를 비우면 서버가 지운다. id 없는 줄은 추가, 빠진 줄은 빼기. */
function toUpdateBody(values: LoanForm, version: number, approvalNeeded: boolean): UpdateBody {
  return {
    version,
    partnerId: values.partner!.id!,
    projectId: values.project?.id,
    note: values.note.trim(),
    reviewerId: approvalNeeded ? values.reviewer?.id : undefined,
    lines: values.lines.map((line) => ({
      id: line.id,
      productId: line.product!.id!,
      quantity: Number(line.quantity),
      note: line.note.trim(),
    })),
  };
}
