import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterProductChange, afterProductDelete, productKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { setFieldErrors } from "../common/forms";
import { formatDateTime } from "../common/lists";
import { useCategories } from "./categories";
import { ProductChanges } from "./ProductChanges";
import {
  ProductFormFields,
  productSchema,
  toProductForm,
  type CategoryOption,
  type ProductForm,
} from "./ProductFormFields";
import { PRODUCTS_PATH, useProduct, type Product } from "./products";

type UpdateBody = components["schemas"]["ProductUpdateRequest"];

/**
 * S-22 제품 상세. 누구나 보고, PRODUCT_MANAGE는 고치고 지우고, MASTER_MANAGE는 사용 중지·다시
 * 사용하고, AUDIT_VIEW는 변경 이력을 본다. 이력 = 이 제품을 가리키는 처리 기록(hasHistory).
 */
export function ProductDetailScreen() {
  const { id = "" } = useParams();
  const product = useProduct(id);

  if (product.isPending) {
    return <CircularProgress />;
  }
  if (product.isError) {
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">
          {product.error instanceof ApiError && product.error.status === 404
            ? "없거나 삭제된 제품입니다."
            : errorMessage(product.error)}
        </Alert>
        <Button component={Link} to={PRODUCTS_PATH}>
          제품 목록
        </Button>
      </Stack>
    );
  }
  return <ProductDetail product={product.data} />;
}

function ProductDetail({ product }: { product: Product }) {
  return (
    <Box sx={{ maxWidth: 560 }}>
      <Button component={Link} to={PRODUCTS_PATH} sx={{ mb: 1 }}>
        ← 제품 목록
      </Button>
      <Typography variant="h5" component="h1">
        {product.itemCode}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ my: 1, alignItems: "center" }}>
        <Chip
          size="small"
          label={product.isActive ? "사용" : "사용 중지"}
          color={product.isActive ? "success" : "default"}
        />
        {product.hasHistory && <Chip size="small" label="처리 기록 있음" />}
        <Typography variant="body2" color="text.secondary">
          등록 {formatDateTime(product.createdAt)} · 마지막 수정 {formatDateTime(product.updatedAt)}
        </Typography>
      </Stack>
      <EditForm product={product} />
      <Can need="MASTER_MANAGE">
        <Divider sx={{ my: 4 }} />
        <ActivationSection product={product} />
      </Can>
      <Can need="PRODUCT_MANAGE">
        <Divider sx={{ my: 4 }} />
        <DeleteSection product={product} />
      </Can>
      <Can need="AUDIT_VIEW">
        <Divider sx={{ my: 4 }} />
        <ProductChanges productId={product.id!} />
      </Can>
    </Box>
  );
}

/** 사용 중인 품목군에 지금 품목군을 더한다. 지금 품목군이 사용 중지여도 그대로 둘 수 있게. */
function useCategoryOptions(product: Product): CategoryOption[] {
  const active = useCategories(true).data ?? [];
  const current = product.category;
  if (!current?.id || active.some((c) => c.id === current.id)) {
    return active;
  }
  return [...active, { id: current.id, name: current.name, inactive: true }];
}

/**
 * 제품 수정 (API "제품 수정" ⚠️ 확정 전, A3). 바꾼 칸만 보낸다. 이력 있는 제품은 시리얼 관리를
 * 바꿀 수 없고(PRODUCT_SERIAL_LOCKED), Item Code는 RECORD_CORRECT가 있어야 하며 사유가 필요하다
 * (INV-72). PRODUCT_MANAGE가 없으면 보기만 한다.
 */
function EditForm({ product }: { product: Product }) {
  const queryClient = useQueryClient();
  const canManage = useCan("PRODUCT_MANAGE");
  const canCorrect = useCan("RECORD_CORRECT");
  const categories = useCategoryOptions(product);
  const original = useMemo(() => toProductForm(product), [product]);
  const hasHistory = !!product.hasHistory;
  const schema = useMemo(
    () =>
      productSchema.superRefine((v, ctx) => {
        if (!v.unit) {
          ctx.addIssue({ code: "custom", path: ["unit"], message: "단위를 넣어 주세요" });
        }
        if (hasHistory && v.itemCode !== original.itemCode && !v.reason) {
          ctx.addIssue({ code: "custom", path: ["reason"], message: "사유를 넣어 주세요" });
        }
      }),
    [hasHistory, original.itemCode],
  );
  const form = useForm<ProductForm>({ resolver: zodResolver(schema), values: original });
  const update = useMutation({
    mutationFn: async (values: ProductForm) =>
      unwrap(
        await api.PATCH("/api/v1/product/{id}", {
          params: { path: { id: product.id! } },
          body: changedFields(original, values, hasHistory, product.version!),
        }),
      ),
    onSuccess: async () => {
      await afterProductChange(queryClient, product.id!);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = update.error instanceof ApiError && update.error.code === "VERSION_CONFLICT";
  const { errors, isDirty } = form.formState;
  const itemCode = useWatch({ control: form.control, name: "itemCode" });
  const itemCodeChanged = itemCode.trim() !== original.itemCode;

  async function reload() {
    update.reset();
    await queryClient.invalidateQueries({ queryKey: productKeys.detail(product.id!) });
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="제품 정보"
      onSubmit={form.handleSubmit((values) => update.mutate(values))}
    >
      {update.isSuccess && !isDirty && <Alert severity="success">저장했습니다.</Alert>}
      {update.isError && (
        <Alert
          severity="error"
          action={
            conflict && (
              <Button color="inherit" size="small" onClick={() => void reload()}>
                최신 내용 다시 보기
              </Button>
            )
          }
        >
          {errorMessage(update.error)}
        </Alert>
      )}
      <ProductFormFields
        form={form}
        categories={categories}
        readOnly={!canManage}
        locks={
          hasHistory
            ? {
                // ⚠️ 확정 전(A3): 이력 있는 제품의 시리얼 관리 변경은 막아 둔다.
                serialManaged: "처리 기록이 있는 제품은 바꿀 수 없습니다",
                itemCode: canCorrect
                  ? undefined
                  : "처리 기록이 있는 제품은 기록 정정 권한(RECORD_CORRECT)이 있어야 바꿀 수 있습니다",
              }
            : {}
        }
        helpers={{
          itemCode: hasHistory
            ? "바꾸면 변경 이력에 남고, 지난 처리 기록의 코드는 그대로입니다"
            : undefined,
        }}
      />
      {canManage && hasHistory && itemCodeChanged && (
        <TextField
          label="Item Code 변경 사유"
          multiline
          minRows={2}
          {...form.register("reason")}
          error={!!errors.reason}
          helperText={errors.reason?.message ?? "변경 이력에 남습니다"}
        />
      )}
      {canManage && (
        <Button type="submit" variant="contained" disabled={update.isPending || !isDirty}>
          저장
        </Button>
      )}
    </Stack>
  );
}

const FIELDS = [
  "itemCode",
  "productName",
  "categoryId",
  "modelName",
  "manufacturer",
  "componentRole",
  "specification",
  "unit",
  "serialManaged",
  "note",
] as const;

/** 바꾼 칸만 담은 요청 본문. 비운 선택 칸은 빈 문자열로 보내 서버가 비운다(API 명세서 1.9). */
function changedFields(
  original: ProductForm,
  values: ProductForm,
  hasHistory: boolean,
  version: number,
): UpdateBody {
  const body: Record<string, unknown> = { version };
  for (const key of FIELDS) {
    if (values[key] !== original[key]) body[key] = values[key];
  }
  if (hasHistory && "itemCode" in body) body.reason = values.reason;
  return body as UpdateBody;
}

type OpenUsage = {
  stockQuantity?: number;
  openDocumentLines?: number;
  activeAllocations?: number;
  openLoanQuantity?: number;
};

const OPEN_USAGE_LABELS: [keyof OpenUsage, string][] = [
  ["stockQuantity", "남은 재고"],
  ["openDocumentLines", "진행 중인 거래 문서 품목"],
  ["activeAllocations", "배정"],
  ["openLoanQuantity", "대차 잔량"],
];

/**
 * 사용 중지·다시 사용 (MASTER_MANAGE). 남은 재고·문서·배정·대차가 있으면 사용 중지할 수 없고
 * 남은 양을 보여 준다(INV-71). 사용 중지한 제품은 새 거래·입고에서 고를 수 없다(INV-70).
 */
function ActivationSection({ product }: { product: Product }) {
  const queryClient = useQueryClient();
  const id = product.id!;
  // 동작은 열 때 정한다. 성공해 상태가 바뀌어도 닫히는 동안 문구가 바뀌지 않게.
  const [action, setAction] = useState<"deactivate" | "activate">("deactivate");
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        action === "deactivate"
          ? await api.POST("/api/v1/product/{id}/deactivate", {
              params: { path: { id } },
              body: { version: product.version! },
            })
          : await api.POST("/api/v1/product/{id}/activate", {
              params: { path: { id } },
              body: { version: product.version! },
            }),
      ),
    onSuccess: async () => {
      await afterProductChange(queryClient, id);
      setOpen(false);
    },
  });
  const verb = product.isActive ? "사용 중지" : "다시 사용";
  const dialogVerb = action === "deactivate" ? "사용 중지" : "다시 사용";
  const usage =
    run.error instanceof ApiError && run.error.code === "PRODUCT_IN_USE"
      ? (run.error.details as OpenUsage | undefined)
      : undefined;

  function start() {
    run.reset();
    setAction(product.isActive ? "deactivate" : "activate");
    setOpen(true);
  }

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        사용 여부
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {product.isActive
          ? "더 쓰지 않는 제품은 사용 중지합니다. 남은 재고·진행 중인 문서·배정·대차가 없어야 합니다."
          : "사용 중지된 제품은 새 거래·입고·대차에서 고를 수 없습니다. 목록과 기록에는 보입니다."}
      </Typography>
      <Button variant="outlined" onClick={start} aria-label={`${product.itemCode} ${verb}`}>
        {verb}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${product.itemCode} ${dialogVerb}`}</DialogTitle>
        <DialogContent>
          {run.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMessage(run.error)}
              {usage && (
                <Box component="ul" sx={{ m: 0, pl: 2 }}>
                  {OPEN_USAGE_LABELS.filter(([key]) => (usage[key] ?? 0) > 0).map(
                    ([key, label]) => (
                      <li key={key}>{`${label} ${usage[key]}`}</li>
                    ),
                  )}
                </Box>
              )}
            </Alert>
          )}
          <DialogContentText>
            {action === "deactivate"
              ? "새 거래 품목·입고·초기 재고·대차 품목에서 이 제품을 고를 수 없게 됩니다. 지난 기록과 목록에는 그대로 보입니다."
              : "새 거래·입고·대차에서 이 제품을 다시 고를 수 있습니다. 품목군이 사용 중지면 먼저 품목군을 다시 사용해야 합니다."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>취소</Button>
          <Button variant="contained" onClick={() => run.mutate()} disabled={run.isPending}>
            {dialogVerb}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/** 제품 삭제 (PRODUCT_MANAGE). 이력 있는 제품은 지울 수 없고 사용 중지를 안내한다. */
function DeleteSection({ product }: { product: Product }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/product/{id}", {
          params: { path: { id: product.id! } },
          body: { version: product.version! },
        }),
      ),
    onSuccess: async () => {
      await afterProductDelete(queryClient, product.id!);
      void navigate(PRODUCTS_PATH, { replace: true });
    },
    onSettled: () => setOpen(false),
  });

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        제품 삭제
      </Typography>
      {remove.isError && <Alert severity="error">{errorMessage(remove.error)}</Alert>}
      {product.hasHistory ? (
        <Typography variant="body2" color="text.secondary">
          처리 기록이 있는 제품은 지울 수 없습니다. 더 쓰지 않으면 사용 중지하세요.
        </Typography>
      ) : (
        <Button
          color="error"
          variant="outlined"
          onClick={() => setOpen(true)}
          aria-label={`${product.itemCode} 삭제`}
        >
          삭제
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${product.itemCode} 삭제`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {product.productName} 제품을 지웁니다. 되돌릴 수 없고, 같은 Item Code는 다시 쓸 수
            없습니다.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>취소</Button>
          <Button color="error" onClick={() => remove.mutate()} disabled={remove.isPending}>
            지우기
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
