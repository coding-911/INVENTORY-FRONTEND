import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProductCreate } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import {
  EMPTY_PRODUCT,
  ProductFormFields,
  productSchema,
  type ProductForm,
} from "./ProductFormFields";
import { PRODUCTS_PATH } from "./products";
import { PageHeader } from "../common/PageHeader";

/**
 * S-21 제품 등록. 시리얼 관리 여부는 처음 등록할 때 정한다(A3). 등록하면 상세로 간다. 재고는 0이다.
 */
export function ProductCreateScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    defaultValues: EMPTY_PRODUCT,
  });
  const release = useLeaveGuard(form.formState.isDirty);
  const notify = useNotice();
  const create = useMutation({
    // 빈 선택 칸은 보내지 않는다. 단위가 없으면 서버가 EA로 둔다.
    mutationFn: async (values: ProductForm) =>
      unwrap(
        await api.POST("/api/v1/product", {
          body: {
            itemCode: values.itemCode,
            productName: values.productName,
            categoryId: values.categoryId,
            serialManaged: values.serialManaged,
            modelName: values.modelName || undefined,
            manufacturer: values.manufacturer || undefined,
            componentRole: values.componentRole || undefined,
            specification: values.specification || undefined,
            unit: values.unit || undefined,
            note: values.note || undefined,
          },
        }),
      ),
    onSuccess: async (product) => {
      await afterProductCreate(queryClient);
      notify({ message: `${product?.itemCode} 제품을 등록했습니다` });
      release();
      void navigate(`${PRODUCTS_PATH}/${product?.id}`, { replace: true });
    },
    onError: (error) => setFieldErrors(form, error),
  });

  return (
    <Box sx={{ maxWidth: 560 }}>
      <PageHeader back={{ to: PRODUCTS_PATH, label: "제품 목록" }} title="제품 등록" />
      <Stack
        component="form"
        noValidate
        spacing={2}
        aria-label="제품 등록"
        onKeyDown={preventEnterSubmit}
        onSubmit={form.handleSubmit((values) => create.mutate(values), onInvalid)}
      >
        {create.isError && <WorkError error={create.error} />}
        <ProductFormFields
          form={form}
          helpers={{
            itemCode: "앞자리 0도 그대로 둡니다. 지운 제품의 Item Code도 다시 쓸 수 없습니다",
            unit: "비우면 EA",
            serialManaged:
              "켜면 한 대씩 시리얼 번호로 관리합니다. 처리 기록이 생긴 뒤에는 바꿀 수 없습니다",
          }}
        />
        <Stack direction="row" spacing={1}>
          <SubmitButton busy={create.isPending}>등록</SubmitButton>
          <Button component={Link} to={PRODUCTS_PATH}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
