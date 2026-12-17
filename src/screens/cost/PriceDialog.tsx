import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type Path } from "react-hook-form";
import { z } from "zod";
import { ApiError, errorMessage } from "../../api/errors";
import { KRW, useCurrencies } from "./currencies";
import { TAX_TYPES } from "./prices";
import { dialogClose } from "../common/dialog";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { NumberField } from "../common/numbers";
import {
  isVersionConflict,
  preventEnterSubmit,
  SaveButton,
  sentLineLabel,
  WorkError,
} from "../common/work";
import { useClosedMonth } from "../inventory/closing";

// 단가는 0 이상, 정수 15자리·소수 4자리, 환율은 0보다 크고 정수 12자리·소수 6자리 (요청 검사와 같다).
export const AMOUNT = /^\d{1,15}(\.\d{1,4})?$/;
const RATE = /^\d{1,12}(\.\d{1,6})?$/;

/** 외화면 환율과 환율 기준일이 있어야 한다(#94). 단가·부대비용·대여료 폼이 같이 쓴다. */
export function checkExchangeRate(
  v: { currency: string; exchangeRate: string; exchangeRateDate: string },
  ctx: z.RefinementCtx,
) {
  if (v.currency === KRW) return;
  if (!RATE.test(v.exchangeRate) || Number(v.exchangeRate) <= 0) {
    ctx.addIssue({
      code: "custom",
      path: ["exchangeRate"],
      message: "0보다 큰 환율을 소수 여섯째 자리까지 넣어 주세요",
    });
  }
  if (!v.exchangeRateDate) {
    ctx.addIssue({
      code: "custom",
      path: ["exchangeRateDate"],
      message: "환율 기준일을 넣어 주세요",
    });
  }
}

/** 대화상자 칸. 거래 문서 단가는 과세 구분, 초기 재고 단가는 평가 근거(note)를 쓰고, 대여료는 둘 다 없다. */
export interface PriceValues {
  amount: string;
  currency: string;
  exchangeRate: string;
  exchangeRateDate: string;
  taxType: string;
  note: string;
  attributionBasis: string;
  attributionDate: string;
  reason: string;
}

function schemaOf(reasonRequired: boolean) {
  return z
    .object({
      amount: z.string().trim().regex(AMOUNT, "0 이상의 숫자를 소수 넷째 자리까지 넣어 주세요"),
      currency: z.string().min(1, "통화를 골라 주세요"),
      exchangeRate: z.string().trim(),
      exchangeRateDate: z.string(),
      taxType: z.string(),
      note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
      attributionBasis: z.string(),
      attributionDate: z.string(),
      reason: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      checkExchangeRate(v, ctx);
      if (v.attributionBasis === "MANUAL" && !v.attributionDate) {
        ctx.addIssue({
          code: "custom",
          path: ["attributionDate"],
          message: "귀속일을 넣어 주세요",
        });
      }
      if (reasonRequired && !v.reason) {
        ctx.addIssue({ code: "custom", path: ["reason"], message: "사유를 넣어 주세요" });
      }
    });
}

/**
 * 서버가 짚은 칸(한 줄씩 보내므로 `lines[0].unitPrice`의 줄 번호는 버린다) → 대화상자의 칸. 지금 숨은 칸(원화의 환율, 직접
 * 고름이 아닌 귀속일)의 오류는 그 칸을 숨긴 고르기 칸에 보인다.
 */
function fieldOf(field: string, values: PriceValues): Path<PriceValues> | undefined {
  const name = field.replace(/^lines\[\d+]\./, "");
  if (name === "unitPrice" || name === "unitCost") return "amount";
  if (name.startsWith("exchangeRate") && values.currency === KRW) return "currency";
  if (name === "attributionDate" && values.attributionBasis !== "MANUAL") return "attributionBasis";
  return name in values ? (name as Path<PriceValues>) : undefined;
}

const NOTICE_DELAY_MS = 500;

/** 잠깐 뒤에 보인다. 금방 끝나는 조회에서 안내가 깜박이지 않게 한다. */
function Delayed({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? children : null;
}

/**
 * 단가 넣기·고치기·비우기 대화상자 (S-34 품목 단가, S-84-cost 초기 단가, S-72 대여료). 원래 통화 단가와 통화, 외화면 환율과
 * 환율 기준일(#94), 귀속 기준(#103)을 넣는다. 보낸 값이 그 단가의 전체라(빠진 칸은 비운다) 지금 값으로 채워 연다.
 * 넣은 단가를 바꾸거나 비울 때 사유가 필요하면 `reasonRequired`. 저장(`onSave(values, false)`)·비우기
 * (`onSave(values, true)`, 사유만 쓴다)는 부른 화면이 요청을 만든다.
 *
 * 저장한 값이 반영됐는지 모르거나(응답을 잃음) 다른 사람이 먼저 고쳤을 수 있으므로, 저장이 실패한 뒤 닫으면 `onReload`로
 * 부른 화면이 다시 읽는다. 버전 충돌이면 저장 대신 "최신 내용 다시 보기"를 둔다. `initial`은 연 때의 값이어야 한다
 * (다시 읽어도 넣던 값이 바뀌지 않게).
 *
 * `attributionDates`(귀속 기준 → 그 날짜)를 주면 처음 넣는 단가의 귀속월이 마감됐는지 본다. 서버는 처음 넣는 단가를
 * 마감된 달에도 받지만 넣자마자 잠기므로(INV-85), 경고하고 "확인했습니다"를 골라야 저장한다. 직접 고름은 귀속일로 본다.
 * 열 때와 보내기 직전에 새로 읽는다. 읽는 중이거나 못 읽으면 알리고, 알 때까지 저장하지 않는다.
 */
export function PriceDialog({
  open,
  title,
  summary,
  amountLabel,
  initial,
  hasPrice,
  reasonRequired,
  bases,
  extra,
  attributionDates,
  onSave,
  onReload,
  onClose,
}: {
  open: boolean;
  title: string;
  summary: ReactNode;
  amountLabel: string;
  initial: PriceValues;
  hasPrice: boolean;
  reasonRequired: boolean;
  bases: { value: string; label: string }[];
  extra?: "taxType" | "note";
  attributionDates?: Partial<Record<string, string>>;
  onSave: (values: PriceValues, clear: boolean) => Promise<unknown>;
  onReload: () => unknown;
  onClose: () => void;
}) {
  const schema = useMemo(() => schemaOf(reasonRequired), [reasonRequired]);
  const form = useForm<PriceValues>({ resolver: zodResolver(schema), values: initial });
  const currencies = useCurrencies(true);
  const notify = useNotice();
  // 닫을 때마다 바뀐다. 보내기 직전 확인을 기다리는 사이 닫았으면 보내지 않는다.
  const turn = useRef(0);
  // 연 뒤에 문서가 확정되면 서버가 사유를 요구한다. 그때 칸을 보여 주고 닫을 때까지 둔다.
  const [asked, setAsked] = useState(false);
  const askReason = reasonRequired || asked;
  const save = useMutation({
    mutationFn: ({ values, clear }: { values: PriceValues; clear: boolean }) =>
      onSave(values, clear),
    onSuccess: (_, sent) => {
      notify({ message: `${amountLabel}를 ${sent.clear ? "비웠습니다" : "저장했습니다"}` });
      close();
    },
    onError: (error) => {
      setFieldErrors(form, error, (field) => fieldOf(field, form.getValues()));
      if (error instanceof ApiError && error.fieldErrors.some((e) => e.field === "reason")) {
        setAsked(true);
      }
    },
  });
  const { errors, isDirty } = form.formState;
  const amount = useWatch({ control: form.control, name: "amount" });
  const currency = useWatch({ control: form.control, name: "currency" });
  const exchangeRate = useWatch({ control: form.control, name: "exchangeRate" });
  const basis = useWatch({ control: form.control, name: "attributionBasis" });
  const manualDate = useWatch({ control: form.control, name: "attributionDate" });
  const attributedOn = basis === "MANUAL" ? manualDate : attributionDates?.[basis];
  // 닫혀 있으면 읽지 않는다. 열 때마다 새로 읽는다(화면을 띄워 둔 사이 마감됐을 수 있다).
  const month = useClosedMonth(
    open && attributionDates && !hasPrice ? attributedOn || undefined : undefined,
  );
  const locksNow = month.closed;
  // 다시 읽는 동안에는 전에 읽은 값으로 저장하지 않는다.
  const checking = month.isPending || month.isFetching || month.isPaused;
  // 못 읽은 달은 열린 달로 보지 않는다(마감됐으면 넣자마자 잠긴다).
  const lockUnknown = !checking && !!month.error;
  // 확인은 저장할 값에 걸린다. 귀속월·금액·통화·환율 가운데 하나라도 바뀌면 다시 확인한다.
  const lockedMonth = attributedOn?.slice(0, 7);
  const lockKey = [lockedMonth, amount, currency, currency === KRW ? "" : exchangeRate].join("|");
  const [ackedKey, setAckedKey] = useState<string | null>(null);
  const lockAck = ackedKey === lockKey;
  // 꺼진 통화로 넣은 단가도 고칠 수 있게 지금 통화는 목록에 남긴다.
  const codes = [
    ...new Set([KRW, ...(currencies.data ?? []).map((c) => c.code!), initial.currency]),
  ].filter(Boolean);

  function close() {
    turn.current += 1;
    if (save.isError) void onReload();
    save.reset();
    setAckedKey(null);
    setAsked(false);
    // 같은 줄을 다시 열면 values가 같아 폼이 다시 채워지지 않으므로 넣던 값(사유 등)을 지운다.
    form.reset();
    onClose();
  }

  async function submit(values: PriceValues) {
    const opened = turn.current;
    // 연 뒤에 마감됐을 수 있다. 못 읽었거나 확인받지 않은 마감 달이면 보내지 않고 아래 안내를 보인다.
    const closed = await month.recheck();
    if (opened !== turn.current || closed === undefined || (closed && !lockAck)) return;
    save.mutate({ values, clear: false });
  }

  async function clear() {
    if (reasonRequired && !(await form.trigger("reason", { shouldFocus: true }))) return;
    save.mutate({ values: form.getValues(), clear: true });
  }

  return (
    <Dialog
      open={open}
      onClose={(event, reason) =>
        dialogClose(close, { dirty: isDirty || ackedKey !== null, pending: save.isPending })(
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
          id="price-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={(event) => void form.handleSubmit(submit, onInvalid)(event)}
          onKeyDown={preventEnterSubmit}
        >
          <Typography variant="body2" color="text.secondary">
            {summary}
          </Typography>
          {save.isError && (
            <WorkError error={save.error} fieldLabel={sentLineLabel([amountLabel])} />
          )}
          <Stack direction="row" spacing={2}>
            <NumberField
              decimal
              label={amountLabel}
              required
              autoFocus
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
                slotProps={{ inputLabel: { shrink: true } }}
                error={!!errors.exchangeRateDate}
                helperText={errors.exchangeRateDate?.message}
                sx={{ flex: 1 }}
              />
            </Stack>
          )}
          {extra === "taxType" ? (
            <Controller
              control={form.control}
              name="taxType"
              render={({ field }) => (
                <TextField select label="과세 구분" {...field}>
                  <MenuItem value="">정하지 않음</MenuItem>
                  {TAX_TYPES.map((t) => (
                    <MenuItem key={t.value} value={t.value}>
                      {t.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          ) : extra === "note" ? (
            <TextField
              label="평가 근거"
              multiline
              minRows={2}
              {...form.register("note")}
              error={!!errors.note}
              helperText={errors.note?.message}
            />
          ) : null}
          <Stack direction="row" spacing={2}>
            <Controller
              control={form.control}
              name="attributionBasis"
              render={({ field }) => (
                <TextField
                  select
                  label="귀속 기준"
                  {...field}
                  error={!!errors.attributionBasis}
                  helperText={
                    errors.attributionBasis?.message ??
                    "금액이 들어가는 달. 그 달이 마감되면 바꿀 수 없습니다"
                  }
                  sx={{ flex: 1 }}
                >
                  {bases.map((b) => (
                    <MenuItem key={b.value} value={b.value}>
                      {b.label}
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
                slotProps={{ inputLabel: { shrink: true } }}
                error={!!errors.attributionDate}
                helperText={errors.attributionDate?.message}
                sx={{ flex: 1 }}
              />
            )}
          </Stack>
          {locksNow && (
            <Alert severity="warning">
              {lockedMonth}은(는) 마감된 달입니다. 저장하면 이 {amountLabel}는 바로 잠겨, 마감을
              풀기 전에는 고치거나 비울 수 없습니다.
              <FormControlLabel
                sx={{ display: "flex", mt: 1 }}
                control={
                  <Checkbox
                    checked={lockAck}
                    onChange={(e) => setAckedKey(e.target.checked ? lockKey : null)}
                  />
                }
                label="금액을 다시 확인했습니다"
              />
            </Alert>
          )}
          {month.isPaused ? (
            <Alert severity="warning">
              네트워크가 끊겨 귀속월({lockedMonth})이 마감됐는지 확인하지 못하고 있습니다. 연결되면
              다시 확인합니다.
            </Alert>
          ) : (
            checking && (
              <Delayed>
                <Typography variant="body2" color="text.secondary" role="status">
                  귀속월({lockedMonth})이 마감됐는지 확인하는 중입니다.
                </Typography>
              </Delayed>
            )
          )}
          {lockUnknown && (
            <Alert
              severity="error"
              action={
                <Button
                  color="inherit"
                  size="small"
                  sx={{ whiteSpace: "nowrap" }}
                  onClick={() => void month.refetch()}
                >
                  다시 확인
                </Button>
              }
            >
              귀속월({lockedMonth})이 마감됐는지 확인하지 못해 저장할 수 없습니다.{" "}
              {errorMessage(month.error)}
            </Alert>
          )}
          {askReason && (
            <TextField
              label="사유"
              required
              {...form.register("reason")}
              error={!!errors.reason}
              helperText={
                errors.reason?.message ??
                `넣은 ${amountLabel}를 바꾸거나 비우는 사유. 이력에 남습니다`
              }
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {hasPrice && !isVersionConflict(save.error) && (
          <Button
            color="error"
            onClick={() => void clear()}
            disabled={save.isPending}
            sx={{ mr: "auto" }}
          >
            비우기
          </Button>
        )}
        {/* 보내기 직전 확인은 시간 제한이 없어, 기다리는 동안에도 닫을 수 있게 둔다. */}
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SaveButton
          form="price-form"
          error={save.error}
          onReload={close}
          busy={save.isPending}
          disabled={checking || lockUnknown || (locksNow && !lockAck)}
        >
          저장
        </SaveButton>
      </DialogActions>
    </Dialog>
  );
}

/** 보낼 값. 원화는 환율·기준일을 보내지 않는다(서버가 1로 둔다), 직접 고름이 아니면 귀속일도. */
export function termsOf(values: PriceValues) {
  const foreign = values.currency !== KRW;
  return {
    currency: values.currency,
    exchangeRate: foreign ? values.exchangeRate.trim() : undefined,
    exchangeRateDate: foreign ? values.exchangeRateDate : undefined,
    attributionDate: values.attributionBasis === "MANUAL" ? values.attributionDate : undefined,
  };
}
