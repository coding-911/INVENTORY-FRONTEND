import {
  Box,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
  type TextFieldProps,
} from "@mui/material";
import { Controller, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { DetailItem, DetailList } from "../common/DetailList";
import { CategoryPicker } from "./CategoryPicker";
import type { Product } from "./products";
import { FormGrid, SPAN_2, SPAN_ALL } from "../common/FormGrid";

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
  /** 기본값 없이 고르게 한다(MS3): 처리 기록이 생기면 바꿀 수 없어서. 등록 폼은 null로 시작한다. */
  serialManaged: z
    .boolean()
    .nullable()
    .refine((value) => value !== null, "관리 방식을 골라 주세요"),
  note: z.string().trim(),
  /** 수정에서만 쓴다: 이력 있는 제품의 Item Code를 바꾼 사유 (INV-72). */
  reason: z.string().trim(),
});
/** 관리 방식은 고르기 전 null이라 입력 쪽 타입을 쓴다. */
export type ProductForm = z.input<typeof productSchema>;

export const EMPTY_PRODUCT: ProductForm = {
  itemCode: "",
  productName: "",
  categoryId: "",
  modelName: "",
  manufacturer: "",
  componentRole: "",
  specification: "",
  unit: "",
  serialManaged: null,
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

/**
 * 제품 칸들. 잠긴 칸은 locks에 안내 문구를 준다. 고칠 권한(PRODUCT_MANAGE)이 없는 사람의 상세는 칸 대신
 * ProductInfo로 보인다.
 */
export function ProductFormFields({
  form,
  unitRequired = false,
  locks = {},
  helpers = {},
}: {
  form: UseFormReturn<ProductForm>;
  /** 등록할 때는 비우면 서버가 EA로 둔다. 고칠 때는 비울 수 없다. */
  unitRequired?: boolean;
  locks?: Partial<Record<"itemCode" | "unit" | "serialManaged", string>>;
  helpers?: Partial<Record<"itemCode" | "unit" | "serialManaged", string>>;
}) {
  const f = form;
  const { errors } = f.formState;
  const text = (
    name: Exclude<keyof ProductForm, "categoryId" | "serialManaged" | "reason">,
    label: string,
    extra: {
      required?: boolean;
      multiline?: boolean;
      helper?: string;
      disabled?: boolean;
      sx?: TextFieldProps["sx"];
    } = {},
  ) => (
    <TextField
      label={label}
      required={extra.required}
      autoComplete="off"
      multiline={extra.multiline}
      sx={extra.sx}
      disabled={extra.disabled}
      {...f.register(name)}
      error={!!errors[name]}
      helperText={errors[name]?.message ?? extra.helper}
    />
  );

  return (
    <FormGrid>
      {text("itemCode", "Item Code", {
        required: true,
        disabled: !!locks.itemCode,
        helper: locks.itemCode ?? helpers.itemCode,
      })}
      {text("productName", "제품명", { required: true })}
      <Controller
        control={f.control}
        name="categoryId"
        render={({ field }) => (
          <CategoryPicker
            value={field.value || undefined}
            onChange={(id) => field.onChange(id ?? "")}
            activeOnly
            required
            error={!!errors.categoryId}
            helperText={errors.categoryId?.message ?? "사용 중인 품목군만 고를 수 있습니다"}
            sx={{}}
          />
        )}
      />
      {/* 되돌릴 수 없는 결정이라 품목군 바로 아래에서 기본값 없이 고른다(MS3). */}
      <Controller
        control={f.control}
        name="serialManaged"
        render={({ field }) => (
          <FormControl
            required
            disabled={!!locks.serialManaged}
            error={!!errors.serialManaged}
            sx={SPAN_ALL}
          >
            <FormLabel id="serial-managed">관리 방식</FormLabel>
            <RadioGroup
              row
              sx={{ columnGap: 3 }}
              aria-labelledby="serial-managed"
              ref={field.ref}
              value={field.value === null ? "" : String(field.value)}
              onChange={(e) => field.onChange(e.target.value === "true")}
            >
              {SERIAL_CHOICES.map((choice) => (
                <FormControlLabel
                  key={choice.value}
                  value={choice.value}
                  control={<Radio size="small" />}
                  label={
                    <Box component="span">
                      {choice.label}
                      <Box
                        component="span"
                        sx={{
                          color: locks.serialManaged ? "inherit" : "text.secondary",
                          ml: 1,
                          typography: "body2",
                        }}
                      >
                        {choice.example}
                      </Box>
                    </Box>
                  }
                />
              ))}
            </RadioGroup>
            <FormHelperText>
              {errors.serialManaged?.message ??
                locks.serialManaged ??
                helpers.serialManaged ??
                "처리 기록이 생기면 바꿀 수 없습니다"}
            </FormHelperText>
          </FormControl>
        )}
      />
      {text("modelName", "모델명")}
      {text("manufacturer", "제조사")}
      {text("componentRole", "구성 역할")}
      {text("specification", "사양", { multiline: true, sx: SPAN_2 })}
      {text("unit", "단위", {
        required: unitRequired,
        disabled: !!locks.unit,
        helper: locks.unit ?? helpers.unit,
      })}
      {text("note", "비고", { multiline: true, sx: SPAN_ALL })}
    </FormGrid>
  );
}

const SERIAL_CHOICES = [
  { value: "true", label: "한 대씩 시리얼로 관리", example: "예: UPS·랙" },
  { value: "false", label: "수량으로만 관리", example: "예: 케이블·나사" },
] as const;

/** 고칠 권한이 없는 사람이 보는 제품 정보(MS7). 흐린 입력 칸 대신 이름 위 값으로 보인다. 칸 이름은 폼과 같다. */
export function ProductInfo({ product }: { product: Product }) {
  return (
    <DetailList label="제품 정보">
      <DetailItem label="Item Code">{product.itemCode}</DetailItem>
      <DetailItem label="제품명">{product.productName}</DetailItem>
      <DetailItem label="품목군">{product.category?.name}</DetailItem>
      <DetailItem label="모델명">{product.modelName}</DetailItem>
      <DetailItem label="제조사">{product.manufacturer}</DetailItem>
      <DetailItem label="구성 역할">{product.componentRole}</DetailItem>
      <DetailItem label="단위">{product.unit}</DetailItem>
      <DetailItem label="관리 방식">
        {product.serialManaged ? "한 대씩 시리얼로 관리" : "수량으로만 관리"}
      </DetailItem>
      <DetailItem label="사양" wide>
        {product.specification && (
          <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
            {product.specification}
          </Box>
        )}
      </DetailItem>
      <DetailItem label="비고" wide>
        {product.note && (
          <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
            {product.note}
          </Box>
        )}
      </DetailItem>
    </DetailList>
  );
}
