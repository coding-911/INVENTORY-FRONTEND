import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useParams } from "react-router";
import { z } from "zod";
import { SearchSelect } from "../common/SearchSelect";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterUserChange, afterUserDelete, userKeys } from "../../api/invalidation";
import { useMe } from "../../auth/me";
import { onInvalid } from "../common/focus";
import { useLeaveDeleted } from "../common/trail";
import { emailSchema, passwordSchema, setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useEditForm, useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SaveButton, SubmitButton, WorkError } from "../common/work";
import { USERS_PATH, useRoles, useUser, type User } from "./users";
import { Section, Sections } from "../common/Section";
import { FormGrid } from "../common/FormGrid";

/**
 * S-91 계정 상세. 이름·이메일·역할을 고치고, 화면 머리에서 사용 중지·다시 사용하고(MS8), 비밀번호를 초기화하고, 계정을
 * 지운다. 자기 역할·사용 여부 변경과 자기 삭제는 막는다(권한 매트릭스 1.6 R2). 역할·사용 여부를 바꾸면 그 사람의 세션이
 * 끊긴다(R5).
 */
export function UserDetailScreen() {
  const { id = "" } = useParams();
  const user = useUser(id);
  return (
    <QueryState
      query={user}
      notFound="없거나 삭제된 계정입니다."
      back={{ to: USERS_PATH, label: "사용자 목록" }}
    >
      {(data) => <UserDetail user={data} />}
    </QueryState>
  );
}

function UserDetail({ user }: { user: User }) {
  const me = useMe();
  const isMe = me.data?.id === user.id;
  const [deleting, setDeleting] = useState({ open: false, key: 0 });
  const [activating, setActivating] = useState({ open: false, key: 0 });
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        back={{ to: USERS_PATH, label: "사용자 목록" }}
        title={user.loginId}
        status={
          <>
            <StatusChip
              label={user.isActive ? "사용" : "사용 중지"}
              tone={user.isActive ? "positive" : "neutral"}
            />
            {user.mustChangePassword && <StatusChip label="비밀번호 변경 필요" tone="warning" />}
          </>
        }
        meta={`마지막 로그인 ${formatDateTime(user.lastLoginAt)} · 등록한 때 ${formatDateTime(user.createdAt)}`}
        actions={
          !isMe && (
            <>
              <Button
                variant="outlined"
                onClick={() => setActivating((d) => ({ open: true, key: d.key + 1 }))}
              >
                {user.isActive ? "사용 중지" : "다시 사용"}
              </Button>
              <Button
                color="error"
                variant="outlined"
                onClick={() => setDeleting((d) => ({ open: true, key: d.key + 1 }))}
              >
                계정 삭제
              </Button>
            </>
          )
        }
      />
      <EditForm key={user.id} user={user} isMe={isMe} />
      <Sections>
        <Section label="비밀번호 초기화">
          <ResetPasswordForm user={user} />
        </Section>
      </Sections>
      {!isMe && (
        <ActivationDialog
          key={`a${activating.key}`}
          user={user}
          open={activating.open}
          onClose={() => setActivating((d) => ({ ...d, open: false }))}
        />
      )}
      {!isMe && (
        <DeleteDialog
          key={deleting.key}
          user={user}
          open={deleting.open}
          onClose={() => setDeleting((d) => ({ ...d, open: false }))}
        />
      )}
    </Box>
  );
}

const editSchema = z.object({
  name: z.string().trim().min(1, "이름을 넣어 주세요").max(100, "100자까지 넣을 수 있습니다"),
  email: emailSchema,
  roleId: z.string().min(1, "역할을 골라 주세요"),
});
type EditForm = z.infer<typeof editSchema>;

function toForm(user: User): EditForm {
  return {
    name: user.name ?? "",
    email: user.email ?? "",
    roleId: user.role?.id ?? "",
  };
}

/** 폼 전체를 보낸다. 지금과 같은 값은 서버가 바꾸지 않은 것으로 본다(API "계정 수정"). */
function EditForm({ user, isMe }: { user: User; isMe: boolean }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const roles = useRoles();
  // 역할 목록을 읽기 전에도 select에 지금 역할 항목이 있어야 한다(값과 맞는 항목이 없으면 칸이 비어 보인다).
  const roleOptions = roles.data ?? (user.role ? [user.role] : []);
  const notify = useNotice();
  const edit = useEditForm({
    latest: user,
    toForm,
    resolver: () => zodResolver(editSchema),
    queryKey: userKeys.detail(user.id!),
  });
  const { form } = edit;
  const { errors, isDirty } = form.formState;
  useLeaveGuard(isDirty);
  const update = useMutation({
    // email은 빈 문자열이면 서버가 비운다.
    mutationFn: async (values: EditForm) =>
      unwrap(
        await api.PATCH("/api/v1/user/{id}", {
          params: { path: { id: user.id! } },
          body: { ...values, version: edit.version },
        }),
      ),
    onSuccess: (saved) => {
      edit.refill(saved);
      notify({ message: `${saved.loginId} 계정을 저장했습니다` });
      void afterUserChange(queryClient, user.id!, me.data?.id);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  useKeepFocus(update.isPending);

  async function reload() {
    if (await edit.reload()) update.reset();
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="계정 수정"
      inert={update.isPending}
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => update.mutate(values), onInvalid)}
    >
      {update.isError && <WorkError error={update.error} />}
      <FormGrid>
        <TextField label="로그인 ID" value={user.loginId ?? ""} disabled />
        <TextField
          label="이름"
          required
          {...form.register("name")}
          error={!!errors.name}
          helperText={errors.name?.message}
        />
        <TextField
          label="이메일"
          type="email"
          {...form.register("email")}
          error={!!errors.email}
          helperText={errors.email?.message}
        />
        <Controller
          control={form.control}
          name="roleId"
          render={({ field }) => (
            <SearchSelect
              label="역할"
              required
              options={roleOptions.map((role) => ({ value: role.id!, label: role.name ?? "" }))}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              inputRef={field.ref}
              disabled={isMe}
              error={!!errors.roleId}
              helperText={
                errors.roleId?.message ??
                (isMe
                  ? "자기 역할은 바꿀 수 없습니다"
                  : "바꾸면 그 사람은 바로 로그아웃되고, 다시 로그인하면 새 권한이 적용됩니다")
              }
            />
          )}
        />
      </FormGrid>
      <Box>
        <SaveButton
          page
          busy={update.isPending}
          disabled={!isDirty}
          error={update.error}
          onReload={() => void reload()}
        >
          저장
        </SaveButton>
      </Box>
    </Stack>
  );
}

const resetSchema = z
  .object({ newPassword: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "비밀번호가 서로 다릅니다",
  });
type ResetForm = z.infer<typeof resetSchema>;

/** 비밀번호 초기화. 그 사람은 다음 로그인 때 새 비밀번호로 바꿔야 한다(가이드 O2). */
function ResetPasswordForm({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const form = useForm<ResetForm>({
    resolver: zodResolver(resetSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });
  const reset = useMutation({
    mutationFn: async ({ newPassword }: ResetForm) =>
      unwrap(
        await api.POST("/api/v1/user/{id}/password-reset", {
          params: { path: { id: user.id! } },
          body: { newPassword },
        }),
      ),
    onSuccess: async () => {
      form.reset();
      await afterUserChange(queryClient, user.id!, me.data?.id);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors, isDirty } = form.formState;
  useLeaveGuard(isDirty);

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="비밀번호 초기화"
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => reset.mutate(values), onInvalid)}
    >
      {reset.isSuccess && (
        <Alert severity="success">
          비밀번호를 초기화했습니다. 본인에게 전달해 주세요. 다음 로그인 때 새 비밀번호로 바꿔야
          합니다.
        </Alert>
      )}
      {reset.isError && <WorkError error={reset.error} />}
      <FormGrid>
        <TextField
          label="새 비밀번호"
          required
          type="password"
          autoComplete="new-password"
          {...form.register("newPassword")}
          error={!!errors.newPassword}
          helperText={errors.newPassword?.message}
        />
        <TextField
          label="새 비밀번호 확인"
          required
          type="password"
          autoComplete="new-password"
          {...form.register("confirmPassword")}
          error={!!errors.confirmPassword}
          helperText={errors.confirmPassword?.message}
        />
      </FormGrid>
      <Box>
        <SubmitButton variant="outlined" busy={reset.isPending}>
          비밀번호 초기화
        </SubmitButton>
      </Box>
    </Stack>
  );
}

/**
 * 사용 중지·다시 사용(MS8). 사용 중지하면 그 사람은 바로 로그아웃되고 로그인할 수 없다(R5). 연 때의 version을 보낸다(key로
 * 새로 만든다).
 */
function ActivationDialog({
  user: latest,
  open,
  onClose,
}: {
  user: User;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useMe();
  const [user] = useState(latest);
  const notify = useNotice();
  const active = !user.isActive;
  const verb = active ? "다시 사용" : "사용 중지";
  const change = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/user/{id}", {
          params: { path: { id: user.id! } },
          body: { isActive: active, version: user.version! },
        }),
      ),
    onSuccess: async (saved) => {
      notify({
        message: `${saved.loginId} 계정을 ${active ? "다시 사용합니다" : "사용 중지했습니다"}`,
      });
      onClose();
      await afterUserChange(queryClient, user.id!, me.data?.id);
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`계정 ${verb}`}
      confirmLabel={verb}
      destructive={!active}
      pending={change.isPending}
      error={change.error}
      onConfirm={() => change.mutate()}
      onClose={onClose}
    >
      <Typography>
        {active
          ? `${user.loginId} 계정을 다시 쓰게 합니다. 그 사람은 지금 역할로 다시 로그인할 수 있습니다.`
          : `${user.loginId} 계정을 사용 중지합니다. 그 사람은 바로 로그아웃되고 다시 사용할 때까지 로그인할 수 없습니다. 처리한 기록은 그대로 남습니다.`}
      </Typography>
    </ConfirmDialog>
  );
}

/** 계정 삭제. 되돌릴 수 없고 같은 로그인 ID는 다시 쓸 수 없다(가이드 O2). 연 때의 version을 보낸다(key로 새로 만든다). */
function DeleteDialog({
  user: latest,
  open,
  onClose,
}: {
  user: User;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [user] = useState(latest);
  const leave = useLeaveDeleted(USERS_PATH);
  const release = useLeaveGuard(false);
  const notify = useNotice();
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/user/{id}", {
          params: { path: { id: user.id! } },
          body: { version: user.version! },
        }),
      ),
    onSuccess: async () => {
      await afterUserDelete(queryClient, user.id!);
      notify({ message: `${user.loginId} 계정을 삭제했습니다` });
      release();
      leave();
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title="계정 삭제"
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={() => {
        onClose();
        // 지워졌으면 다시 읽은 상세가 없는 계정으로 보인다.
        if (remove.isError) void afterUserChange(queryClient, user.id!, undefined);
      }}
    >
      <Typography>
        {user.loginId} 계정을 지웁니다. 되돌릴 수 없고, 같은 로그인 ID는 다시 쓸 수 없습니다. 처리한
        기록은 이름과 함께 그대로 남습니다. 다시 쓸 수도 있다면 사용 중지하세요.
      </Typography>
    </ConfirmDialog>
  );
}
