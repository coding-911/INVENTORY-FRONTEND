import { zodResolver } from "@hookform/resolvers/zod";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormHelperText,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useFieldArray, useForm, type Path, type UseFormReturn } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterStockCountPrepare } from "../../api/invalidation";
import { useMe } from "../../auth/me";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, sentLineLabel, today, WorkError } from "../common/work";
import { CategoryPicker } from "../product/CategoryPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { StockOperatorPicker, type StockOperator } from "../user/StockOperatorPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import { WarehousePicker } from "../warehouse/WarehousePicker";
import type { Location } from "../warehouse/warehouses";
import { STOCK_COUNTS_PATH } from "./stockCounts";
import { dialogClose } from "../common/dialog";
import { RULED, RULED_ITEM } from "../common/SubjectBar";

type PlaceKind = "ALL" | "WAREHOUSE" | "LOCATION";
type ItemKind = "ALL" | "CATEGORY" | "PRODUCT";

const scopeSchema = z
  .object({
    place: z.custom<PlaceKind>(),
    warehouseId: z.string(),
    location: z.custom<Location | null>(),
    item: z.custom<ItemKind>(),
    categoryId: z.string(),
    product: z.custom<ProductChoice | null>(),
  })
  .superRefine((s, ctx) => {
    if (s.place === "ALL" && s.item === "ALL")
      ctx.addIssue({
        code: "custom",
        path: ["place"],
        message: "위치 쪽이나 제품 쪽 중 하나는 골라 주세요",
      });
    if (s.place === "WAREHOUSE" && !s.warehouseId)
      ctx.addIssue({ code: "custom", path: ["warehouseId"], message: "창고를 골라 주세요" });
    if (s.place === "LOCATION" && !s.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
    if (s.item === "CATEGORY" && !s.categoryId)
      ctx.addIssue({ code: "custom", path: ["categoryId"], message: "품목군을 골라 주세요" });
    if (s.item === "PRODUCT" && !s.product)
      ctx.addIssue({ code: "custom", path: ["product"], message: "제품을 골라 주세요" });
  });

const schema = z
  .object({
    scopes: z.array(scopeSchema).min(1),
    baseDate: z.string().min(1, "기준일을 골라 주세요"),
    assignee: z.custom<StockOperator | null>(),
    note: z.string(),
  })
  .superRefine((form, ctx) => {
    if (form.baseDate && form.baseDate < today())
      ctx.addIssue({ code: "custom", path: ["baseDate"], message: "오늘이나 그 뒤로 골라 주세요" });
    if (!form.assignee)
      ctx.addIssue({ code: "custom", path: ["assignee"], message: "담당자를 골라 주세요" });
  });
type Form = z.infer<typeof schema>;
type ScopeForm = Form["scopes"][number];

const EMPTY_SCOPE: ScopeForm = {
  place: "LOCATION",
  warehouseId: "",
  location: null,
  item: "ALL",
  categoryId: "",
  product: null,
};

/** 서버 칸 이름 → 사람이 읽는 이름. scopes[1].locationId → "범위 2번 줄". */
function fieldLabel(field: string): string {
  const scope = /^scopes\[(\d+)]/.exec(field);
  return scope ? `범위 ${Number(scope[1]) + 1}번 줄` : sentLineLabel()(field);
}

/** 서버 칸 이름 → 폼의 칸. 지금 보이지 않는 칸(위치 쪽이 "창고"인 줄의 위치)이면 없다. */
function toField(form: UseFormReturn<Form>, field: string): Path<Form> | undefined {
  if (field === "assigneeId") return "assignee";
  const match = /^scopes\[(\d+)]\.(\w+)$/.exec(field);
  if (!match) return undefined;
  const index = Number(match[1]);
  const scope = form.getValues(`scopes.${index}`) as ScopeForm | undefined;
  if (match[2] === "warehouseId" && scope?.place === "WAREHOUSE")
    return `scopes.${index}.warehouseId`;
  if (match[2] === "locationId" && scope?.place === "LOCATION") return `scopes.${index}.location`;
  if (match[2] === "categoryId" && scope?.item === "CATEGORY") return `scopes.${index}.categoryId`;
  if (match[2] === "productId" && scope?.item === "PRODUCT") return `scopes.${index}.product`;
  return undefined;
}

/**
 * S-80 실사 준비 (재고 원장 처리 규칙 12.1). 범위는 줄마다 (창고·위치·전체) × (품목군·제품·전체)다. 창고·품목군은
 * 그 안의 모든 위치·제품이고 실사 중에 생긴 것도 든다. 기준일 당일에 시작하면 범위가 잠긴다(INV-48). 만들면 상세로
 * 간다.
 */
export function StockCountPrepareDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const me = useMe();
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      scopes: [EMPTY_SCOPE],
      baseDate: today(),
      // 준비하는 사람은 STOCK_OPERATE가 있어 담당자가 될 수 있다.
      assignee: me.data ? { id: me.data.id, name: me.data.name } : null,
      note: "",
    },
  });
  const scopes = useFieldArray({ control: form.control, name: "scopes" });
  const errors = form.formState.errors;

  const prepare = useMutation({
    mutationFn: async (values: Form) =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-count", {
          body: {
            scopes: values.scopes.map((s) => ({
              warehouseId: s.place === "WAREHOUSE" ? s.warehouseId : undefined,
              locationId: s.place === "LOCATION" ? s.location?.id : undefined,
              categoryId: s.item === "CATEGORY" ? s.categoryId : undefined,
              productId: s.item === "PRODUCT" ? s.product?.id : undefined,
            })),
            baseDate: values.baseDate,
            assigneeId: values.assignee!.id!,
            note: values.note.trim() || undefined,
          },
        }),
      ),
    onSuccess: async (count) => {
      await afterStockCountPrepare(queryClient);
      onClose();
      void navigate(`${STOCK_COUNTS_PATH}/${count.id}`);
      notify({ message: `${count.countNo} 실사를 준비했습니다` });
    },
    onError: (error) => setFieldErrors(form, error, (field) => toField(form, field)),
  });

  function close() {
    onClose();
    // 오류로 끝났어도 만들어졌을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (prepare.isError) void afterStockCountPrepare(queryClient);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: prepare.isPending })}
      aria-labelledby="prepare-title"
      fullWidth
      maxWidth="md"
    >
      <DialogTitle id="prepare-title">실사 준비</DialogTitle>
      <DialogContent>
        <Stack
          spacing={2}
          sx={{ pt: 1 }}
          component="form"
          id="prepare-form"
          noValidate
          onSubmit={form.handleSubmit((values) => prepare.mutate(values), onInvalid)}
          onKeyDown={preventEnterSubmit}
        >
          {prepare.isError && <WorkError error={prepare.error} fieldLabel={fieldLabel} />}
          <Typography variant="subtitle2" component="h3">
            범위 (줄마다 위치 쪽 × 제품 쪽, 비우면 전체)
          </Typography>
          <Box sx={RULED}>
            {scopes.fields.map((field, index) => (
              <ScopeRow
                key={field.id}
                form={form}
                index={index}
                onRemove={scopes.fields.length > 1 ? () => scopes.remove(index) : undefined}
              />
            ))}
          </Box>
          <Button sx={{ alignSelf: "flex-start" }} onClick={() => scopes.append(EMPTY_SCOPE)}>
            범위 줄 추가
          </Button>
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
            <TextField
              type="date"
              label="기준일"
              required
              {...form.register("baseDate")}
              error={!!errors.baseDate}
              helperText={errors.baseDate?.message ?? "이날 시작하고, 차이는 이 날짜로 조정합니다"}
              sx={{ width: 220 }}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today() } }}
            />
            <Controller
              control={form.control}
              name="assignee"
              render={({ field }) => (
                <StockOperatorPicker
                  value={field.value}
                  onChange={field.onChange}
                  required
                  error={!!errors.assignee}
                  helperText={errors.assignee?.message ?? "차이가 반려되면 알림을 받습니다"}
                />
              )}
            />
          </Stack>
          <TextField
            label="메모"
            multiline
            {...form.register("note")}
            error={!!errors.note}
            helperText={errors.note?.message}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={prepare.isPending}>
          취소
        </Button>
        <Button type="submit" form="prepare-form" variant="contained" disabled={prepare.isPending}>
          준비
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const PLACE = [1, 2, 3, 4, 5].map((n) => ({
  gridColumn: { sm: n },
  // 좁아 한 칸씩 쌓을 때 고르지 않은 자리는 없앤다.
  "&:empty": { display: { xs: "none", sm: "block" } },
}));

function ScopeRow({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<Form>;
  index: number;
  onRemove?: () => void;
}) {
  const place = form.watch(`scopes.${index}.place`);
  const item = form.watch(`scopes.${index}.item`);
  const errors = form.formState.errors.scopes?.[index];
  const n = index + 1;

  return (
    <Box
      aria-label={`범위 ${n}번 줄`}
      role="group"
      sx={{
        ...RULED_ITEM,
        display: "grid",
        gap: 2,
        alignItems: "start",
        // 위치 쪽 | 창고·위치 | 제품 쪽 | 품목군·제품 | 빼기. 고르지 않은 자리도 비워 두어 줄마다 자리가 같다.
        gridTemplateColumns: {
          xs: "minmax(0, 1fr)",
          sm: "minmax(0, 2fr) minmax(0, 3fr) minmax(0, 2fr) minmax(0, 3fr) 44px",
        },
        "&& .MuiFormControl-root, && .MuiAutocomplete-root": { minWidth: 0, width: "100%" },
      }}
    >
      <Box sx={PLACE[0]}>
        <FormControl error={!!errors?.place}>
          <InputLabel id={`scope-place-${index}`}>위치 쪽</InputLabel>
          <Controller
            control={form.control}
            name={`scopes.${index}.place`}
            render={({ field }) => (
              <Select labelId={`scope-place-${index}`} label="위치 쪽" {...field}>
                <MenuItem value="ALL">모든 위치</MenuItem>
                <MenuItem value="WAREHOUSE">창고</MenuItem>
                <MenuItem value="LOCATION">위치</MenuItem>
              </Select>
            )}
          />
          {errors?.place && <FormHelperText>{errors.place.message}</FormHelperText>}
        </FormControl>
      </Box>
      <Box sx={PLACE[1]}>
        {place === "WAREHOUSE" && (
          <Controller
            control={form.control}
            name={`scopes.${index}.warehouseId`}
            render={({ field }) => (
              <WarehousePicker
                value={field.value || undefined}
                onChange={(id) => field.onChange(id ?? "")}
                activeOnly
                required
                error={!!errors?.warehouseId}
                helperText={errors?.warehouseId?.message}
              />
            )}
          />
        )}
        {place === "LOCATION" && (
          <Controller
            control={form.control}
            name={`scopes.${index}.location`}
            render={({ field }) => (
              <LocationPicker
                label="위치"
                types={["INTERNAL"]}
                required
                value={field.value}
                onChange={field.onChange}
                error={!!errors?.location}
                helperText={errors?.location?.message}
              />
            )}
          />
        )}
      </Box>
      <Box sx={PLACE[2]}>
        <FormControl>
          <InputLabel id={`scope-item-${index}`}>제품 쪽</InputLabel>
          <Controller
            control={form.control}
            name={`scopes.${index}.item`}
            render={({ field }) => (
              <Select labelId={`scope-item-${index}`} label="제품 쪽" {...field}>
                <MenuItem value="ALL">모든 제품</MenuItem>
                <MenuItem value="CATEGORY">품목군</MenuItem>
                <MenuItem value="PRODUCT">제품</MenuItem>
              </Select>
            )}
          />
        </FormControl>
      </Box>
      <Box sx={PLACE[3]}>
        {item === "CATEGORY" && (
          <Controller
            control={form.control}
            name={`scopes.${index}.categoryId`}
            render={({ field }) => (
              <CategoryPicker
                value={field.value || undefined}
                onChange={(id) => field.onChange(id ?? "")}
                activeOnly
                required
                error={!!errors?.categoryId}
                helperText={errors?.categoryId?.message}
              />
            )}
          />
        )}
        {item === "PRODUCT" && (
          <Controller
            control={form.control}
            name={`scopes.${index}.product`}
            render={({ field }) => (
              <ProductPicker
                required
                value={field.value}
                onChange={field.onChange}
                error={!!errors?.product}
                helperText={errors?.product?.message}
              />
            )}
          />
        )}
      </Box>
      {onRemove && (
        <IconButton
          aria-label={`범위 ${n}번 줄 빼기`}
          onClick={onRemove}
          sx={{ ...PLACE[4], justifySelf: "start", mt: { sm: 2.25 } }}
        >
          ✕
        </IconButton>
      )}
    </Box>
  );
}
