import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  FormHelperText,
  IconButton,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import type { BaseSyntheticEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterReturn } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { GOING_BACK, useCancelTo } from "../common/trail";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { LineEntryTable, type EntryLine } from "../common/LineEntryTable";
import { FillAllButton, fillLineQuantities, overText, QUANTITY_FIELD } from "../common/lineParts";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryState, useOpened } from "../common/QueryState";
import {
  BusinessDateField,
  today,
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { serialLabel, type Equipment } from "../equipment/equipment";
import { useSerialLookupBusy } from "../equipment/EquipmentPicker";
import { equipmentSummary, EquipmentSearchPicker } from "../equipment/EquipmentSearchPicker";
import { STOCK_PATH, TRANSACTIONS_PATH } from "../inventory/inventory";
import { WithPrefillEquipment } from "../inventory/RepairScreens";
import { projectLabel } from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import {
  DELIVERIES_PATH,
  deliveryPath,
  useDelivery,
  type Delivery,
  type DeliveryLine,
} from "./deliveries";
import { DeliveryChooser } from "./DeliveryChooser";
import { returnableOf, RETURN_TABS } from "./returns";
import type { components } from "../../api/schema";
import { RULED, RULED_ITEM } from "../common/SubjectBar";
import { TOUCH_LINKS } from "../../theme";

type ReturnLine = components["schemas"]["CustomerReturnLine"];

// S-64 고객 반품 받기 (재고 원장 처리 규칙 5.1). 납품 회차(S-62)에서 ?delivery=로, 장비 상세(S-46)에서
// ?equipment=로 채워 연다. 시리얼 장비는 장비만 고르고(납품 품목은 서버가 찾는다), 수량 제품은 납품 회차의
// 품목과 수량을 고른다.

const schema = z
  .object({
    businessDate: z.string().min(1, "처리 날짜를 넣어 주세요"),
    location: z.custom<Location | null>(),
    reason: z
      .string()
      .trim()
      .min(1, "반품 사유를 넣어 주세요")
      .max(500, "500자까지 넣을 수 있습니다"),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    /** 납품 회차 없이 열면: 반품할 장비 한 대씩. */
    equipment: z.array(z.object({ value: z.custom<Equipment | null>() })),
    /** 납품 회차에서 열면: 품목 id → 반품 수량(시리얼 품목은 "1"이면 반품). */
    quantities: z.record(z.string(), z.string()),
  })
  .superRefine((form, ctx) => {
    if (!form.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "받을 위치를 골라 주세요" });
    // 장비가 빈 줄을 빼고 보내지 않는다. 고른 줄 알았던 장비가 말없이 빠지지 않게.
    form.equipment.forEach((row, i) => {
      if (row.value) return;
      ctx.addIssue({
        code: "custom",
        path: ["equipment", i, "value"],
        message:
          form.equipment.length > 1
            ? "장비를 고르거나 줄을 빼 주세요"
            : "반품 받을 장비를 골라 주세요",
      });
    });
  });
type Form = z.infer<typeof schema>;

/** S-64 고객 반품 받기. 받을 위치에 검수 대기로 들어온다. 끝나면 만든 처리 묶음(S-49)으로 간다. */
export function CustomerReturnScreen() {
  const [search] = useSearchParams();
  const deliveryId = search.get("delivery") ?? "";
  if (deliveryId) return <FromDelivery key={deliveryId} id={deliveryId} />;
  return (
    <WithPrefillEquipment>
      {(e) => <CustomerReturnForm delivery={undefined} equipment={e} />}
    </WithPrefillEquipment>
  );
}

/** 반품 받을 수 있는 품목. 취소된 납품은 없다. */
const returnableLines = (d: Delivery) =>
  d.status === "POSTED" ? (d.lines ?? []).filter((l) => returnableOf(l) > 0) : [];

function FromDelivery({ id }: { id: string }) {
  const delivery = useDelivery(id);
  const left = delivery.data && returnableLines(delivery.data);
  // 연 때 보인 품목을 붙잡아, 그 사이 다 반품된 품목도 수량을 넣던 줄이 남는다. 받을 수 있는 수량은 새로 읽은 것이다.
  const shown = useOpened(
    id,
    left?.length ? left.map((l) => l.id) : undefined,
    !delivery.isFetching,
  );
  const lines = (delivery.data?.lines ?? []).filter((l) => shown?.includes(l.id));
  return (
    <QueryState
      query={delivery}
      opened={!!shown}
      notFound="없는 납품 회차입니다."
      back={{ to: DELIVERIES_PATH, label: "납품 현황" }}
    >
      {(d) => <CustomerReturnForm delivery={d} lines={lines} equipment={undefined} />}
    </QueryState>
  );
}

/** 넣은 반품 수량을 보낼 수 없는 까닭. 비워 두거나 0이면 반품 받지 않는 품목이다. 넘은 수는 "4 / 받을 수 있음 3". */
function returnProblem(line: DeliveryLine, value: string | undefined): string | undefined {
  if (!value) return undefined;
  const left = returnableOf(line);
  return (
    quantityProblem(value, { zero: true }) ?? overText(Number(value), [["받을 수 있음", left]])
  );
}

/** 보낼 줄과, 서버가 준 줄별 오류(lines[i])를 알릴 화면의 품목 이름. */
interface SentLine {
  name: string;
  body: ReturnLine;
}

function CustomerReturnForm({
  delivery,
  lines = [],
  equipment,
}: {
  delivery: Delivery | undefined;
  /** 납품 회차에서 열었을 때 고를 품목. */
  lines?: DeliveryLine[];
  equipment: Equipment | undefined;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const left = delivery ? returnableLines(delivery).length : 0;
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      businessDate: today(),
      location: null,
      reason: "",
      note: "",
      equipment: delivery ? [] : [{ value: equipment ?? null }],
      quantities: {},
    },
  });
  const lookingUp = useSerialLookupBusy();
  const cancelTo = useCancelTo(delivery ? deliveryPath(delivery.id!) : STOCK_PATH);
  const release = useLeaveGuard(form.formState.isDirty);

  const linesOf = (values: Form): SentLine[] =>
    delivery
      ? lines.flatMap((l): SentLine[] => {
          const n = Number(values.quantities[l.id!] || 0);
          if (n <= 0) return [];
          return [
            {
              name: `${l.lineNo}번 품목`,
              body: l.equipment
                ? { equipmentId: l.equipment.id! }
                : { deliveryLineId: l.id!, quantity: n },
            },
          ];
        })
      : values.equipment.map((row, i) => ({
          name: `${i + 1}번 줄(${serialLabel(row.value!.serialNo)})`,
          body: { equipmentId: row.value!.id! },
        }));

  const receive = useMutation({
    mutationFn: async ({ values, sent }: { values: Form; sent: SentLine[] }) =>
      unwrap(
        await api.POST("/api/v1/delivery/customer-return", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            businessDate: values.businessDate,
            locationId: values.location!.id!,
            reason: values.reason.trim(),
            note: values.note.trim() || undefined,
            lines: sent.map((line) => line.body),
          },
        }),
      ),
    onSuccess: async (transaction) => {
      idempotency.renew();
      await afterReturn(queryClient);
      release();
      void navigate(`${TRANSACTIONS_PATH}/${transaction?.id}`, {
        replace: true,
        state: doneState("고객 반품을 받았습니다"),
      });
    },
    onError: idempotency.afterError,
  });

  // 받을 수 있는 수량은 새로 읽은 납품을 따르므로 폼의 검사(schema)가 아니라 여기서 본다.
  function submit(values: Form, event?: BaseSyntheticEvent) {
    const sent = linesOf(values);
    const wrong = lines.find((l) => returnProblem(l, values.quantities[l.id!]));
    if (!wrong && sent.length) {
      receive.mutate({ values, sent });
      return;
    }
    const problem = wrong && quantityProblem(values.quantities[wrong.id!]!, { zero: true });
    form.setError("root", {
      message: !wrong
        ? "반품 받을 품목을 골라 주세요"
        : problem
          ? `${wrong.lineNo}번 품목: ${problem}`
          : `${wrong.lineNo}번 품목은 ${formatQuantity(returnableOf(wrong))}개까지 반품 받을 수 있습니다`,
    });
    onInvalid(undefined, event);
  }

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="반품·교체"
        views={<PageTabs label="반품·교체" tabs={RETURN_TABS} />}
        meta="고객사에 납품한 물건을 돌려받아 검수 대기로 넣습니다. 납품 회차의 반품 수량이 늘고 매출 처리 수량이 줄어듭니다. 대신할 장비를 바로 보내 줄 때는 교체해 주기에서 합니다."
      />
      {delivery && (
        <Alert severity={left ? "info" : "warning"} sx={{ mb: 2, ...TOUCH_LINKS }}>
          납품 <Link to={deliveryPath(delivery.id!)}>{delivery.deliveryNo}</Link> (
          {projectLabel(delivery.project)} · {delivery.customer?.partnerName})
          {left
            ? "에서 반품 받습니다. 받을 품목과 수량을 고릅니다."
            : delivery.status === "POSTED"
              ? "에서 더 반품 받을 품목이 없습니다."
              : "은 취소된 납품입니다."}
        </Alert>
      )}
      {!delivery && (
        <Box sx={{ mb: 2 }}>
          <DeliveryChooser />
        </Box>
      )}
      <Stack
        component="form"
        onKeyDown={preventEnterSubmit}
        noValidate
        spacing={2}
        aria-label="고객 반품 받기"
        onSubmit={form.handleSubmit(submit, onInvalid)}
      >
        {receive.isError && (
          <WorkError
            error={receive.error}
            fieldLabel={sentLineLabel(
              receive.variables?.sent.map((line) => line.name),
              { locationId: "받을 위치" },
            )}
          />
        )}
        {form.formState.errors.root && (
          <Alert severity="error">{form.formState.errors.root.message}</Alert>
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
          <Controller
            control={form.control}
            name="location"
            render={({ field, fieldState }) => (
              <LocationPicker
                label="받을 위치"
                required
                types={["INTERNAL"]}
                value={field.value}
                onChange={field.onChange}
                error={!!fieldState.error}
                helperText={fieldState.error?.message ?? "검수 대기로 들어옵니다"}
              />
            )}
          />
          <TextField
            label="반품 사유"
            required
            sx={{ minWidth: 320, flex: 1 }}
            {...form.register("reason")}
            error={!!form.formState.errors.reason}
            helperText={form.formState.errors.reason?.message}
          />
        </Stack>
        {delivery ? (
          lines.length > 0 && (
            <DeliveryLines
              form={form}
              lines={lines}
              sending={receive.isPending || receive.isSuccess}
            />
          )
        ) : (
          <EquipmentRows form={form} />
        )}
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
          <SubmitButton
            page
            busy={receive.isPending || lookingUp}
            disabled={!!delivery && lines.length === 0}
          >
            반품 받기
          </SubmitButton>
          <Button component={Link} to={cancelTo} state={GOING_BACK}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

/** 납품 회차의 반품 받을 수 있는 품목. 시리얼 품목은 장비 한 대라 고르기만, 수량 품목은 수량. */
function DeliveryLines({
  form,
  lines,
  sending,
}: {
  form: UseFormReturn<Form>;
  lines: DeliveryLine[];
  /** 보내는 중이거나 보냈다. 보낸 것이 빠진 수량으로 검사한 결과를 보이지 않는다. */
  sending: boolean;
}) {
  const quantities = useWatch({ control: form.control, name: "quantities" });
  function set(id: string, value: string) {
    form.clearErrors("root");
    const next = { ...form.getValues("quantities"), [id]: value };
    // 도로 지운 줄은 넣은 값이 아니다(떠날 때 묻지 않는다).
    if (!value) delete next[id];
    form.setValue("quantities", next, { shouldDirty: true });
  }
  // 시리얼 품목은 장비를 하나씩 확인해 고르게 두고, 수량 품목만 받을 수 있는 수로 채운다.
  const quantityLines = lines.filter((l) => !l.equipment && returnableOf(l) > 0);
  function fillAll() {
    form.clearErrors("root");
    const next = { ...form.getValues("quantities") };
    fillLineQuantities(quantityLines, returnableOf, (l, _, quantity) => {
      next[l.id!] = quantity;
    });
    form.setValue("quantities", next, { shouldDirty: true });
  }
  return (
    <LineEntryTable
      label="반품 받을 품목"
      columns={[
        { key: "line", header: "품목" },
        { key: "itemCode", header: "Item Code" },
        { key: "productName", header: "제품명", minWidth: 160 },
        { key: "returnable", header: "받을 수 있음", align: "right" },
        { key: "quantity", header: "반품 수량", width: { xs: 210, lg: 220 }, main: true },
      ]}
      actions={
        quantityLines.length > 0 && (
          <FillAllButton label="받을 수 있음 모두 채우기" onClick={fillAll} />
        )
      }
      lines={lines.map((l): EntryLine => {
        const value = quantities[l.id!] ?? "";
        const problem = sending ? undefined : returnProblem(l, value);
        return {
          key: l.id!,
          name: `${l.lineNo}번 품목`,
          active: value !== "",
          cells: {
            line: `${l.lineNo}번`,
            itemCode: l.product?.itemCode,
            productName: l.product?.productName,
            returnable: formatQuantityUnit(returnableOf(l), l.product?.unit),
            quantity: l.equipment ? (
              <FormControlLabel
                label={serialLabel(l.equipment.serialNo)}
                control={
                  <Checkbox
                    checked={value === "1"}
                    onChange={(e) => set(l.id!, e.target.checked ? "1" : "")}
                    slotProps={{
                      input: {
                        "aria-label": `${l.lineNo}번 품목 ${serialLabel(l.equipment.serialNo)} 반품`,
                      },
                    }}
                  />
                }
              />
            ) : (
              <NumberField
                size="small"
                unit={l.product?.unit}
                sx={QUANTITY_FIELD}
                value={value}
                onChange={(e) => set(l.id!, e.target.value)}
                error={!!problem}
                helperText={problem}
                slotProps={{ htmlInput: { "aria-label": `${l.lineNo}번 품목 반품 수량` } }}
              />
            ),
          },
        };
      })}
    />
  );
}

/** 납품 회차 없이 열면: 납품 완료 장비를 한 대씩 고른다(기준일 이전 납품 장비 포함). */
function EquipmentRows({ form }: { form: UseFormReturn<Form> }) {
  const rows = useFieldArray({ control: form.control, name: "equipment" });
  const values = useWatch({ control: form.control, name: "equipment" });
  const chosen = values.map((r) => r.value?.id).filter((id): id is string => !!id);
  /** 한 번에 한 프로젝트라 다른 줄에서 먼저 고른 장비의 프로젝트로 좁힌다(프로젝트 없는 기준일 이전 장비면 좁히지 않는다). */
  const projectOf = (index: number) =>
    values.find((r, i) => i !== index && r.value)?.value?.project?.id;
  return (
    <Stack spacing={2}>
      <Box sx={RULED}>
        {rows.fields.map((item, index) => (
          <Box key={item.id} sx={RULED_ITEM} role="group" aria-label={`${index + 1}번 줄`}>
            <Stack
              direction="row"
              spacing={2}
              sx={{ flexWrap: "wrap", alignItems: "flex-start", rowGap: 2 }}
            >
              <Controller
                control={form.control}
                name={`equipment.${index}.value`}
                render={({ field, fieldState }) => (
                  <Box sx={{ width: 480, maxWidth: "100%" }}>
                    <EquipmentSearchPicker
                      label="반품 장비 (시리얼)"
                      required
                      query={{ status: ["DELIVERED"], projectId: projectOf(index) }}
                      value={field.value}
                      onChange={field.onChange}
                      exclude={chosen.filter((id) => id !== field.value?.id)}
                      error={!!fieldState.error}
                      helperText={fieldState.error?.message}
                    />
                    <FormHelperText>{equipmentSummary(field.value)}</FormHelperText>
                  </Box>
                )}
              />
              {rows.fields.length > 1 && (
                <IconButton
                  sx={{ mt: 2 }}
                  aria-label={`${index + 1}번 줄 빼기`}
                  onClick={() => rows.remove(index)}
                >
                  ✕
                </IconButton>
              )}
            </Stack>
          </Box>
        ))}
      </Box>
      <Box>
        <Button onClick={() => rows.append({ value: null })}>장비 추가</Button>
      </Box>
      <FormHelperText>
        한 번에 한 프로젝트·납품처의 장비만 받습니다. 수량 제품은 위에서 납품 회차를 고릅니다.
      </FormHelperText>
    </Stack>
  );
}
