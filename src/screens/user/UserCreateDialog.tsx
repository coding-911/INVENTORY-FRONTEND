import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { SearchSelect } from "../common/SearchSelect";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterUserCreate } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { emailSchema, passwordSchema, setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import { useRoles } from "./users";
import { dialogClose } from "../common/dialog";

const schema = z
  .object({
    loginId: z
      .string()
      .trim()
      .min(1, "로그인 ID를 넣어 주세요")
      .max(50, "50자까지 넣을 수 있습니다"),
    name: z.string().trim().min(1, "이름을 넣어 주세요").max(100, "100자까지 넣을 수 있습니다"),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    roleId: z.string().min(1, "역할을 골라 주세요"),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "비밀번호가 서로 다릅니다",
  });
type CreateForm = z.infer<typeof schema>;

const EMPTY: CreateForm = {
  loginId: "",
  name: "",
  email: "",
  password: "",
  confirmPassword: "",
  roleId: "",
};

/**
 * S-91 계정 등록. 로그인 ID는 나중에 바꿀 수 없다. 등록한 계정은 처음 로그인할 때 비밀번호를
 * 바꿔야 한다(가이드 O2).
 */
export function UserCreateDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const roles = useRoles();
  const notify = useNotice();
  const form = useForm<CreateForm>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const create = useMutation({
    mutationFn: async ({ loginId, name, email, password, roleId }: CreateForm) =>
      unwrap(
        await api.POST("/api/v1/user", {
          body: { loginId, name, email: email || undefined, password, roleId },
        }),
      ),
    onSuccess: async (user, { loginId }) => {
      await afterUserCreate(queryClient);
      notify({ message: `${loginId} 계정을 등록했습니다` });
      close();
      if (user?.id) onCreated(user.id);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;

  function close() {
    // 오류로 끝났어도 만들어졌을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (create.isError) void afterUserCreate(queryClient);
    form.reset(EMPTY);
    create.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: create.isPending })}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>계정 등록</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="user-create"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label="계정 등록"
          onKeyDown={preventEnterSubmit}
          onSubmit={form.handleSubmit((values) => create.mutate(values), onInvalid)}
        >
          {create.isError && <WorkError error={create.error} />}
          <TextField
            label="로그인 ID"
            required
            autoComplete="off"
            {...form.register("loginId")}
            error={!!errors.loginId}
            helperText={errors.loginId?.message ?? "등록한 뒤에는 바꿀 수 없습니다"}
          />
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
          <TextField
            label="처음 비밀번호"
            required
            type="password"
            autoComplete="new-password"
            {...form.register("password")}
            error={!!errors.password}
            helperText={errors.password?.message ?? "처음 로그인할 때 본인이 바꿔야 합니다"}
          />
          <TextField
            label="처음 비밀번호 확인"
            required
            type="password"
            autoComplete="new-password"
            {...form.register("confirmPassword")}
            error={!!errors.confirmPassword}
            helperText={errors.confirmPassword?.message}
          />
          <Controller
            control={form.control}
            name="roleId"
            render={({ field }) => (
              <SearchSelect
                label="역할"
                required
                options={(roles.data ?? []).map((role) => ({
                  value: role.id!,
                  label: role.name ?? "",
                }))}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                inputRef={field.ref}
                error={!!errors.roleId}
                helperText={errors.roleId?.message}
              />
            )}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={create.isPending}>
          취소
        </Button>
        <SubmitButton form="user-create" busy={create.isPending}>
          등록
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}
