import {
  FormControlLabel,
  FormHelperText,
  MenuItem,
  Stack,
  Switch,
  TextField,
} from "@mui/material";
import { Controller, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import type { Product } from "./products";

const max = (n: number) => z.string().trim().max(n, `${n}자까지 넣을 수 있습니다`);

/** 등록·수정이 같이 쓰는 칸 (API "제품 등록"). 선택 칸은 빈 문자열이 값 없음이다(API 명세서 1.9). */
export const productSchema = z.object({
  itemCode: max(50).min(1, "Item Code를 넣어 주세요"),
  productName: max(200).min(1, "제품명을 넣어 주세요"),
  categoryId: z.string().min(1, "품목군을 골라 주세요"),
  modelName: max(100),
  manufacturer: max(100),
  componentRole: max(100),
  specification: z.string().trim(),
  unit: max(20),
  serialManaged: z.boolean(),
  note: z.string().trim(),
  /** 수정에서만 쓴다: 이력 있는 제품의 Item Code를 바꾼 사유 (INV-72). */
  reason: z.string().trim(),
});
export type ProductForm = z.infer<typeof productSchema>;

export const EMPTY_PRODUCT: ProductForm = {
  itemCode: "",
  productName: "",
  categoryId: "",
  modelName: "",
  manufacturer: "",
  componentRole: "",
  specification: "",
  unit: "",
  serialManaged: false,
  note: "",
  reason: "",
};

export function toProductForm(product: Product): ProductForm {
  return {
    itemCode: product.itemCode ?? "",
    productName: product.productName ?? "",
    categoryId: product.category?.id ?? "",
    modelName: product.modelName ?? "",
    manufacturer: product.manufacturer ?? "",
    componentRole: product.componentRole ?? "",
    specification: product.specification ?? "",
    unit: product.unit ?? "",
    serialManaged: product.serialManaged ?? false,
    note: product.note ?? "",
    reason: "",
  };
}

export interface CategoryOption {
  id?: string;
  name?: string;
  /** 사용 중지된 품목군. 수정 화면에서 지금 품목군일 때만 보인다. */
  inactive?: boolean;
}

/**
 * 제품 칸들. 잠긴 칸은 locks에 안내 문구를 준다. readOnly면 모든 칸을 보기만 한다(PRODUCT_MANAGE
 * 없는 사람의 상세).
 */
export function ProductFormFields({
  form,
  categories,
  readOnly = false,
  locks = {},
  helpers = {},
}: {
  form: UseFormReturn<ProductForm>;
  categories: CategoryOption[];
  readOnly?: boolean;
  locks?: Partial<Record<"itemCode" | "serialManaged", string>>;
  helpers?: Partial<Record<"itemCode" | "unit" | "serialManaged", string>>;
}) {
  const f = form;
  const { errors } = f.formState;
  const text = (
    name: Exclude<keyof ProductForm, "categoryId" | "serialManaged" | "reason">,
    label: string,
    extra: { multiline?: boolean; helper?: string; disabled?: boolean } = {},
  ) => (
    <TextField
      label={label}
      autoComplete="off"
      multiline={extra.multiline}
      minRows={extra.multiline ? 2 : undefined}
      disabled={readOnly || extra.disabled}
      {...f.register(name)}
      error={!!errors[name]}
      helperText={errors[name]?.message ?? extra.helper}
    />
  );

  return (
    <Stack spacing={2}>
      {text("itemCode", "Item Code", {
        disabled: !!locks.itemCode,
        helper: locks.itemCode ?? helpers.itemCode,
      })}
      {text("productName", "제품명")}
      <Controller
        control={f.control}
        name="categoryId"
        render={({ field }) => (
          <TextField
            select
            label="품목군"
            {...field}
            disabled={readOnly}
            error={!!errors.categoryId}
            helperText={errors.categoryId?.message ?? "사용 중인 품목군만 고를 수 있습니다"}
          >
            {categories.map((category) => (
              <MenuItem key={category.id} value={category.id} disabled={category.inactive}>
                {category.inactive ? `${category.name} (사용 중지)` : category.name}
              </MenuItem>
            ))}
          </TextField>
        )}
      />
      {text("modelName", "모델명")}
      {text("manufacturer", "제조사")}
      {text("componentRole", "구성 역할")}
      {text("specification", "사양", { multiline: true })}
      {text("unit", "단위", { helper: helpers.unit })}
      <Controller
        control={f.control}
        name="serialManaged"
        render={({ field }) => (
          <Stack>
            <FormControlLabel
              label="시리얼 관리"
              disabled={readOnly || !!locks.serialManaged}
              control={
                <Switch
                  checked={field.value}
                  onChange={(e) => field.onChange(e.target.checked)}
                  slotProps={{ input: { "aria-label": "시리얼 관리" } }}
                />
              }
            />
            <FormHelperText error={!!errors.serialManaged}>
              {errors.serialManaged?.message ?? locks.serialManaged ?? helpers.serialManaged}
            </FormHelperText>
          </Stack>
        )}
      />
      {text("note", "비고", { multiline: true })}
    </Stack>
  );
}
