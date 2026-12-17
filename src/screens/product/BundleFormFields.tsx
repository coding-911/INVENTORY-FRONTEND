import { Alert, Box, Button, IconButton, Paper, Stack, TextField, Typography } from "@mui/material";
import { Controller, useFieldArray, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { setFieldErrors } from "../common/forms";
import { NumberField, quantityProblem } from "../common/numbers";
import { sentLineLabel } from "../common/work";
import type { Bundle } from "./bundles";
import { ProductPicker, productLabel, type ProductChoice } from "./ProductPicker";

const componentSchema = z.object({
  product: z.custom<ProductChoice | null>(),
  quantityPerSet: z.string(),
});

/**
 * 구성 묶음 등록·수정 폼 (API "구성 묶음 만들기·수정"). 구성품은 비워 둘 수 있다(구성비 확정 전, ISS-6). 같은
 * 제품은 한 줄만(BUNDLE_COMPONENT_DUPLICATE), 세트당 수량은 1 이상.
 */
export const bundleSchema = z
  .object({
    bundleCode: z
      .string()
      .trim()
      .min(1, "묶음 코드를 넣어 주세요")
      .max(30, "30자까지 넣을 수 있습니다"),
    bundleName: z
      .string()
      .trim()
      .min(1, "묶음명을 넣어 주세요")
      .max(200, "200자까지 넣을 수 있습니다"),
    note: z.string(),
    components: z.array(componentSchema),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.components.forEach((c, i) => {
      if (!c.product?.id) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "product"],
          message: "제품을 골라 주세요",
        });
      } else if (seen.has(c.product.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "product"],
          message: "이미 넣은 제품입니다. 그 줄의 수량을 고쳐 주세요",
        });
      } else {
        seen.add(c.product.id);
      }
      const problem = quantityProblem(c.quantityPerSet);
      if (problem) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "quantityPerSet"],
          message: problem,
        });
      }
    });
  });
export type BundleForm = z.infer<typeof bundleSchema>;

export const EMPTY_BUNDLE: BundleForm = {
  bundleCode: "",
  bundleName: "",
  note: "",
  components: [],
};

export function toBundleForm(bundle: Bundle): BundleForm {
  return {
    bundleCode: bundle.bundleCode ?? "",
    bundleName: bundle.bundleName ?? "",
    note: bundle.note ?? "",
    components: (bundle.components ?? []).map((c) => ({
      product: c.product ?? null,
      quantityPerSet: String(c.quantityPerSet ?? ""),
    })),
  };
}

export function toComponentsBody(form: BundleForm) {
  return form.components.map((c) => ({
    productId: c.product!.id!,
    quantityPerSet: Number(c.quantityPerSet),
  }));
}

/** 서버가 준 칸별 오류를 폼 칸에 붙인다. 구성품 오류는 그 줄에 붙인다(서버의 productId가 제품 칸이다). */
export function setBundleErrors(form: UseFormReturn<BundleForm>, error: unknown) {
  setFieldErrors(form, error, (field) => {
    const [, index, name] = /^components\[(\d+)]\.(productId|quantityPerSet)$/.exec(field) ?? [];
    if (!index) return undefined;
    return `components.${Number(index)}.${name === "productId" ? "product" : "quantityPerSet"}`;
  });
}

/** 칸에 붙이지 못한 서버 오류의 이름. */
export const bundleFieldLabel = sentLineLabel([], { components: "구성품" });

/** 묶음 코드·이름·비고와 구성품 줄. readOnly면 보기만 한다(MASTER_MANAGE 없음). */
export function BundleFormFields({
  form,
  readOnly = false,
}: {
  form: UseFormReturn<BundleForm>;
  readOnly?: boolean;
}) {
  const components = useFieldArray({ control: form.control, name: "components" });
  const { errors } = form.formState;
  return (
    <Stack spacing={2}>
      <TextField
        label="묶음 코드"
        required={!readOnly}
        disabled={readOnly}
        {...form.register("bundleCode")}
        error={!!errors.bundleCode}
        helperText={errors.bundleCode?.message ?? "지운 묶음의 코드도 다시 쓸 수 없습니다"}
      />
      <TextField
        label="묶음명"
        required={!readOnly}
        disabled={readOnly}
        {...form.register("bundleName")}
        error={!!errors.bundleName}
        helperText={errors.bundleName?.message}
      />
      <Box>
        <Typography variant="subtitle1">구성품 (1세트당)</Typography>
        <Typography variant="body2" color="text.secondary">
          묶음 자체에는 재고가 없습니다. 세트로 납품하면 구성품이 세트당 수량 × 세트 수만큼
          나갑니다.
        </Typography>
      </Box>
      {components.fields.length === 0 && (
        <Alert severity="info">
          구성품이 없습니다. 구성비가 정해지기 전이면 비워 둘 수 있고, 납품에는 쓸 수 없습니다.
        </Alert>
      )}
      {components.fields.map((_, index) => {
        const name = `구성품 ${index + 1}`;
        return (
          // 저장하면 item.id가 모두 바뀐다. 그것을 key로 쓰면 칸이 새로 만들어져 포커스와 이어 친 글자를 잃는다.
          <Paper key={index} variant="outlined" sx={{ p: 2 }} role="group" aria-label={name}>
            <Stack
              direction="row"
              spacing={2}
              sx={{ alignItems: "flex-start", flexWrap: "wrap", rowGap: 2 }}
            >
              {readOnly ? (
                <Typography sx={{ flex: 1, minWidth: 260, pt: 2 }}>
                  {productLabel(form.getValues(`components.${index}.product`))}
                </Typography>
              ) : (
                // 제품 이름이 잘리지 않게 줄의 남은 너비를 다 쓴다.
                <Box sx={{ flex: 1, minWidth: 260 }}>
                  <Controller
                    control={form.control}
                    name={`components.${index}.product`}
                    render={({ field, fieldState }) => (
                      <ProductPicker
                        label="제품"
                        required
                        value={field.value}
                        onChange={field.onChange}
                        error={!!fieldState.error}
                        helperText={fieldState.error?.message}
                      />
                    )}
                  />
                </Box>
              )}
              <Controller
                control={form.control}
                name={`components.${index}.quantityPerSet`}
                render={({ field: { ref, ...field }, fieldState }) => (
                  <NumberField
                    label="세트당 수량"
                    required={!readOnly}
                    sx={{ width: 180 }}
                    {...field}
                    inputRef={ref}
                    disabled={readOnly}
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                  />
                )}
              />
              {!readOnly && (
                <IconButton
                  aria-label={`${name} 빼기`}
                  onClick={() => components.remove(index)}
                  sx={{ mt: 1 }}
                >
                  ✕
                </IconButton>
              )}
            </Stack>
          </Paper>
        );
      })}
      {!readOnly && (
        <Box>
          <Button onClick={() => components.append({ product: null, quantityPerSet: "1" })}>
            구성품 추가
          </Button>
        </Box>
      )}
      <TextField
        label="비고"
        multiline
        minRows={2}
        disabled={readOnly}
        {...form.register("note")}
      />
    </Stack>
  );
}
