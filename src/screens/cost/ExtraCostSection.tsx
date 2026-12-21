import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch, type Path } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterExtraCostChange } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { HiddenText } from "../common/HiddenText";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField } from "../common/numbers";
import { QueryNotice } from "../common/QueryState";
import {
  MIN_DATE,
  preventEnterSubmit,
  SaveButton,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { LoanPicker, type LoanChoice } from "../loan/LoanPicker";
import { LOANS_PATH, loanTitle } from "../loan/loans";
import {
  PROJECTS_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  type Project,
} from "../project/projects";
import { costChangesOf } from "./costChanges";
import { KRW, useCurrencies, useMinorUnits } from "./currencies";
import {
  EXTRA_COST_BASES,
  EXTRA_COST_TYPES,
  extraCostTypeLabel,
  useExtraCosts,
  type ExtraCost,
  type ExtraCostBasis,
  type ExtraCostType,
} from "./extraCosts";
import { AMOUNT, checkExchangeRate } from "./PriceDialog";
import {
  attributionHelp,
  basisLabelOf,
  closedMonthMessage,
  LockedChip,
  MonthCheckNotice,
  OriginMonthNotice,
  useAttributionMonth,
  useOriginMonth,
} from "./attribution";
import { formatAmount, periodLabel, plainAmount } from "./prices";
import { dialogClose } from "../common/dialog";

const PAGE_SIZE = 20;

/**
 * S-36 부대비용 (COST_VIEW, 가이드 K2). 프로젝트 상세(S-31) 안의 칸이다. 운송·설치·차입 대여료·기타 비용을 비용 발생일이
 * 늦은 것부터 보고 원화 합계를 본다. DOCUMENT_MANAGE 그리고 COST_EDIT이면 넣고 고치고 지운다(고치기·삭제는 사유, #92).
 * 귀속월이 마감된 비용은 바꿀 수 없어 버튼 자리에 "잠김"과 까닭을 보이고, 마감된 달로는 새로 넣거나 옮길 수도 없어
 * 대화상자에서 미리 막는다(#103, INV-85). 대여료(차입)는 빌려 온 대차 문서를 고른다(빌려준 대차의 대여료는 S-72).
 */
export function ExtraCostSection({ project }: { project: Project }) {
  const [page, setPage] = useState(1);
  const costs = useExtraCosts({ projectId: project.id!, page, size: PAGE_SIZE });
  const minorUnit = useMinorUnits();
  const canEdit = useCan(["DOCUMENT_MANAGE", "COST_EDIT"]);
  const [target, setTarget] = useState<ExtraCost>();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const items = costs.data?.items ?? [];
  const name = project.projectName ?? "";

  return (
    <section aria-label="부대비용">
      <Stack direction="row" sx={{ alignItems: "baseline", mb: 1, gap: 2 }}>
        <Typography variant="h6" component="h2">
          부대비용
        </Typography>
        {costs.data && (
          <Typography color="text.secondary" sx={{ flexGrow: 1 }}>
            합계 {formatAmount(costs.data.totalKrw)}원 · {formatQuantity(costs.data.totalCount)}건
          </Typography>
        )}
        <Button
          component={Link}
          to={costChangesOf("projectId", project.id!)}
          aria-label={`${name} 금액 변경 이력`}
        >
          금액 변경 이력
        </Button>
        {canEdit && (
          <Button
            variant="outlined"
            onClick={() => {
              setTarget(undefined);
              setEditing(true);
            }}
            aria-label={`${name} 부대비용 넣기`}
          >
            부대비용 넣기
          </Button>
        )}
      </Stack>
      <QueryNotice query={costs} />
      {costs.data && (
        <TableContainer>
          <Table size="small" aria-label="부대비용" sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                <TableCell>비용 발생일</TableCell>
                <TableCell>종류</TableCell>
                <TableCell align="right">금액</TableCell>
                <TableCell>통화</TableCell>
                <TableCell align="right">환율</TableCell>
                <TableCell align="right">원화 금액</TableCell>
                <TableCell>연결 문서</TableCell>
                <TableCell>귀속월</TableCell>
                <TableCell>메모</TableCell>
                {canEdit && (
                  <TableCell>
                    <HiddenText>동작</HiddenText>
                  </TableCell>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((cost) => {
                const label = `${cost.costDate} ${extraCostTypeLabel(cost.costType)}`;
                return (
                  <TableRow key={cost.id}>
                    <TableCell>{cost.costDate}</TableCell>
                    <TableCell>{extraCostTypeLabel(cost.costType)}</TableCell>
                    <TableCell align="right">
                      {formatAmount(cost.amount, minorUnit(cost.currency))}
                    </TableCell>
                    <TableCell>{cost.currency}</TableCell>
                    <TableCell align="right">
                      {cost.currency === KRW
                        ? ""
                        : `${formatAmount(cost.exchangeRate)} (${cost.exchangeRateDate})`}
                    </TableCell>
                    <TableCell align="right">{formatAmount(cost.amountKrw)}</TableCell>
                    <TableCell>
                      <LinkedDocuments cost={cost} />
                    </TableCell>
                    <TableCell>{periodLabel(cost)}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal", minWidth: 120 }}>
                      {cost.note ?? ""}
                    </TableCell>
                    {canEdit && (
                      <TableCell>
                        {cost.locked ? (
                          <LockedChip period={cost.attributionPeriod} />
                        ) : (
                          <>
                            <Button
                              size="small"
                              onClick={() => {
                                setTarget(cost);
                                setEditing(true);
                              }}
                              aria-label={`${label} 부대비용 고치기`}
                            >
                              고치기
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              onClick={() => {
                                setTarget(cost);
                                setDeleting(true);
                              }}
                              aria-label={`${label} 부대비용 삭제`}
                            >
                              삭제
                            </Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
              {items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={canEdit ? 10 : 9}>넣은 부대비용이 없습니다.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {(costs.data.totalCount ?? 0) > PAGE_SIZE && (
            <TablePagination
              component="div"
              count={costs.data.totalCount ?? 0}
              page={page - 1}
              rowsPerPage={PAGE_SIZE}
              rowsPerPageOptions={[PAGE_SIZE]}
              onPageChange={(_, next) => setPage(next + 1)}
            />
          )}
        </TableContainer>
      )}
      <ExtraCostDialog
        open={editing}
        project={project}
        cost={target}
        onClose={() => setEditing(false)}
      />
      <DeleteExtraCostDialog open={deleting} cost={target} onClose={() => setDeleting(false)} />
    </section>
  );
}

function LinkedDocuments({ cost }: { cost: ExtraCost }) {
  return (
    <Stack direction="row" spacing={1}>
      {cost.tradeDocument && (
        <Link to={`${TRADE_DOCUMENTS_PATH}/${cost.tradeDocument.id}`}>
          {cost.tradeDocument.documentNo}
        </Link>
      )}
      {cost.loanDocument && (
        <Link to={`${LOANS_PATH}/${cost.loanDocument.id}`}>
          {loanTitle({
            loanNo: cost.loanDocument.loanNo,
            direction: cost.loanDocument.direction as LoanChoice["direction"],
          })}
        </Link>
      )}
    </Stack>
  );
}

interface ExtraCostValues {
  costType: string;
  costDate: string;
  amount: string;
  currency: string;
  exchangeRate: string;
  exchangeRateDate: string;
  tradeDocumentId: string;
  loan: LoanChoice | null;
  note: string;
  attributionBasis: string;
  attributionDate: string;
  reason: string;
}

function schemaOf(editing: boolean) {
  return z
    .object({
      costType: z.string().min(1, "종류를 골라 주세요"),
      costDate: z.string().min(1, "비용 발생일을 넣어 주세요"),
      amount: z.string().trim().regex(AMOUNT, "0 이상의 숫자를 넣어 주세요"),
      currency: z.string().min(1, "통화를 골라 주세요"),
      exchangeRate: z.string().trim(),
      exchangeRateDate: z.string(),
      tradeDocumentId: z.string(),
      loan: z.custom<LoanChoice | null>(),
      note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
      attributionBasis: z.string(),
      attributionDate: z.string(),
      reason: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      checkExchangeRate(v, ctx);
      if (v.costType === "RENTAL" && !v.loan) {
        ctx.addIssue({
          code: "custom",
          path: ["loan"],
          message: "대여료는 빌려 온 대차 문서를 골라 주세요",
        });
      }
      if (v.attributionBasis === "MANUAL" && !v.attributionDate) {
        ctx.addIssue({
          code: "custom",
          path: ["attributionDate"],
          message: "귀속일을 넣어 주세요",
        });
      }
      if (editing && !v.reason) {
        ctx.addIssue({ code: "custom", path: ["reason"], message: "사유를 넣어 주세요" });
      }
    });
}

function initialOf(cost: ExtraCost | undefined): ExtraCostValues {
  return {
    costType: cost?.costType ?? "SHIPPING",
    costDate: cost?.costDate ?? today(),
    amount: plainAmount(cost?.amount),
    currency: cost?.currency ?? KRW,
    exchangeRate: cost && cost.currency !== KRW ? plainAmount(cost.exchangeRate) : "",
    exchangeRateDate: cost?.exchangeRateDate ?? "",
    tradeDocumentId: cost?.tradeDocument?.id ?? "",
    loan: cost?.loanDocument
      ? {
          id: cost.loanDocument.id,
          loanNo: cost.loanDocument.loanNo,
          direction: cost.loanDocument.direction as LoanChoice["direction"],
        }
      : null,
    note: cost?.note ?? "",
    attributionBasis: cost?.attributionBasis ?? "COST_DATE",
    attributionDate: cost?.attributionDate ?? "",
    reason: "",
  };
}

/**
 * 서버가 짚은 칸 → 대화상자의 칸. 지금 숨은 칸(대여료가 아닌 대차 문서, 원화의 환율, 직접 고름이 아닌 귀속일)의 오류는 그 칸을
 * 숨긴 고르기 칸에 보인다.
 */
function fieldOf(field: string, values: ExtraCostValues): Path<ExtraCostValues> | undefined {
  if (field === "loanDocumentId") return values.costType === "RENTAL" ? "loan" : "costType";
  if (field.startsWith("exchangeRate") && values.currency === KRW) return "currency";
  if (field === "attributionDate" && values.attributionBasis !== "MANUAL")
    return "attributionBasis";
  return field in values ? (field as Path<ExtraCostValues>) : undefined;
}

/**
 * 부대비용 넣기·고치기 대화상자. 고치기는 값 전체를 보낸다(빠진 칸은 비운다). 거래 문서는 이 프로젝트의 문서만 고르고,
 * 대차 문서는 대여료(차입)일 때만 빌려 온 진행 중·완료 문서에서 고른다. 귀속월(비용 발생일 또는 직접 고른 귀속일의 달)을
 * 칸 아래에 늘 보이고, 마감된 달이면 서버처럼 저장하지 않는다. 열 때와 보내기 직전에 새로 읽는다.
 */
function ExtraCostDialog({
  open,
  project,
  cost,
  onClose,
}: {
  open: boolean;
  project: Project;
  cost: ExtraCost | undefined;
  onClose: () => void;
}) {
  const editing = !!cost;
  const initial = useMemo(() => initialOf(cost), [cost]);
  const schema = useMemo(() => schemaOf(editing), [editing]);
  const form = useForm<ExtraCostValues>({ resolver: zodResolver(schema), values: initial });
  const currencies = useCurrencies(true);
  const queryClient = useQueryClient();
  const notify = useNotice();
  const currency = useWatch({ control: form.control, name: "currency" });
  const basis = useWatch({ control: form.control, name: "attributionBasis" });
  const costType = useWatch({ control: form.control, name: "costType" });
  const costDate = useWatch({ control: form.control, name: "costDate" });
  const manualDate = useWatch({ control: form.control, name: "attributionDate" });
  // 닫혀 있으면 읽지 않는다. 열 때마다 새로 읽는다(화면을 띄워 둔 사이 마감됐을 수 있다).
  const month = useAttributionMonth(
    open ? (basis === "MANUAL" ? manualDate : costDate) : undefined,
  );
  const blocked =
    month.closed && month.period
      ? closedMonthMessage(
          month.period,
          !cost ? "new" : cost.attributionPeriod === month.period ? "edit" : "move",
        )
      : undefined;
  // 넣은 비용은 원래 달이 마감돼도 바꿀 수 없다. 다른 달로 옮길 때도 원래 달을 본다.
  const origin = useOriginMonth(open ? cost?.attributionPeriod : undefined);
  // 닫을 때마다 바뀐다. 보내기 직전 확인을 기다리는 사이 닫았으면 보내지 않는다.
  const turn = useRef(0);
  const codes = [
    ...new Set([KRW, ...(currencies.data ?? []).map((c) => c.code!), initial.currency]),
  ].filter(Boolean);
  const documents = (project.documents ?? []).filter(
    (d) => d.status !== "CANCELLED" || d.id === initial.tradeDocumentId,
  );
  const title = editing ? "부대비용 고치기" : "부대비용 넣기";
  // 넣기는 금액이 두 번 쌓이지 않게 중복 요청 키를 보낸다(고치기·삭제는 version이 막는다).
  const idempotency = useIdempotencyKey();

  const save = useMutation({
    mutationFn: async (values: ExtraCostValues) => {
      const foreign = values.currency !== KRW;
      const body = {
        costType: values.costType as ExtraCostType,
        costDate: values.costDate,
        amount: values.amount.trim(),
        currency: values.currency,
        exchangeRate: foreign ? values.exchangeRate.trim() : undefined,
        exchangeRateDate: foreign ? values.exchangeRateDate : undefined,
        tradeDocumentId: values.tradeDocumentId || undefined,
        loanDocumentId: values.costType === "RENTAL" ? values.loan?.id : undefined,
        note: values.note.trim() || undefined,
        attributionBasis: values.attributionBasis as ExtraCostBasis,
        attributionDate: values.attributionBasis === "MANUAL" ? values.attributionDate : undefined,
      };
      const result = cost
        ? unwrap(
            await api.PATCH("/api/v1/cost/extra-cost/{id}", {
              params: { path: { id: cost.id! } },
              body: { ...body, version: cost.version!, reason: values.reason.trim() },
            }),
          )
        : unwrap(
            await api.POST("/api/v1/cost/extra-cost", {
              params: { header: { "Idempotency-Key": idempotency.key } },
              body: { ...body, projectId: project.id! },
            }),
          );
      await afterExtraCostChange(queryClient);
      return result;
    },
    onSuccess: () => {
      if (!cost) idempotency.renew();
      notify({ message: "부대비용을 저장했습니다" });
      close();
    },
    onError: (error) => {
      if (!cost) idempotency.afterError(error);
      setFieldErrors(form, error, (field) => fieldOf(field, form.getValues()));
    },
  });
  const { errors } = form.formState;

  async function submit(values: ExtraCostValues) {
    const opened = turn.current;
    // 연 뒤에 마감됐을 수 있다. 못 읽었거나 마감된 달이면 보내지 않고 칸 아래·안내에 까닭을 보인다.
    const closed = await month.recheck();
    if (opened !== turn.current || closed !== false) return;
    if (!(await origin.stillOpen()) || opened !== turn.current) return;
    save.mutate(values);
  }

  function close() {
    turn.current += 1;
    // 오류로 끝났어도 들어갔을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다. 원래 달이 마감됐으면 잠김으로 보이게.
    if (save.isError || origin.blocked) void afterExtraCostChange(queryClient);
    save.reset();
    form.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={(event, reason) =>
        dialogClose(close, { dirty: form.formState.isDirty, pending: save.isPending })(
          event,
          reason,
        )
      }
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="extra-cost-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={(event) => void form.handleSubmit(submit, onInvalid)(event)}
          onKeyDown={preventEnterSubmit}
        >
          {save.isError && (
            <WorkError
              error={save.error}
              check={{ label: "프로젝트의 부대비용 목록", to: `${PROJECTS_PATH}/${project.id}` }}
            />
          )}
          <Stack direction="row" spacing={2}>
            <Controller
              control={form.control}
              name="costType"
              render={({ field }) => (
                <TextField
                  select
                  label="종류"
                  {...field}
                  error={!!errors.costType}
                  helperText={errors.costType?.message}
                  sx={{ flex: 1 }}
                >
                  {EXTRA_COST_TYPES.map((t) => (
                    <MenuItem key={t.value} value={t.value}>
                      {t.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField
              label="비용 발생일"
              required
              type="date"
              {...form.register("costDate")}
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { min: MIN_DATE, max: today() },
              }}
              error={!!errors.costDate}
              helperText={errors.costDate?.message}
              sx={{ flex: 1 }}
            />
          </Stack>
          <Stack direction="row" spacing={2}>
            <NumberField
              decimal
              label="금액"
              required
              {...form.register("amount")}
              error={!!errors.amount}
              helperText={errors.amount?.message ?? "원래 통화 기준, 부가세 제외"}
              sx={{ flex: 2 }}
            />
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <TextField
                  select
                  label="통화"
                  {...field}
                  error={!!errors.currency}
                  helperText={errors.currency?.message}
                  sx={{ flex: 1 }}
                >
                  {codes.map((code) => (
                    <MenuItem key={code} value={code}>
                      {code}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          </Stack>
          {currency !== KRW && (
            <Stack direction="row" spacing={2}>
              <NumberField
                decimal
                label="환율 (원)"
                required
                {...form.register("exchangeRate")}
                error={!!errors.exchangeRate}
                helperText={errors.exchangeRate?.message ?? `1 ${currency}의 원화 값`}
                sx={{ flex: 1 }}
              />
              <TextField
                label="환율 기준일"
                required
                type="date"
                {...form.register("exchangeRateDate")}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
                error={!!errors.exchangeRateDate}
                helperText={errors.exchangeRateDate?.message}
                sx={{ flex: 1 }}
              />
            </Stack>
          )}
          {costType === "RENTAL" && (
            <Controller
              control={form.control}
              name="loan"
              render={({ field }) => (
                <LoanPicker
                  label="빌려 온 대차 문서"
                  required
                  direction="IN"
                  statuses={["OPEN", "SETTLED"]}
                  value={field.value}
                  onChange={field.onChange}
                  error={!!errors.loan}
                  helperText={errors.loan?.message}
                />
              )}
            />
          )}
          <Controller
            control={form.control}
            name="tradeDocumentId"
            render={({ field }) => (
              <TextField
                select
                label="연결 거래 문서"
                {...field}
                error={!!errors.tradeDocumentId}
                helperText={errors.tradeDocumentId?.message ?? "이 프로젝트의 문서. 없어도 됩니다"}
              >
                <MenuItem value="">연결하지 않음</MenuItem>
                {documents.map((d) => (
                  <MenuItem key={d.id} value={d.id}>
                    {d.documentNo} · {tradeTypeLabel(d.tradeType)}
                    {d.partner?.partnerName ? ` · ${d.partner.partnerName}` : ""}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField
            label="메모"
            multiline
            minRows={2}
            {...form.register("note")}
            error={!!errors.note}
            helperText={errors.note?.message}
          />
          <Stack direction="row" spacing={2}>
            <Controller
              control={form.control}
              name="attributionBasis"
              render={({ field }) => (
                <TextField
                  select
                  label="귀속 기준"
                  {...field}
                  error={!!errors.attributionBasis || (!!blocked && basis !== "MANUAL")}
                  helperText={
                    errors.attributionBasis?.message ??
                    (basis !== "MANUAL" ? blocked : undefined) ??
                    attributionHelp(month)
                  }
                  sx={{ flex: 1 }}
                >
                  {EXTRA_COST_BASES.map((b) => (
                    <MenuItem key={b.value} value={b.value}>
                      {basisLabelOf(b, { COST_DATE: costDate || undefined })}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            {basis === "MANUAL" && (
              <TextField
                label="귀속일"
                required
                type="date"
                {...form.register("attributionDate")}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
                error={!!errors.attributionDate || !!blocked}
                helperText={errors.attributionDate?.message ?? blocked}
                sx={{ flex: 1 }}
              />
            )}
          </Stack>
          <MonthCheckNotice month={month} />
          <OriginMonthNotice origin={origin} chosen={month.period} />
          {editing && (
            <TextField
              label="사유"
              required
              {...form.register("reason")}
              error={!!errors.reason}
              helperText={errors.reason?.message ?? "넣은 비용을 고치는 사유. 이력에 남습니다"}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SaveButton
          form="extra-cost-form"
          error={save.error}
          onReload={close}
          busy={save.isPending}
          disabled={
            month.checking ||
            month.unknown ||
            !!blocked ||
            origin.checking ||
            origin.unknown ||
            !!origin.blocked
          }
        >
          저장
        </SaveButton>
      </DialogActions>
    </Dialog>
  );
}

function DeleteExtraCostDialog({
  open,
  cost,
  onClose,
}: {
  open: boolean;
  cost: ExtraCost | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const minorUnit = useMinorUnits();
  // 띄워 둔 사이 귀속월이 마감되면 지울 수 없다. 열 때와 보내기 직전에 새로 읽는다.
  const origin = useOriginMonth(open ? cost?.attributionPeriod : undefined);
  // 닫을 때마다 바뀐다. 보내기 직전 확인을 기다리는 사이 닫았으면 보내지 않는다.
  const turn = useRef(0);
  const remove = useMutation({
    mutationFn: async (reason: string) => {
      unwrap(
        await api.DELETE("/api/v1/cost/extra-cost/{id}", {
          params: { path: { id: cost!.id! } },
          body: { version: cost!.version!, reason },
        }),
      );
      await afterExtraCostChange(queryClient);
    },
    onSuccess: () => {
      notify({ message: "부대비용을 삭제했습니다" });
      close();
    },
  });

  async function confirm(reason: string) {
    const opened = turn.current;
    if (!(await origin.stillOpen()) || opened !== turn.current) return;
    remove.mutate(reason);
  }

  function close() {
    turn.current += 1;
    // 오류로 끝났어도 지워졌을 수 있다. 귀속월이 마감됐으면 잠김으로 보이게 다시 읽는다.
    if (remove.isError || origin.blocked) void afterExtraCostChange(queryClient);
    remove.reset();
    onClose();
  }

  return (
    <ConfirmDialog
      open={open}
      title="부대비용 삭제"
      confirmLabel="삭제"
      destructive
      reason={{ label: "사유", required: true }}
      pending={remove.isPending}
      error={remove.error}
      confirmDisabled={origin.checking || origin.unknown || !!origin.blocked}
      onConfirm={(reason) => void confirm(reason)}
      onClose={close}
    >
      <div>
        {cost &&
          `${cost.costDate} ${extraCostTypeLabel(cost.costType)} ${formatAmount(cost.amount, minorUnit(cost.currency))} ${cost.currency}을(를) 지웁니다. 되돌릴 수 없습니다.`}
      </div>
      <OriginMonthNotice origin={origin} />
    </ConfirmDialog>
  );
}
