import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Stack, TextField, Typography } from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { useMe } from "../../auth/me";
import { ConfirmDialog } from "./ConfirmDialog";
import { onInvalid } from "./focus";
import { passwordSchema, setFieldErrors } from "./forms";
import { useLeaveGuard } from "./leave";
import { PageHeader } from "./PageHeader";
import type { LoginNotice } from "./paths";
import { preventEnterSubmit, SubmitButton, WorkError } from "./work";

const changeSchema = z
  .object({
    currentPassword: z.string().min(1, "지금 비밀번호를 넣어 주세요"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "새 비밀번호가 서로 다릅니다",
  });
type ChangeForm = z.infer<typeof changeSchema>;

const withdrawSchema = z.object({ password: z.string().min(1, "비밀번호를 넣어 주세요") });
type WithdrawForm = z.infer<typeof withdrawSchema>;

/**
 * S-02 비밀번호 변경. 본인 비밀번호를 바꾸거나 회원 탈퇴한다. 둘 다 끝나면 서버가 세션을
 * 끊으므로 S-01로 돌아간다. 비밀번호를 바꿔야 하는 동안은 탈퇴할 수 없다(API "회원 탈퇴").
 */
export function PasswordScreen() {
  const me = useMe();
  const mustChange = me.data?.mustChangePassword === true;
  return (
    <Box sx={{ maxWidth: 420 }}>
      <PageHeader title="비밀번호 변경" />
      {mustChange && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          처음 로그인했거나 비밀번호가 초기화되었습니다. 새 비밀번호로 바꿔야 다른 화면을 쓸 수
          있습니다.
        </Alert>
      )}
      <ChangePasswordForm mustChange={mustChange} />
      {!mustChange && (
        <Box sx={{ mt: 6 }}>
          <WithdrawForm />
        </Box>
      )}
    </Box>
  );
}

/** 서버가 세션을 끊었으니 안내를 담아 S-01로 간다. 남은 캐시는 S-01이 지운다. */
function useSignOutTo(notice: string, release: () => void) {
  const navigate = useNavigate();
  return () => {
    release();
    const state: LoginNotice = { notice };
    void navigate("/login", { replace: true, state });
  };
}

/** 받은 비밀번호를 그대로 쓰면 서버가 막는다(PASSWORD_UNCHANGED, MS11). 보내기 전에 같은 문구로 알린다. */
const UNCHANGED = "받은 비밀번호와 다른 비밀번호로 바꿔 주세요";

function ChangePasswordForm({ mustChange }: { mustChange: boolean }) {
  const form = useForm<ChangeForm>({
    resolver: zodResolver(changeSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const release = useLeaveGuard(form.formState.isDirty);
  const signOut = useSignOutTo(
    "비밀번호를 바꿨습니다. 새 비밀번호로 다시 로그인해 주세요.",
    release,
  );
  const change = useMutation({
    mutationFn: async ({ currentPassword, newPassword }: ChangeForm) =>
      unwrap(
        await api.POST("/api/v1/user/me/password", { body: { currentPassword, newPassword } }),
      ),
    onSuccess: signOut,
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="비밀번호 변경"
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => {
        if (mustChange && values.newPassword === values.currentPassword) {
          form.setError("newPassword", { message: UNCHANGED }, { shouldFocus: true });
          return;
        }
        change.mutate(values);
      }, onInvalid)}
    >
      {change.isError && <WorkError error={change.error} listFields={false} />}
      <TextField
        label="지금 비밀번호"
        type="password"
        required
        autoComplete="current-password"
        {...form.register("currentPassword")}
        error={!!errors.currentPassword}
        helperText={errors.currentPassword?.message}
      />
      <TextField
        label="새 비밀번호"
        type="password"
        required
        autoComplete="new-password"
        {...form.register("newPassword")}
        error={!!errors.newPassword}
        helperText={errors.newPassword?.message}
      />
      <TextField
        label="새 비밀번호 확인"
        type="password"
        required
        autoComplete="new-password"
        {...form.register("confirmPassword")}
        error={!!errors.confirmPassword}
        helperText={errors.confirmPassword?.message}
      />
      <Box>
        <SubmitButton page busy={change.isPending}>
          비밀번호 바꾸기
        </SubmitButton>
      </Box>
    </Stack>
  );
}

function WithdrawForm() {
  const [confirming, setConfirming] = useState(false);
  const form = useForm<WithdrawForm>({
    resolver: zodResolver(withdrawSchema),
    defaultValues: { password: "" },
  });
  const signOut = useSignOutTo("회원 탈퇴했습니다.", useLeaveGuard(form.formState.isDirty));
  const withdraw = useMutation({
    mutationFn: async (body: WithdrawForm) => unwrap(await api.DELETE("/api/v1/user/me", { body })),
    onSuccess: signOut,
    onError: (error) => setFieldErrors(form, error),
    onSettled: () => setConfirming(false),
  });
  const { errors } = form.formState;

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="회원 탈퇴"
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit(() => setConfirming(true), onInvalid)}
    >
      <Typography variant="h6" component="h2">
        회원 탈퇴
      </Typography>
      {withdraw.isError && <WorkError error={withdraw.error} listFields={false} />}
      <TextField
        label="비밀번호"
        type="password"
        required
        autoComplete="current-password"
        {...form.register("password")}
        error={!!errors.password}
        helperText={errors.password?.message}
      />
      <Box>
        <SubmitButton busy={withdraw.isPending} color="error" variant="outlined">
          탈퇴하기
        </SubmitButton>
      </Box>
      <ConfirmDialog
        open={confirming}
        title="회원 탈퇴"
        confirmLabel="탈퇴"
        destructive
        pending={withdraw.isPending}
        onConfirm={() => withdraw.mutate(form.getValues())}
        onClose={() => setConfirming(false)}
      >
        <Typography>
          탈퇴하면 되돌릴 수 없고, 같은 로그인 ID는 다시 쓸 수 없습니다. 처리한 기록은 이름과 함께
          그대로 남습니다.
        </Typography>
      </ConfirmDialog>
    </Stack>
  );
}
