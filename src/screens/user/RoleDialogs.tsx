import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  Typography,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  FormLabel,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterRoleChange } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useMe } from "../../auth/me";
import { setFieldErrors } from "../common/forms";
import { WorkError } from "../common/work";
import { usePermissions } from "./roles";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { Role } from "./users";
import { dialogClose } from "../common/dialog";

type PermissionCode = NonNullable<
  NonNullable<components["schemas"]["RoleCreateRequest"]["permissions"]>
>[number];

const schema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "코드를 넣어 주세요")
      .max(30, "30자까지 넣을 수 있습니다")
      .regex(/^[A-Z][A-Z0-9_]*$/, "대문자로 시작하고 대문자·숫자·밑줄만 넣어 주세요"),
    name: z.string().trim().min(1, "이름을 넣어 주세요").max(50, "50자까지 넣을 수 있습니다"),
    description: z.string().trim().max(200, "200자까지 넣을 수 있습니다"),
    permissions: z.array(z.string()),
  })
  .refine((v) => !v.permissions.includes("COST_EDIT") || v.permissions.includes("COST_VIEW"), {
    path: ["permissions"],
    message: "금액 수정에는 금액 보기가 함께 있어야 합니다",
  });
type RoleForm = z.infer<typeof schema>;

function toForm(role: Role | undefined): RoleForm {
  return {
    code: role?.code ?? "",
    name: role?.name ?? "",
    description: role?.description ?? "",
    permissions: role?.permissions ?? [],
  };
}

const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/**
 * S-97 역할 만들기·고치기. role이 있으면 고치기이고, 코드는 바꿀 수 없으며 바꾼 칸만 보낸다.
 * 권한을 바꾸면 그 역할인 계정의 다음 요청부터 적용된다 (R5).
 */
export function RoleFormDialog({
  open,
  role,
  onClose,
}: {
  open: boolean;
  role: Role | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useMe();
  const permissions = usePermissions();
  const original = toForm(role);
  const form = useForm<RoleForm>({ resolver: zodResolver(schema), values: original });
  const refresh = () => afterRoleChange(queryClient, !!role && me.data?.role?.id === role.id);
  const save = useMutation({
    mutationFn: async (values: RoleForm) => {
      const chosen = values.permissions as PermissionCode[];
      if (!role?.id) {
        return unwrap(
          await api.POST("/api/v1/user/role", { body: { ...values, permissions: chosen } }),
        );
      }
      const body: components["schemas"]["RoleUpdateRequest"] = { version: role.version! };
      if (values.name !== original.name) body.name = values.name;
      if (values.description !== original.description) body.description = values.description;
      if (!sameSet(values.permissions, original.permissions)) body.permissions = chosen;
      return unwrap(
        await api.PATCH("/api/v1/user/role/{id}", { params: { path: { id: role.id } }, body }),
      );
    },
    onSuccess: async () => {
      await refresh();
      close();
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = save.error instanceof ApiError && save.error.code === "VERSION_CONFLICT";
  const { errors } = form.formState;
  const title = role ? `${role.name} 고치기` : "역할 만들기";

  function close() {
    // 오류로 끝났어도 반영됐을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (save.isError) void refresh();
    form.reset(original);
    save.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: save.isPending })}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="role-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={form.handleSubmit((values) => save.mutate(values))}
        >
          {save.isError && <WorkError error={save.error} listFields={false} />}
          <TextField
            label="역할 코드"
            autoComplete="off"
            disabled={!!role}
            {...form.register("code")}
            error={!!errors.code}
            helperText={errors.code?.message ?? "예: OPERATOR_BASIC. 만든 뒤 바꿀 수 없습니다"}
          />
          <TextField
            label="역할 이름"
            {...form.register("name")}
            error={!!errors.name}
            helperText={errors.name?.message}
          />
          <TextField
            label="설명"
            {...form.register("description")}
            error={!!errors.description}
            helperText={errors.description?.message}
          />
          <Controller
            control={form.control}
            name="permissions"
            render={({ field }) => (
              <FormControl component="fieldset" error={!!errors.permissions}>
                <FormLabel component="legend">권한</FormLabel>
                <FormGroup>
                  {permissions.data?.map((p) => (
                    <FormControlLabel
                      key={p.code}
                      label={`${p.name} — ${p.description ?? ""}`}
                      control={
                        <Checkbox
                          size="small"
                          checked={field.value.includes(p.code!)}
                          onChange={(e) =>
                            field.onChange(
                              e.target.checked
                                ? [...field.value, p.code!]
                                : field.value.filter((c) => c !== p.code),
                            )
                          }
                        />
                      }
                    />
                  ))}
                </FormGroup>
                <FormHelperText>
                  {errors.permissions?.message ?? "아무것도 고르지 않으면 보기만 하는 역할입니다"}
                </FormHelperText>
              </FormControl>
            )}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        {conflict ? (
          <Button variant="contained" onClick={close}>
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button type="submit" form="role-form" variant="contained" disabled={save.isPending}>
            {role ? "저장" : "만들기"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** S-97 역할 삭제 확인. 그 역할인 계정이 있으면 지울 수 없다 (R4, ROLE_IN_USE). */
export function RoleDeleteDialog({
  open,
  role,
  onClose,
}: {
  open: boolean;
  role: Role | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/user/role/{id}", {
          params: { path: { id: role?.id ?? "" } },
          body: { version: role?.version ?? 0 },
        }),
      ),
    onSuccess: async () => {
      await afterRoleChange(queryClient, false);
      close();
    },
  });

  function close() {
    if (run.isError) void afterRoleChange(queryClient, false);
    run.reset();
    onClose();
  }

  return (
    <ConfirmDialog
      open={open}
      title={`${role?.name} 삭제`}
      confirmLabel={"삭제"}
      destructive
      pending={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
      onClose={close}
    >
      <Typography>
        삭제하면 되돌릴 수 없고 코드·이름도 다시 쓸 수 없습니다. 이 역할인 계정이 있으면 먼저 다른
        역할로 바꿔 주세요.
      </Typography>
    </ConfirmDialog>
  );
}
