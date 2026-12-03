import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterWarehouseChange } from "../../api/invalidation";
import { setFieldErrors } from "../common/forms";
import type { Warehouse } from "./warehouses";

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
 * S-25 창고 추가·고치기. warehouse가 있으면 고치기이고, 바꾼 칸만 보낸다. 비운 선택 칸은 빈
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
    onSuccess: async () => {
      await afterWarehouseChange(queryClient);
      close();
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const { errors } = form.formState;
  const title = warehouse ? `${warehouse.warehouseCode} 고치기` : "창고 추가";

  function close() {
    form.reset(original);
    save.reset();
    onClose();
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="warehouse-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={form.handleSubmit((values) => save.mutate(values))}
        >
          {save.isError && <Alert severity="error">{errorMessage(save.error)}</Alert>}
          <TextField
            label="창고 코드"
            autoComplete="off"
            {...form.register("warehouseCode")}
            error={!!errors.warehouseCode}
            helperText={errors.warehouseCode?.message ?? "지운 창고의 코드도 다시 쓸 수 없습니다"}
          />
          <TextField
            label="창고 이름"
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
        <Button onClick={close}>취소</Button>
        <Button type="submit" form="warehouse-form" variant="contained" disabled={save.isPending}>
          {warehouse ? "저장" : "추가"}
        </Button>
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
    },
  });

  function close() {
    run.reset();
    onClose();
  }

  const label = `${warehouse?.warehouseCode}(${warehouse?.warehouseName})`;
  const verb = action === "delete" ? "삭제" : warehouse?.isActive ? "사용 중지" : "다시 사용";
  const text =
    action === "delete"
      ? "삭제하면 되돌릴 수 없고 코드도 다시 쓸 수 없습니다. 위치가 있는 창고는 지울 수 없으니 사용 중지해 주세요."
      : warehouse?.isActive
        ? "새 위치에 이 창고를 고를 수 없습니다. 이미 이 창고에 있는 위치는 그대로입니다."
        : "새 위치에 이 창고를 다시 고를 수 있습니다.";

  return (
    <Dialog open={open} onClose={close}>
      <DialogTitle>{`${label} ${verb}`}</DialogTitle>
      <DialogContent>
        {run.isError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {errorMessage(run.error)}
          </Alert>
        )}
        <DialogContentText>{text}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>취소</Button>
        <Button
          variant="contained"
          color={action === "delete" ? "error" : "primary"}
          onClick={() => run.mutate()}
          disabled={run.isPending}
        >
          {verb}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
