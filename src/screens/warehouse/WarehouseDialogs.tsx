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
import { ApiError, unwrap } from "../../api/errors";
import { afterWarehouseChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, WorkError } from "../common/work";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { Warehouse } from "./warehouses";
import { dialogClose } from "../common/dialog";

const schema = z.object({
  warehouseCode: z
    .string()
    .trim()
    .min(1, "코드를 넣어 주세요")
    .max(30, "30자까지 넣을 수 있습니다"),
  warehouseName: z
    .string()
    .trim()
    .min(1, "이름을 넣어 주세요")
    .max(100, "100자까지 넣을 수 있습니다"),
  address: z.string().trim().max(300, "300자까지 넣을 수 있습니다"),
  note: z.string().trim(),
});
type WarehouseForm = z.infer<typeof schema>;
const FIELDS = ["warehouseCode", "warehouseName", "address", "note"] as const;

function toForm(warehouse: Warehouse | undefined): WarehouseForm {
  return {
    warehouseCode: warehouse?.warehouseCode ?? "",
    warehouseName: warehouse?.warehouseName ?? "",
    address: warehouse?.address ?? "",
    note: warehouse?.note ?? "",
  };
}

/**
 * S-25 창고 등록·고치기. warehouse가 있으면 고치기이고, 바꾼 칸만 보낸다. 비운 선택 칸은 빈
 * 문자열로 보내 서버가 비운다(API 명세서 1.9).
 */
export function WarehouseFormDialog({
  open,
  warehouse,
  onClose,
}: {
  open: boolean;
  warehouse: Warehouse | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const original = toForm(warehouse);
  const form = useForm<WarehouseForm>({ resolver: zodResolver(schema), values: original });
  const save = useMutation({
    mutationFn: async (values: WarehouseForm) => {
      if (!warehouse?.id) {
        return unwrap(await api.POST("/api/v1/warehouse", { body: values }));
      }
      const body: Record<string, string | number> = { version: warehouse.version! };
      for (const key of FIELDS) {
        if (values[key] !== original[key]) body[key] = values[key];
      }
      return unwrap(
        await api.PATCH("/api/v1/warehouse/{id}", {
          params: { path: { id: warehouse.id } },
          body: body as { version: number },
        }),
      );
    },
    onSuccess: async (_, values) => {
      await afterWarehouseChange(queryClient);
      close();
      notify({
        message: `${values.warehouseCode} 창고를 ${warehouse ? "저장" : "등록"}했습니다`,
      });
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = save.error instanceof ApiError && save.error.code === "VERSION_CONFLICT";
  const { errors } = form.formState;
  const title = warehouse ? `${warehouse.warehouseCode} 고치기` : "창고 등록";

  function close() {
    // 오류로 끝났어도 반영됐을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (save.isError) void afterWarehouseChange(queryClient);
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
          id="warehouse-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
          onKeyDown={preventEnterSubmit}
        >
          {save.isError && <WorkError error={save.error} />}
          <TextField
            label="창고 코드"
            required
            autoComplete="off"
            {...form.register("warehouseCode")}
            error={!!errors.warehouseCode}
            helperText={errors.warehouseCode?.message ?? "지운 창고의 코드도 다시 쓸 수 없습니다"}
          />
          <TextField
            label="창고 이름"
            required
            {...form.register("warehouseName")}
            error={!!errors.warehouseName}
            helperText={errors.warehouseName?.message}
          />
          <TextField
            label="주소"
            {...form.register("address")}
            error={!!errors.address}
            helperText={errors.address?.message}
          />
          <TextField
            label="메모"
            multiline
            minRows={2}
            {...form.register("note")}
            error={!!errors.note}
            helperText={errors.note?.message}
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
          <Button type="submit" form="warehouse-form" variant="contained" disabled={save.isPending}>
            {warehouse ? "저장" : "등록"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export type ConfirmAction = "toggle" | "delete";

/** S-25 창고 사용 중지·다시 사용·삭제 확인. 위치가 있는 창고는 지울 수 없다 (API "창고 삭제"). */
export function WarehouseConfirmDialog({
  open,
  action,
  warehouse,
  onClose,
}: {
  open: boolean;
  action: ConfirmAction | undefined;
  warehouse: Warehouse | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const id = warehouse?.id ?? "";
  const version = warehouse?.version ?? 0;
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        action === "delete"
          ? await api.DELETE("/api/v1/warehouse/{id}", {
              params: { path: { id } },
              body: { version },
            })
          : await api.PATCH("/api/v1/warehouse/{id}", {
              params: { path: { id } },
              body: { version, isActive: !warehouse?.isActive },
            }),
      ),
    onSuccess: async () => {
      await afterWarehouseChange(queryClient);
      close();
      notify({ message: `${warehouse?.warehouseCode} 창고를 ${done}했습니다` });
    },
  });

  function close() {
    if (run.isError) void afterWarehouseChange(queryClient);
    run.reset();
    onClose();
  }

  const label = `${warehouse?.warehouseCode}(${warehouse?.warehouseName})`;
  const verb = action === "delete" ? "삭제" : warehouse?.isActive ? "사용 중지" : "다시 사용";
  const done = action === "delete" || warehouse?.isActive ? verb : "다시 사용하게 ";
  const text =
    action === "delete"
      ? "삭제하면 되돌릴 수 없고 코드도 다시 쓸 수 없습니다. 위치가 있는 창고는 지울 수 없으니 사용 중지해 주세요."
      : warehouse?.isActive
        ? "새 위치에 이 창고를 고를 수 없습니다. 이미 이 창고에 있는 위치는 그대로입니다."
        : "새 위치에 이 창고를 다시 고를 수 있습니다.";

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
