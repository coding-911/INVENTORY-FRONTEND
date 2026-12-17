import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  Typography,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterLocationChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, WorkError } from "../common/work";
import { PartnerPicker } from "../partner/PartnerPicker";
import type { ConfirmAction } from "./WarehouseDialogs";
import { WarehousePicker } from "./WarehousePicker";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { LOCATION_TYPES, type Location, type LocationType } from "./warehouses";
import { dialogClose } from "../common/dialog";

const slot = z.string().trim().max(30, "30자까지 넣을 수 있습니다");
const schema = z
  .object({
    locationCode: z
      .string()
      .trim()
      .min(1, "코드를 넣어 주세요")
      .max(30, "30자까지 넣을 수 있습니다"),
    locationName: z
      .string()
      .trim()
      .min(1, "이름을 넣어 주세요")
      .max(100, "100자까지 넣을 수 있습니다"),
    locationType: z.enum(["INTERNAL", "REPAIR", "LOAN_OUT", "CUSTOMER_SITE"]),
    warehouseId: z.string(),
    partner: z.object({ id: z.string().optional(), partnerName: z.string().optional() }).nullable(),
    zone: slot,
    rack: slot,
    shelf: slot,
    note: z.string().trim(),
  })
  .superRefine((values, ctx) => {
    if (values.locationType === "INTERNAL" && !values.warehouseId) {
      ctx.addIssue({ code: "custom", path: ["warehouseId"], message: "창고를 골라 주세요" });
    }
    if (values.locationType !== "INTERNAL" && !values.partner?.id) {
      ctx.addIssue({ code: "custom", path: ["partner"], message: "상대 업체를 골라 주세요" });
    }
  });
type LocationForm = z.infer<typeof schema>;
const TEXT_FIELDS = ["locationCode", "locationName", "zone", "rack", "shelf", "note"] as const;

function toForm(location: Location | undefined): LocationForm {
  return {
    locationCode: location?.locationCode ?? "",
    locationName: location?.locationName ?? "",
    locationType: location?.locationType ?? "INTERNAL",
    warehouseId: location?.warehouse?.id ?? "",
    partner: location?.partner ?? null,
    zone: location?.zone ?? "",
    rack: location?.rack ?? "",
    shelf: location?.shelf ?? "",
    note: location?.note ?? "",
  };
}

type Body = Record<string, string | number | undefined>;

/** 등록 본문: 유형에 맞는 쪽(창고 또는 상대 업체)만 보낸다. */
function createBody(values: LocationForm): Body {
  const internal = values.locationType === "INTERNAL";
  const body: Body = { locationType: values.locationType };
  for (const key of TEXT_FIELDS) body[key] = values[key];
  body.warehouseId = internal ? values.warehouseId : undefined;
  body.partnerId = internal ? undefined : values.partner?.id;
  return body;
}

/** 수정 본문: 바꾼 칸만. 유형을 바꾸면 서버가 맞지 않는 쪽을 비운다 (API "위치 수정"). */
function updateBody(original: LocationForm, values: LocationForm, version: number): Body {
  const body: Body = { version };
  for (const key of TEXT_FIELDS) {
    if (values[key] !== original[key]) body[key] = values[key];
  }
  const internal = values.locationType === "INTERNAL";
  if (values.locationType !== original.locationType) body.locationType = values.locationType;
  if (internal && values.warehouseId !== original.warehouseId)
    body.warehouseId = values.warehouseId;
  if (!internal && values.partner?.id !== original.partner?.id) body.partnerId = values.partner?.id;
  return body;
}

/**
 * S-25 위치 등록·고치기. 자사 창고 위치는 창고를, 외부 위치(수리처·대여처·고객사 현장)는 상대
 * 업체를 고른다. 이력이 있는 위치는 유형·창고·상대 업체를 바꿀 수 없다.
 */
export function LocationFormDialog({
  open,
  location,
  onClose,
}: {
  open: boolean;
  location: Location | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const original = toForm(location);
  const form = useForm<LocationForm>({ resolver: zodResolver(schema), values: original });
  const save = useMutation({
    mutationFn: async (values: LocationForm) =>
      unwrap(
        location?.id
          ? await api.PATCH("/api/v1/warehouse/location/{id}", {
              params: { path: { id: location.id } },
              body: updateBody(original, values, location.version!) as { version: number },
            })
          : await api.POST("/api/v1/warehouse/location", {
              body: createBody(values) as { locationCode: string; locationName: string },
            }),
      ),
    onSuccess: async (_, values) => {
      await afterLocationChange(queryClient);
      close();
      notify({ message: `${values.locationCode} 위치를 ${location ? "저장" : "등록"}했습니다` });
    },
    // 서버는 상대 업체 칸을 partnerId로 부른다.
    onError: (error) => setFieldErrors(form, error, { partnerId: "partner" }),
  });
  const conflict = save.error instanceof ApiError && save.error.code === "VERSION_CONFLICT";
  const { errors } = form.formState;
  const type = useWatch({ control: form.control, name: "locationType" });
  const locked = !!location?.hasHistory;
  const title = location ? `${location.locationCode} 고치기` : "위치 등록";

  function close() {
    // 오류로 끝났어도 반영됐을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (save.isError) void afterLocationChange(queryClient);
    form.reset(original);
    save.reset();
    onClose();
  }

  function changeType(next: LocationType) {
    // 유형만 바꿔도 넣은 것으로 본다(Esc로 닫지 않는다).
    form.setValue("locationType", next, { shouldDirty: true });
    if (next === "INTERNAL") form.setValue("partner", null, { shouldDirty: true });
    else form.setValue("warehouseId", "", { shouldDirty: true });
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
          id="location-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
          onKeyDown={preventEnterSubmit}
        >
          {save.isError && <WorkError error={save.error} />}
          <TextField
            label="위치 코드"
            required
            autoComplete="off"
            {...form.register("locationCode")}
            error={!!errors.locationCode}
            helperText={errors.locationCode?.message ?? "지운 위치의 코드도 다시 쓸 수 없습니다"}
          />
          <TextField
            label="위치 이름"
            required
            {...form.register("locationName")}
            error={!!errors.locationName}
            helperText={errors.locationName?.message}
          />
          <TextField
            select
            label="유형"
            value={type}
            onChange={(e) => changeType(e.target.value as LocationType)}
            disabled={locked}
            helperText={
              locked ? "이력이 있는 위치는 유형·창고·상대 업체를 바꿀 수 없습니다" : undefined
            }
          >
            {LOCATION_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                {t.label}
              </MenuItem>
            ))}
          </TextField>
          {type === "INTERNAL" ? (
            <Controller
              control={form.control}
              name="warehouseId"
              render={({ field }) => (
                <WarehousePicker
                  value={field.value || undefined}
                  onChange={(id) => field.onChange(id ?? "")}
                  activeOnly
                  required
                  disabled={locked}
                  error={!!errors.warehouseId}
                  helperText={errors.warehouseId?.message ?? "사용 중인 창고만 고를 수 있습니다"}
                />
              )}
            />
          ) : (
            <Controller
              control={form.control}
              name="partner"
              render={({ field }) => (
                <PartnerPicker
                  label="상대 업체"
                  required
                  value={field.value}
                  onChange={field.onChange}
                  disabled={locked}
                  error={!!errors.partner}
                  helperText={errors.partner?.message ?? "사용 중인 거래처만 고를 수 있습니다"}
                />
              )}
            />
          )}
          <Stack direction="row" spacing={2}>
            {(["zone", "rack", "shelf"] as const).map((key) => (
              <TextField
                key={key}
                label={{ zone: "구역", rack: "랙", shelf: "선반" }[key]}
                {...form.register(key)}
                error={!!errors[key]}
                helperText={errors[key]?.message}
              />
            ))}
          </Stack>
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
          <Button type="submit" form="location-form" variant="contained" disabled={save.isPending}>
            {location ? "저장" : "등록"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** S-25 위치 사용 중지·다시 사용·삭제 확인. 이력이 있는 위치는 지울 수 없다 (API "위치 삭제"). */
export function LocationConfirmDialog({
  open,
  action,
  location,
  onClose,
}: {
  open: boolean;
  action: ConfirmAction | undefined;
  location: Location | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const id = location?.id ?? "";
  const version = location?.version ?? 0;
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        action === "delete"
          ? await api.DELETE("/api/v1/warehouse/location/{id}", {
              params: { path: { id } },
              body: { version },
            })
          : await api.PATCH("/api/v1/warehouse/location/{id}", {
              params: { path: { id } },
              body: { version, isActive: !location?.isActive },
            }),
      ),
    onSuccess: async () => {
      await afterLocationChange(queryClient);
      close();
      notify({ message: `${location?.locationCode} 위치를 ${done}했습니다` });
    },
  });

  function close() {
    if (run.isError) void afterLocationChange(queryClient);
    run.reset();
    onClose();
  }

  const label = `${location?.locationCode}(${location?.locationName})`;
  const verb = action === "delete" ? "삭제" : location?.isActive ? "사용 중지" : "다시 사용";
  const done = action === "delete" || location?.isActive ? verb : "다시 사용하게 ";
  const text =
    action === "delete"
      ? "삭제하면 되돌릴 수 없고 코드도 다시 쓸 수 없습니다. 재고·장비 이력이 있는 위치는 지울 수 없으니 사용 중지해 주세요."
      : location?.isActive
        ? "입고·이동할 때 이 위치를 고를 수 없습니다. 이미 있는 재고는 그대로입니다."
        : "입고·이동할 때 이 위치를 다시 고를 수 있습니다.";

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
