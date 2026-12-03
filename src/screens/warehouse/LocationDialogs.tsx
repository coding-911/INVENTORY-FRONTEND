import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterLocationChange } from "../../api/invalidation";
import { setFieldErrors } from "../common/forms";
import { PartnerPicker } from "../partner/PartnerPicker";
import type { ConfirmAction } from "./WarehouseDialogs";
import {
  LOCATION_TYPES,
  useWarehouseOptions,
  type Location,
  type LocationType,
} from "./warehouses";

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
 * S-25 위치 추가·고치기. 자사 창고 위치는 창고를, 외부 위치(수리처·대여처·고객사 현장)는 상대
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
  const original = toForm(location);
  const form = useForm<LocationForm>({ resolver: zodResolver(schema), values: original });
  const warehouses = useWarehouseOptions(true);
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
    onSuccess: async () => {
      await afterLocationChange(queryClient);
      close();
    },
    onError: (error) => {
      setFieldErrors(form, error);
      // 서버는 상대 업체 칸을 partnerId로 부른다.
      if (error instanceof ApiError) {
        const partnerError = error.fieldErrors.find((e) => e.field === "partnerId");
        if (partnerError) form.setError("partner", { message: partnerError.message });
      }
    },
  });
  const { errors } = form.formState;
  const type = useWatch({ control: form.control, name: "locationType" });
  const locked = !!location?.hasHistory;
  const title = location ? `${location.locationCode} 고치기` : "위치 추가";

  // 사용 중지된 창고는 고를 수 없지만, 지금 가리키는 창고는 보여 준다.
  const warehouseOptions = [...(warehouses.data ?? [])];
  const current = location?.warehouse;
  if (current?.id && !warehouseOptions.some((w) => w.id === current.id)) {
    warehouseOptions.unshift(current);
  }

  function close() {
    form.reset(original);
    save.reset();
    onClose();
  }

  function changeType(next: LocationType) {
    form.setValue("locationType", next);
    if (next === "INTERNAL") form.setValue("partner", null);
    else form.setValue("warehouseId", "");
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="location-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label={title}
          onSubmit={form.handleSubmit((values) => save.mutate(values))}
        >
          {save.isError && <Alert severity="error">{errorMessage(save.error)}</Alert>}
          <TextField
            label="위치 코드"
            autoComplete="off"
            {...form.register("locationCode")}
            error={!!errors.locationCode}
            helperText={errors.locationCode?.message ?? "지운 위치의 코드도 다시 쓸 수 없습니다"}
          />
          <TextField
            label="위치 이름"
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
                <TextField
                  select
                  label="창고"
                  {...field}
                  disabled={locked}
                  error={!!errors.warehouseId}
                  helperText={errors.warehouseId?.message ?? "사용 중인 창고만 고를 수 있습니다"}
                >
                  {warehouseOptions.map((w) => (
                    <MenuItem key={w.id} value={w.id}>
                      {`${w.warehouseCode} ${w.warehouseName}`}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          ) : (
            <Controller
              control={form.control}
              name="partner"
              render={({ field }) => (
                <PartnerPicker
                  label="상대 업체"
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
        <Button onClick={close}>취소</Button>
        <Button type="submit" form="location-form" variant="contained" disabled={save.isPending}>
          {location ? "저장" : "추가"}
        </Button>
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
    },
  });

  function close() {
    run.reset();
    onClose();
  }

  const label = `${location?.locationCode}(${location?.locationName})`;
  const verb = action === "delete" ? "삭제" : location?.isActive ? "사용 중지" : "다시 사용";
  const text =
    action === "delete"
      ? "삭제하면 되돌릴 수 없고 코드도 다시 쓸 수 없습니다. 재고·장비 이력이 있는 위치는 지울 수 없으니 사용 중지해 주세요."
      : location?.isActive
        ? "입고·이동할 때 이 위치를 고를 수 없습니다. 이미 있는 재고는 그대로입니다."
        : "입고·이동할 때 이 위치를 다시 고를 수 있습니다.";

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
