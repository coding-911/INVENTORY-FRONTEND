import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormHelperText,
  IconButton,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFieldArray, useForm, type Path, type UseFormReturn } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterPreCutoverDelivery } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useKeepFocus } from "../common/useEditForm";
import {
  MIN_DATE,
  preventEnterSubmit,
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { OPENING_PATH, useCutover } from "../inventory/inventory";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { useTradeDocumentList } from "../project/projects";
import { EQUIPMENT_PATH, serialLabel, type Equipment } from "./equipment";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import { START_TABS } from "../common/menu";
import { RULED, RULED_ITEM } from "../common/SubjectBar";

function itemSchema(cutover: string) {
  return z
    .object({
      product: z.custom<ProductChoice | null>(),
      serialNo: z.string().max(100, "100자까지 넣을 수 있습니다"),
      partner: z.custom<PartnerChoice | null>(),
      project: z.custom<ProjectChoice | null>(),
      deliveredDate: z.string(),
      salesDocumentId: z.string(),
      note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    })
    .superRefine((item, ctx) => {
      if (!item.product) {
        ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
      } else if (!item.product.serialManaged) {
        ctx.addIssue({
          code: "custom",
          path: ["product"],
          message: "시리얼 관리 제품만 장비로 넣습니다",
        });
      }
      if (!item.partner)
        ctx.addIssue({ code: "custom", path: ["partner"], message: "납품처를 골라 주세요" });
      if (!item.project)
        ctx.addIssue({ code: "custom", path: ["project"], message: "프로젝트를 골라 주세요" });
      if (!item.deliveredDate) {
        ctx.addIssue({ code: "custom", path: ["deliveredDate"], message: "납품일을 넣어 주세요" });
      } else if (item.deliveredDate >= cutover) {
        ctx.addIssue({
          code: "custom",
          path: ["deliveredDate"],
          message: `기준일(${cutover})보다 앞선 날이어야 합니다`,
        });
      }
    });
}

function formSchema(cutover: string) {
  return z.object({ items: z.array(itemSchema(cutover)).min(1) }).superRefine((form, ctx) => {
    const seen = new Map<string, number>();
    form.items.forEach((item, i) => {
      const serial = item.serialNo.trim();
      if (!serial || !item.product) return;
      const key = `${item.product.id}|${serial}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "serialNo"],
          message: `${(seen.get(key) ?? 0) + 1}번 줄과 같은 시리얼입니다`,
        });
      } else seen.set(key, i);
    });
  });
}
type PreCutoverForm = z.infer<ReturnType<typeof formSchema>>;
type ItemForm = PreCutoverForm["items"][number];

const EMPTY_ITEM: ItemForm = {
  product: null,
  serialNo: "",
  partner: null,
  project: null,
  deliveredDate: "",
  salesDocumentId: "",
  note: "",
};

/** 요청과 화면의 이름이 다른 칸. */
const ITEM_FIELDS: Record<string, keyof ItemForm> = {
  productId: "product",
  deliveredPartnerId: "partner",
  projectId: "project",
};

/** 서버가 짚은 `items[0].productId` → 그 줄의 칸. */
function fieldOf(field: string): Path<PreCutoverForm> | undefined {
  const [, index, sent] = /^items\[(\d+)]\.(\w+)$/.exec(field) ?? [];
  if (!index || !sent) return undefined;
  const name = ITEM_FIELDS[sent] ?? sent;
  return name in EMPTY_ITEM ? (`items.${index}.${name}` as Path<PreCutoverForm>) : undefined;
}

/**
 * S-85 기준일 전 납품 장비 등록 (STOCK_ADJUST). 기준일 전에 고객에게 납품해 보증이 남은 장비를 재고 없이
 * 납품 완료로 넣는다(확정 사항 #50). 납품일은 기준일보다 앞서야 하고, 매출서를 고르면 장비 이력의
 * 출처로 남는다. 지난 납품이라 사용 중지된 제품·끝난 프로젝트도 고를 수 있다. 보증은 뒤 묶음에서 넣는다.
 */
export function PreCutoverScreen() {
  const cutover = useCutover();
  const date = cutover.data?.cutoverDate;

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="기준일 전 납품 장비"
        views={<PageTabs label="처음 시작" tabs={START_TABS} />}
      />
      <QueryNotice query={cutover} />
      {cutover.isPending && <LinearProgress aria-label="기준일 불러오는 중" />}
      {cutover.data && !date && (
        <Alert severity="info">
          기준일을 먼저 정해 주세요. <Link to={OPENING_PATH}>초기 재고 넣기</Link>에서 정합니다.
        </Alert>
      )}
      {/* 입력하는 사이 기준일이 바뀌어도 넣던 줄은 남기고, 보낼 때 새 기준일로 검사한다. */}
      {date && <PreCutoverEntry cutover={date} />}
    </Box>
  );
}

function PreCutoverEntry({ cutover }: { cutover: string }) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [created, setCreated] = useState<Equipment[] | null>(null);
  const form = useForm<PreCutoverForm>({
    resolver: zodResolver(formSchema(cutover)),
    defaultValues: { items: [EMPTY_ITEM] },
  });
  const items = useFieldArray({ control: form.control, name: "items" });
  // 등록하고도 이 화면에 남는다. 그때 폼을 비워(reset) 묻지 않게 된다.
  useLeaveGuard(form.formState.isDirty);

  const register = useMutation({
    mutationFn: async (values: PreCutoverForm) =>
      unwrap(
        await api.POST("/api/v1/equipment/pre-cutover-delivery", {
          params: { header: { "Idempotency-Key": idempotency.key } },
          body: {
            items: values.items.map((item) => ({
              productId: item.product!.id!,
              // 모르면 비워 미확인 장비로 넣는다.
              serialNo: item.serialNo.trim() || undefined,
              deliveredPartnerId: item.partner!.id!,
              projectId: item.project!.id!,
              deliveredDate: item.deliveredDate,
              salesDocumentId: item.salesDocumentId || undefined,
              note: item.note.trim() || undefined,
            })),
          },
        }),
      ),
    onSuccess: async (equipment) => {
      idempotency.renew();
      await afterPreCutoverDelivery(queryClient);
      setCreated(equipment ?? []);
      form.reset({ items: [EMPTY_ITEM] });
    },
    onError: (error) => {
      idempotency.afterError(error);
      setFieldErrors(form, error, fieldOf);
    },
  });
  useKeepFocus(register.isPending);

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label="기준일 전 납품 장비 등록"
      // 보내는 사이 줄을 빼면 서버가 짚은 줄 번호가 어긋나고, 이어 넣은 값은 등록 뒤 비울 때 사라진다.
      inert={register.isPending}
      onSubmit={form.handleSubmit((values) => register.mutate(values), onInvalid)}
    >
      <Typography>
        기준일: <b>{cutover}</b>. 납품일은 기준일보다 앞서야 합니다. 재고는 바뀌지 않습니다.
      </Typography>
      {created && (
        <Alert severity="success" onClose={() => setCreated(null)}>
          {formatQuantity(created.length)}대를 넣었습니다:{" "}
          {created.map((e, i) => (
            <span key={e.id}>
              {i > 0 && ", "}
              <Link to={`${EQUIPMENT_PATH}/${e.id}`}>{serialLabel(e.serialNo)}</Link>
            </span>
          ))}
        </Alert>
      )}
      {register.isError && (
        // 칸에 붙이지 못한 오류도 몇 번 줄인지는 보인다.
        <WorkError
          error={register.error}
          fieldLabel={(field) => sentLineLabel()(field.replace(/^items/, "lines"))}
        />
      )}
      <Box sx={RULED}>
        {items.fields.map((item, index) => (
          <ItemFields
            key={item.id}
            form={form}
            index={index}
            onRemove={items.fields.length > 1 ? () => items.remove(index) : undefined}
          />
        ))}
      </Box>
      <Box>
        <Button onClick={() => items.append(EMPTY_ITEM)}>줄 추가</Button>
      </Box>
      <Box>
        <SubmitButton page busy={register.isPending}>
          등록
        </SubmitButton>
      </Box>
    </Stack>
  );
}

function ItemFields({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<PreCutoverForm>;
  index: number;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const errors = form.formState.errors.items?.[index];
  const project = form.watch(`items.${index}.project`);

  return (
    <Stack
      direction="row"
      spacing={1}
      role="group"
      aria-label={`${n}번 줄`}
      sx={{ ...RULED_ITEM, alignItems: "flex-start" }}
    >
      <Box
        sx={{
          display: "grid",
          flexGrow: 1,
          minWidth: 0,
          gap: 2,
          // 줄마다 같은 칸이 같은 자리에 온다. PC는 네 칸씩 두 줄, 태블릿은 두 칸씩.
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            sm: "repeat(2, minmax(0, 1fr))",
            lg: "repeat(4, minmax(0, 1fr))",
          },
          "&& > *": { minWidth: 0, width: "100%" },
        }}
      >
        <Controller
          control={form.control}
          name={`items.${index}.product`}
          render={({ field, fieldState }) => (
            <ProductPicker
              required
              includeInactive
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="시리얼"
          {...form.register(`items.${index}.serialNo`)}
          error={!!errors?.serialNo}
          helperText={errors?.serialNo?.message ?? "모르면 비워 두면 미확인으로 넣습니다"}
        />
        <Controller
          control={form.control}
          name={`items.${index}.partner`}
          render={({ field, fieldState }) => (
            <PartnerPicker
              label="납품처"
              required
              preferRole="CUSTOMER"
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <Controller
          control={form.control}
          name={`items.${index}.project`}
          render={({ field, fieldState }) => (
            <ProjectPicker
              required
              anyStatus
              value={field.value}
              onChange={(next) => {
                if (next?.id === field.value?.id) return;
                field.onChange(next);
                form.setValue(`items.${index}.salesDocumentId`, "");
              }}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <TextField
          type="date"
          label="납품일"
          required
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
          {...form.register(`items.${index}.deliveredDate`)}
          error={!!errors?.deliveredDate}
          helperText={errors?.deliveredDate?.message}
        />
        <Controller
          control={form.control}
          name={`items.${index}.salesDocumentId`}
          render={({ field, fieldState }) => (
            <SalesDocumentSelect
              index={index}
              projectId={project?.id}
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="메모"
          sx={{ gridColumn: { sm: "span 2" } }}
          {...form.register(`items.${index}.note`)}
          error={!!errors?.note}
          helperText={errors?.note?.message}
        />
      </Box>
      {onRemove && (
        <IconButton aria-label={`${n}번 줄 빼기`} onClick={onRemove} sx={{ mt: 2.25 }}>
          ✕
        </IconButton>
      )}
    </Stack>
  );
}

/** 그 프로젝트의 매출서 고르기(선택). 프로젝트를 고르기 전에는 비어 있다. */
function SalesDocumentSelect({
  index,
  projectId,
  value,
  onChange,
  error,
}: {
  index: number;
  projectId?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const list = useTradeDocumentList({ projectId, tradeType: ["SALES"], size: 200 }, !!projectId);
  return (
    <FormControl disabled={!projectId} error={!!error}>
      <InputLabel id={`sales-${index}`}>매출서 (선택)</InputLabel>
      <Select
        labelId={`sales-${index}`}
        label="매출서 (선택)"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <MenuItem value="">없음</MenuItem>
        {list.data?.items?.map((d) => (
          <MenuItem key={d.id} value={d.id}>
            {d.documentNo ?? "(번호 없음)"} · {d.documentDate}
          </MenuItem>
        ))}
      </Select>
      {error && <FormHelperText>{error}</FormHelperText>}
    </FormControl>
  );
}
