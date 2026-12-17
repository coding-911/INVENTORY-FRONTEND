import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  Typography,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterCategoryChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { Category } from "./categories";
import { dialogClose } from "../common/dialog";

/** 서버가 받는 가장 큰 순서(32비트 정수). */
const MAX_SORT_ORDER = 2_147_483_647;

const schema = z.object({
  code: z.string().trim().min(1, "코드를 넣어 주세요").max(30, "30자까지 넣을 수 있습니다"),
  name: z.string().trim().min(1, "이름을 넣어 주세요").max(100, "100자까지 넣을 수 있습니다"),
  sortOrder: z
    .string()
    .regex(/^\d*$/, "0 이상의 정수를 넣어 주세요")
    .refine((v) => Number(v) <= MAX_SORT_ORDER, "순서가 너무 큽니다. 다시 확인해 주세요"),
});
type CategoryForm = z.infer<typeof schema>;

function toForm(category: Category | undefined): CategoryForm {
  return {
    code: category?.code ?? "",
    name: category?.name ?? "",
    sortOrder: category?.sortOrder === undefined ? "" : String(category.sortOrder),
  };
}

/**
 * S-92 품목군 등록·고치기. category가 있으면 고치기다. 순서를 비우면 등록할 때 맨 뒤에 넣고,
 * 고칠 때는 순서를 바꾸지 않는다.
 */
export function CategoryFormDialog({
  open,
  category,
  onClose,
}: {
  open: boolean;
  category: Category | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const editing = !!category;
  const form = useForm<CategoryForm>({ resolver: zodResolver(schema), values: toForm(category) });
  const save = useMutation({
    mutationFn: async ({ code, name, sortOrder }: CategoryForm) => {
      const body = { code, name, sortOrder: sortOrder === "" ? undefined : Number(sortOrder) };
      return unwrap(
        category?.id
          ? await api.PATCH("/api/v1/product/category/{id}", {
              params: { path: { id: category.id } },
              body,
            })
          : await api.POST("/api/v1/product/category", { body }),
      );
    },
    onSuccess: async (_, { code }) => {
      await afterCategoryChange(queryClient);
      notify({ message: `${code} 품목군을 ${editing ? "저장" : "등록"}했습니다` });
      close();
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;
  const title = editing ? `${category.code} 고치기` : "품목군 등록";

  function close() {
    // 오류로 끝났어도 반영됐을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (save.isError) void afterCategoryChange(queryClient);
    form.reset(toForm(category));
    save.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: save.isPending })}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="category-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onKeyDown={preventEnterSubmit}
          onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
        >
          {save.isError && <WorkError error={save.error} />}
          <TextField
            label="코드"
            required
            autoComplete="off"
            {...form.register("code")}
            error={!!errors.code}
            helperText={errors.code?.message ?? "지운 품목군의 코드도 다시 쓸 수 없습니다"}
          />
          <TextField
            label="이름"
            required
            {...form.register("name")}
            error={!!errors.name}
            helperText={errors.name?.message}
          />
          <TextField
            label="표시 순서"
            inputMode="numeric"
            {...form.register("sortOrder")}
            error={!!errors.sortOrder}
            helperText={
              errors.sortOrder?.message ?? (editing ? "작은 수가 앞에 옵니다" : "비우면 맨 뒤")
            }
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SubmitButton form="category-form" busy={save.isPending}>
          {editing ? "저장" : "등록"}
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}

export type CategoryAction = "toggle" | "delete";

/**
 * S-92 사용 중지·다시 사용·삭제 확인. 제품이 있는 품목군은 지울 수 없어 사용 중지를 안내한다
 * (API "품목군 삭제", 가이드 O3).
 */
export function CategoryConfirmDialog({
  open,
  action,
  category,
  onClose,
}: {
  open: boolean;
  action: CategoryAction | undefined;
  category: Category | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const id = category?.id ?? "";
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        action === "delete"
          ? await api.DELETE("/api/v1/product/category/{id}", { params: { path: { id } } })
          : await api.PATCH("/api/v1/product/category/{id}", {
              params: { path: { id } },
              body: { isActive: !category?.isActive },
            }),
      ),
    onSuccess: async () => {
      await afterCategoryChange(queryClient);
      const done =
        action === "delete"
          ? "삭제했습니다"
          : category?.isActive
            ? "사용 중지했습니다"
            : "다시 사용합니다";
      notify({ message: `${category?.code} 품목군을 ${done}` });
      close();
    },
  });

  function close() {
    if (run.isError) void afterCategoryChange(queryClient);
    run.reset();
    onClose();
  }

  const label = `${category?.code}(${category?.name})`;
  const verb = action === "delete" ? "삭제" : category?.isActive ? "사용 중지" : "다시 사용";
  const text =
    action === "delete"
      ? "삭제하면 되돌릴 수 없고 코드도 다시 쓸 수 없습니다. 이 품목군의 제품이 있으면 지울 수 없으니 사용 중지해 주세요."
      : category?.isActive
        ? "새 제품에는 이 품목군을 고를 수 없습니다. 이미 이 품목군인 제품은 그대로입니다."
        : "새 제품에 이 품목군을 다시 고를 수 있습니다.";

  return (
    <ConfirmDialog
      open={open}
      title={`${label} ${verb}`}
      confirmLabel={verb}
      destructive={action === "delete"}
      pending={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
      onClose={close}
    >
      <Typography>{text}</Typography>
    </ConfirmDialog>
  );
}
