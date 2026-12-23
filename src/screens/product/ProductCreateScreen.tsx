import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch, type Control } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProductCreate, productKeys } from "../../api/invalidation";
import { SimilarNotice, useSettled } from "../common/SimilarNotice";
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
            serialManaged: values.serialManaged === true,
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
    <Box sx={{ maxWidth: 1200 }}>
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
          }}
        />
        <SimilarProducts control={form.control} />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={create.isPending}>
            등록
          </SubmitButton>
          <Button component={Link} to={PRODUCTS_PATH}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}

/** 비슷한 제품 조회 하나. 검색어가 없으면 묻지 않는다. 사용 중지된 것도 찾는다. */
function useSimilar(keyword: string) {
  const query = { keyword, size: 5, sort: ["itemCode,asc"] };
  return useQuery({
    queryKey: productKeys.list(query),
    queryFn: async () => unwrap(await api.GET("/api/v1/product", { params: { query } })),
    enabled: !!keyword,
  });
}

/** 제품명·모델명으로 이미 있는 제품을 찾아 알린다(MS4). 둘로 찾은 것을 합치고 겹치면 하나로 둔다. */
function SimilarProducts({ control }: { control: Control<ProductForm> }) {
  const [productName, modelName] = useWatch({ control, name: ["productName", "modelName"] });
  const byName = useSimilar(useSettled(productName));
  const byModel = useSimilar(useSettled(modelName));
  const found = new Map<
    string,
    { id?: string; itemCode?: string; productName?: string; isActive?: boolean }
  >();
  for (const p of [...(byName.data?.items ?? []), ...(byModel.data?.items ?? [])]) {
    if (p.id) found.set(p.id, p);
  }
  const items = [...found.values()];
  // 두 조회의 건수 중 큰 쪽과 합친 수 중 큰 것(겹친 것을 두 번 세지 않게).
  const total = Math.max(byName.data?.totalCount ?? 0, byModel.data?.totalCount ?? 0, items.length);
  return (
    <SimilarNotice
      title="비슷한 제품"
      total={total}
      items={items.map((p) => ({
        id: p.id,
        label: `${p.itemCode ?? ""} ${p.productName ?? ""}`.trim(),
        isActive: p.isActive,
      }))}
      hrefOf={(id) => `${PRODUCTS_PATH}/${id}`}
    />
  );
}
