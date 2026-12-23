import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  FormHelperText,
  IconButton,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReturn } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { useConfirm } from "../common/ConfirmDialog";
import { doneState } from "../common/NextSteps";
import { PageHeader, PageTabs } from "../common/PageHeader";
import {
  BusinessDateField,
  MIN_DATE,
  preventEnterSubmit,
  sentLineLabel,
  SubmitButton,
  today,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { targetLabel, useAllocationList } from "../allocation/allocations";
import { serialLabel, type Equipment } from "../equipment/equipment";
import { warrantyState } from "../equipment/warranties";
import { useSerialLookupBusy } from "../equipment/EquipmentPicker";
import { equipmentSummary, EquipmentSearchPicker } from "../equipment/EquipmentSearchPicker";
import { STOCK_PATH, TRANSACTIONS_PATH } from "../inventory/inventory";
import { WithPrefillEquipment } from "../inventory/RepairScreens";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { RETURN_TABS } from "./returns";
import { RULED, RULED_ITEM } from "../common/SubjectBar";

// S-67 교체해 주기 (재고 원장 처리 규칙 5.5, INV-07). 장비 상세(S-46)에서 ?equipment=로 회수 장비를 채워 연다.

const itemSchema = z
  .object({
    returned: z.custom<Equipment | null>(),
    receiveLocation: z.custom<Location | null>(),
    replacement: z.custom<Equipment | null>(),
    warranty: z.enum(["INHERIT", "MANUAL"]),
    warrantyStart: z.string(),
    warrantyEnd: z.string(),
  })
  .superRefine((item, ctx) => {
    if (!item.returned)
      ctx.addIssue({ code: "custom", path: ["returned"], message: "회수할 장비를 골라 주세요" });
    if (!item.receiveLocation)
      ctx.addIssue({
        code: "custom",
        path: ["receiveLocation"],
        message: "받을 위치를 골라 주세요",
      });
    if (!item.replacement)
      ctx.addIssue({ code: "custom", path: ["replacement"], message: "대체 장비를 골라 주세요" });
    if (item.warranty === "MANUAL") {
      if (!item.warrantyStart)
        ctx.addIssue({ code: "custom", path: ["warrantyStart"], message: "시작일을 넣어 주세요" });
      if (!item.warrantyEnd)
        ctx.addIssue({ code: "custom", path: ["warrantyEnd"], message: "종료일을 넣어 주세요" });
      if (item.warrantyStart && item.warrantyEnd && item.warrantyEnd < item.warrantyStart)
        ctx.addIssue({
          code: "custom",
          path: ["warrantyEnd"],
          message: "종료일은 시작일과 같거나 뒤여야 합니다",
        });
    }
  });

const schema = z.object({
  businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
  reason: z
    .string()
    .trim()
    .min(1, "교체 사유를 넣어 주세요")
    .max(500, "500자까지 넣을 수 있습니다"),
  note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
  items: z.array(itemSchema).min(1),
});
type Form = z.infer<typeof schema>;
type Item = Form["items"][number];

const emptyItem = (returned: Equipment | null = null): Item => ({
  returned,
  receiveLocation: null,
  replacement: null,
  warranty: "INHERIT",
  warrantyStart: "",
  warrantyEnd: "",
});

/**
 * S-67 교체해 주기. 납품된 장비를 회수해 받을 위치에 검수 대기로 받고, 같은 제품의 정상 재고 장비를 같은
 * 프로젝트·납품처에 내준다. 한 묶음이라 둘 중 하나만 반영되지 않는다(INV-07). 매출서·납품 회차는 그대로다.
 */
export function ExchangeScreen() {
  return <WithPrefillEquipment>{(e) => <ExchangeForm equipment={e} />}</WithPrefillEquipment>;
}

function ExchangeForm({ equipment }: { equipment: Equipment | undefined }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const cancelTo = useCancelTo(STOCK_PATH);
  const idempotency = useIdempotencyKey();
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      businessDate: today(),
      reason: "",
      note: "",
      items: [emptyItem(equipment?.status === "DELIVERED" ? equipment : null)],
    },
  });
  const items = useFieldArray({ control: form.control, name: "items" });
  const lookingUp = useSerialLookupBusy();
  const release = useLeaveGuard(form.formState.isDirty);

  const exchange = useMutation({
    mutationFn: async (values: Form) =>
      unwrap(
        await api.POST("/api/v1/delivery/exchange", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            reason: values.reason.trim(),
            note: values.note.trim() || undefined,
            items: values.items.map((item) => ({
              returnedEquipmentId: item.returned!.id!,
              receiveLocationId: item.receiveLocation!.id!,
              replacementEquipmentId: item.replacement!.id!,
              warranty:
                item.warranty === "MANUAL"
                  ? { startDate: item.warrantyStart, endDate: item.warrantyEnd }
                  : undefined,
            })),
          },
        }),
      ),
    onSuccess: async (transaction) => {
      idempotency.renew();
      await afterReturn(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState("장비를 교체했습니다"),
      });
    },
    onError: idempotency.afterError,
  });
  const sentName = sentLineLabel(
    exchange.variables?.items.map(
      (item, i) => `${i + 1}번 교체(${serialLabel(item.returned?.serialNo)})`,
    ),
  );

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="반품·교체"
        views={<PageTabs label="반품·교체" tabs={RETURN_TABS} />}
        meta="고객사에 납품한 장비를 회수하고 같은 제품의 다른 장비를 보내 주는 것을 한 번에 기록합니다. 회수한 장비는 검수 대기로 들어오고, 매출 문서와 납품 회차는 바뀌지 않습니다."
      />
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="교체해 주기"
        onSubmit={form.handleSubmit((values) => exchange.mutate(values), onInvalid)}
      >
        {exchange.isError && (
          <WorkError
            error={exchange.error}
            // 이 API의 줄 이름은 lines가 아니라 items다.
            fieldLabel={(field) => sentName(field.replace(/^items/, "lines"))}
          />
        )}
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
          <Controller
            control={form.control}
            name="businessDate"
            render={({ field, fieldState }) => (
              <BusinessDateField
                required
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
          <TextField
            label="교체 사유"
            required
            sx={{ minWidth: 320, flex: 1 }}
            {...form.register("reason")}
            error={!!form.formState.errors.reason}
            helperText={form.formState.errors.reason?.message}
          />
        </Stack>
        <Box sx={RULED}>
          {items.fields.map((item, index) => (
            <ExchangeItemFields
              key={item.id}
              form={form}
              index={index}
              onRemove={items.fields.length > 1 ? () => items.remove(index) : undefined}
            />
          ))}
        </Box>
        <Box>
          <Button onClick={() => items.append(emptyItem())}>교체 추가</Button>
        </Box>
        <Typography variant="body2" color="text.secondary">
          한 번에 한 프로젝트·납품처의 장비만 교체합니다. 매출서와 납품 회차는 바뀌지 않습니다.
        </Typography>
        <TextField
          label="메모"
          multiline
          minRows={2}
          sx={{ maxWidth: 640 }}
          {...form.register("note")}
          error={!!form.formState.errors.note}
          helperText={form.formState.errors.note?.message}
        />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={exchange.isPending || lookingUp}>
            교체하기
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

/** 대체 장비 후보 한 제품의 보유 배정은 이 정도면 모두 읽는다. */
const ALLOCATION_ROWS = 200;

/** "2025-03-04 ~ 2027-03-03, 보증 중". 날짜를 모르면 미확인. */
function warrantyText(e: Equipment): string {
  const w = e.warranty;
  const state = warrantyState({ status: w?.status, endDate: w?.endDate }, today());
  if (state.label === "미확인") return "미확인";
  return `${w?.startDate ?? "?"} ~ ${w?.endDate}, ${state.label}`;
}

function ExchangeItemFields({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<Form>;
  index: number;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const all = useWatch({ control: form.control, name: "items" });
  const item = all[index];
  const returned = item?.returned;
  const others = (pick: (i: Item) => Equipment | null) =>
    all
      .filter((_, i) => i !== index)
      .map((i) => pick(i)?.id)
      .filter((id): id is string => !!id);
  const errors = form.formState.errors.items?.[index];
  /** 한 번에 한 프로젝트라 다른 건에서 먼저 고른 회수 장비의 프로젝트로 좁힌다. */
  const projectId = all.find((it, i) => i !== index && it.returned)?.returned?.project?.id;
  const { confirm, dialog } = useConfirm();
  // 대체 장비 후보의 배정. 회수 장비의 프로젝트에 배정된 것은 내줄 수 있고, 다른 곳에 배정된 것은 고를 수 없다.
  const allocations = useAllocationList(
    {
      productId: returned?.product?.id,
      status: ["ACTIVE"],
      sourceType: "STOCK",
      page: 1,
      size: ALLOCATION_ROWS,
    },
    !!returned?.product?.id,
  );
  const allocationOf = (e: Equipment) =>
    returned?.product?.id
      ? allocations.data?.items?.find((a) => a.equipment?.id === e.id)
      : undefined;
  const here = (e: Equipment) => {
    const a = allocationOf(e);
    return !!a && !!returned?.project?.id && a.target?.project?.id === returned.project.id;
  };

  return (
    <Box sx={RULED_ITEM} role="group" aria-label={`${n}번 교체`}>
      <Stack spacing={2}>
        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
        >
          <Controller
            control={form.control}
            name={`items.${index}.returned`}
            render={({ field, fieldState }) => (
              <Box sx={{ width: 300, maxWidth: "100%" }}>
                <EquipmentSearchPicker
                  label="회수 장비 (시리얼)"
                  required
                  query={{ status: ["DELIVERED"], projectId }}
                  value={field.value}
                  onChange={(next) => {
                    if (next?.id === field.value?.id) return;
                    // 대체 장비는 회수 장비와 같은 제품이어야 하니 비운다. 고른 대체 장비가 있으면 먼저 묻는다.
                    const change = () => {
                      field.onChange(next);
                      form.setValue(`items.${index}.replacement`, null);
                    };
                    const replacement = item?.replacement;
                    if (!replacement) {
                      change();
                      return;
                    }
                    const from = serialLabel(field.value?.serialNo);
                    const to = next ? serialLabel(next.serialNo) : "";
                    confirm({
                      title: "회수 장비 바꾸기",
                      message: `${to ? `${from}에서 ${to}(으)로 바꾸면` : `${from}을(를) 지우면`} 고른 대체 장비 ${serialLabel(replacement.serialNo)}를 비웁니다`,
                      confirmLabel: "회수 장비 바꾸기",
                      onConfirm: change,
                    });
                  }}
                  exclude={others((i) => i.returned)}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                />
                <FormHelperText>{equipmentSummary(field.value)}</FormHelperText>
              </Box>
            )}
          />
          <Controller
            control={form.control}
            name={`items.${index}.receiveLocation`}
            render={({ field, fieldState }) => (
              <LocationPicker
                label="받을 위치"
                required
                types={["INTERNAL"]}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message ?? "회수 장비가 검수 대기로 들어옵니다"}
              />
            )}
          />
          <Controller
            control={form.control}
            name={`items.${index}.replacement`}
            render={({ field, fieldState }) => (
              <Box sx={{ width: 300, maxWidth: "100%" }}>
                <EquipmentSearchPicker
                  label="대체 장비 (시리얼)"
                  required
                  query={{ status: ["IN_STOCK"], productId: returned?.product?.id }}
                  value={field.value}
                  onChange={field.onChange}
                  exclude={others((i) => i.replacement)}
                  note={(e) => (here(e) ? "이 프로젝트 배정" : undefined)}
                  blocked={(e) => {
                    const a = allocationOf(e);
                    return a && !here(e) ? `${targetLabel(a.target)} 배정` : undefined;
                  }}
                  disabled={!returned}
                  error={!!fieldState.error}
                  helperText={
                    fieldState.error?.message ??
                    (returned ? "같은 제품의 정상 재고 장비" : "회수 장비를 먼저 고릅니다")
                  }
                />
                <FormHelperText>{equipmentSummary(field.value)}</FormHelperText>
              </Box>
            )}
          />
          {onRemove && (
            <IconButton sx={{ mt: 2 }} aria-label={`${n}번 교체 빼기`} onClick={onRemove}>
              ✕
            </IconButton>
          )}
        </Stack>
        {returned && (
          <Typography variant="body2">원래 장비 보증: {warrantyText(returned)}</Typography>
        )}
        <Controller
          control={form.control}
          name={`items.${index}.warranty`}
          render={({ field }) => (
            <RadioGroup
              row
              aria-label={`${n}번 교체 보증`}
              value={field.value}
              onChange={(e) => field.onChange(e.target.value)}
            >
              <FormControlLabel
                value="INHERIT"
                control={<Radio />}
                label="원래 장비의 보증 이어받기"
              />
              <FormControlLabel value="MANUAL" control={<Radio />} label="보증 기간 직접 넣기" />
            </RadioGroup>
          )}
        />
        {item?.warranty === "MANUAL" && (
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
            <TextField
              label="보증 시작일"
              required
              type="date"
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
              {...form.register(`items.${index}.warrantyStart`)}
              error={!!errors?.warrantyStart}
              helperText={errors?.warrantyStart?.message}
            />
            <TextField
              label="보증 종료일"
              required
              type="date"
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
              {...form.register(`items.${index}.warrantyEnd`)}
              error={!!errors?.warrantyEnd}
              helperText={errors?.warrantyEnd?.message}
            />
          </Stack>
        )}
        {item?.warranty === "MANUAL" && (
          <Alert severity="info">넣은 기간은 확인됨으로 저장되고 보증 변경 이력에 남습니다.</Alert>
        )}
      </Stack>
      {dialog}
    </Box>
  );
}
