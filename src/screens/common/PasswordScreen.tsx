import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { useMe } from "../../auth/me";
import type { LoginNotice } from "./paths";

// 비밀번호 규칙은 없고 빈 값만 막는다. 길이는 해시 한도인 UTF-8 72바이트까지 (API 명세서 1.9, #100).
const MAX_BYTES = 72;
const password = z
  .string()
  .min(1, "비밀번호를 넣어 주세요")
  .refine((value) => new TextEncoder().encode(value).length <= MAX_BYTES, {
    message: "비밀번호가 너무 깁니다 (영문 72자, 한글 24자까지)",
  });

const changeSchema = z
  .object({
    currentPassword: z.string().min(1, "지금 비밀번호를 넣어 주세요"),
    newPassword: password,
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
      <Typography variant="h5" component="h1" gutterBottom>
        비밀번호 변경
      </Typography>
      {mustChange && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          처음 로그인했거나 비밀번호가 초기화되었습니다. 새 비밀번호로 바꿔야 다른 화면을 쓸 수
          있습니다.
        </Alert>
      )}
      <ChangePasswordForm />
      {!mustChange && (
        <>
          <Divider sx={{ my: 4 }} />
          <WithdrawForm />
        </>
      )}
    </Box>
  );
}

/** 서버가 세션을 끊었으니 안내를 담아 S-01로 간다. 남은 캐시는 S-01이 지운다. */
function useSignOutTo(notice: string) {
  const navigate = useNavigate();
  return () => {
    const state: LoginNotice = { notice };
    void navigate("/login", { replace: true, state });
  };
}

/** 서버가 준 칸별 오류를 폼 칸에 붙인다. 붙일 칸이 없으면 false. */
function setFieldErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const known = error.fieldErrors.filter((e) => e.field in form.getValues());
  known.forEach((e) => form.setError(e.field as Path<T>, { message: e.message }));
  return known.length > 0;
}

function ChangePasswordForm() {
  const signOut = useSignOutTo("비밀번호를 바꿨습니다. 새 비밀번호로 다시 로그인해 주세요.");
  const form = useForm<ChangeForm>({
    resolver: zodResolver(changeSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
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
      onSubmit={form.handleSubmit((values) => change.mutate(values))}
    >
      {change.isError && <Alert severity="error">{errorMessage(change.error)}</Alert>}
      <TextField
        label="지금 비밀번호"
        type="password"
        autoComplete="current-password"
        {...form.register("currentPassword")}
        error={!!errors.currentPassword}
        helperText={errors.currentPassword?.message}
      />
      <TextField
        label="새 비밀번호"
        type="password"
        autoComplete="new-password"
        {...form.register("newPassword")}
        error={!!errors.newPassword}
        helperText={errors.newPassword?.message}
      />
      <TextField
        label="새 비밀번호 확인"
        type="password"
        autoComplete="new-password"
        {...form.register("confirmPassword")}
        error={!!errors.confirmPassword}
        helperText={errors.confirmPassword?.message}
      />
      <Button type="submit" variant="contained" disabled={change.isPending}>
        비밀번호 바꾸기
      </Button>
    </Stack>
  );
}

function WithdrawForm() {
  const [confirming, setConfirming] = useState(false);
  const signOut = useSignOutTo("회원 탈퇴했습니다.");
  const form = useForm<WithdrawForm>({
    resolver: zodResolver(withdrawSchema),
    defaultValues: { password: "" },
  });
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
      onSubmit={form.handleSubmit(() => setConfirming(true))}
    >
      <Typography variant="h6" component="h2">
        회원 탈퇴
      </Typography>
      {withdraw.isError && <Alert severity="error">{errorMessage(withdraw.error)}</Alert>}
      <TextField
        label="비밀번호"
        type="password"
        autoComplete="current-password"
        {...form.register("password")}
        error={!!errors.password}
        helperText={errors.password?.message}
      />
      <Button type="submit" color="error" variant="outlined" disabled={withdraw.isPending}>
        탈퇴하기
      </Button>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>회원 탈퇴</DialogTitle>
        <DialogContent>
          <DialogContentText>
            탈퇴하면 되돌릴 수 없고, 같은 로그인 ID는 다시 쓸 수 없습니다. 처리한 기록은 이름과 함께
            그대로 남습니다.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>취소</Button>
          <Button
            color="error"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate(form.getValues())}
          >
            탈퇴
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
