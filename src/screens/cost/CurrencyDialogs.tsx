import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  Typography,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterCurrencyChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { Currency } from "./currencies";
import { dialogClose } from "../common/dialog";

const nameSchema = z
  .string()
  .trim()
  .min(1, "이름을 넣어 주세요")
  .max(50, "50자까지 넣을 수 있습니다");

// ISO 4217: 영문 대문자 3자, 소수 자리 0~4 (API "통화 추가").
const MINOR_UNITS = [0, 1, 2, 3, 4];

const addSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "영문 3자로 넣어 주세요 (예: EUR)"),
  name: nameSchema,
  minorUnit: z.number().int().min(0).max(4),
  isActive: z.boolean(),
});
type AddForm = z.input<typeof addSchema>;
type AddValues = z.output<typeof addSchema>;

const ADD_EMPTY: AddForm = { code: "", name: "", minorUnit: 2, isActive: false };

/** S-93 통화 등록. 코드·소수 자리는 나중에 바꿀 수 없다(금액 기록이 기댄다). */
export function CurrencyAddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const form = useForm<AddForm, unknown, AddValues>({
    resolver: zodResolver(addSchema),
    defaultValues: ADD_EMPTY,
  });
  const add = useMutation({
    mutationFn: async (body: AddValues) =>
      unwrap(await api.POST("/api/v1/cost/currency", { body })),
    onSuccess: async (_, { name }) => {
      await afterCurrencyChange(queryClient);
      notify({ message: `${name} 통화를 등록했습니다` });
      close();
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;

  function close() {
    // 오류로 끝났어도 반영됐을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다(아래 대화상자도 같다).
    if (add.isError) void afterCurrencyChange(queryClient);
    form.reset(ADD_EMPTY);
    add.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: add.isPending })}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>통화 등록</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="currency-add"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label="통화 등록"
          onSubmit={form.handleSubmit((values) => add.mutate(values), onInvalid)}
          onKeyDown={preventEnterSubmit}
        >
          {add.isError && <WorkError error={add.error} />}
          <TextField
            label="통화 코드"
            required
            autoComplete="off"
            {...form.register("code")}
            slotProps={{ htmlInput: { maxLength: 3, style: { textTransform: "uppercase" } } }}
            error={!!errors.code}
            helperText={errors.code?.message ?? "ISO 4217 코드. 등록한 뒤에는 바꿀 수 없습니다"}
          />
          <TextField
            label="이름"
            required
            {...form.register("name")}
            error={!!errors.name}
            helperText={errors.name?.message}
          />
          <Controller
            control={form.control}
            name="minorUnit"
            render={({ field }) => (
              <TextField
                select
                label="소수 자리"
                {...field}
                onChange={(e) => field.onChange(Number(e.target.value))}
                helperText="금액을 보여 주고 반올림하는 자리. 등록한 뒤에는 바꿀 수 없습니다"
              >
                {MINOR_UNITS.map((unit) => (
                  <MenuItem key={unit} value={unit}>
                    {unit}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <FormControlLabel
                label="바로 사용"
                control={
                  <Checkbox
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                  />
                }
              />
            )}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={add.isPending}>
          취소
        </Button>
        <SubmitButton form="currency-add" busy={add.isPending}>
          등록
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}

const renameSchema = z.object({ name: nameSchema });
type RenameForm = z.infer<typeof renameSchema>;

/** S-93 통화 이름 바꾸기. */
export function CurrencyRenameDialog({
  open,
  currency,
  onClose,
}: {
  open: boolean;
  currency: Currency | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const form = useForm<RenameForm>({
    resolver: zodResolver(renameSchema),
    values: { name: currency?.name ?? "" },
  });
  const rename = useMutation({
    mutationFn: async ({ name }: RenameForm) =>
      unwrap(
        await api.PATCH("/api/v1/cost/currency/{code}", {
          params: { path: { code: currency?.code ?? "" } },
          body: { name },
        }),
      ),
    onSuccess: async () => {
      await afterCurrencyChange(queryClient);
      notify({ message: `${currency?.code} 통화의 이름을 바꿨습니다` });
      close();
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;

  function close() {
    if (rename.isError) void afterCurrencyChange(queryClient);
    form.reset({ name: currency?.name ?? "" });
    rename.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: rename.isPending })}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>{currency?.code} 이름 바꾸기</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="currency-rename"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label="통화 이름 바꾸기"
          onSubmit={form.handleSubmit((values) => rename.mutate(values), onInvalid)}
          onKeyDown={preventEnterSubmit}
        >
          {rename.isError && <WorkError error={rename.error} />}
          <TextField
            label="이름"
            required
            {...form.register("name")}
            error={!!errors.name}
            helperText={errors.name?.message}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={rename.isPending}>
          취소
        </Button>
        <SubmitButton form="currency-rename" busy={rename.isPending}>
          저장
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}

/**
 * S-93 통화 사용 중지·다시 사용 확인. 모든 금액 입력 화면에 영향이 있어 한 번 더 묻는다
 * (가이드 O3 "하고 나면 바뀌는 것").
 */
export function CurrencyActiveDialog({
  open,
  currency,
  onClose,
}: {
  open: boolean;
  currency: Currency | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const turnOn = !currency?.isActive;
  const change = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/cost/currency/{code}", {
          params: { path: { code: currency?.code ?? "" } },
          body: { isActive: turnOn },
        }),
      ),
    onSuccess: async () => {
      await afterCurrencyChange(queryClient);
      notify({
        message: `${currency?.name} 통화를 ${turnOn ? "다시 사용합니다" : "사용 중지했습니다"}`,
      });
      close();
    },
  });

  function close() {
    if (change.isError) void afterCurrencyChange(queryClient);
    change.reset();
    onClose();
  }

  const label = `${currency?.code}(${currency?.name})`;
  return (
    <ConfirmDialog
      open={open}
      title={`${label} ${turnOn ? "다시 사용" : "사용 중지"}`}
      confirmLabel={turnOn ? "다시 사용" : "사용 중지"}
      pending={change.isPending}
      error={change.error}
      onConfirm={() => change.mutate()}
      onClose={close}
    >
      <Typography>
        {turnOn
          ? "금액을 넣는 곳에서 이 통화를 고를 수 있고 통화·환율 칸이 보입니다."
          : "새 금액에는 이 통화를 고를 수 없습니다. 이미 넣은 금액은 그대로입니다."}
      </Typography>
    </ConfirmDialog>
  );
}
