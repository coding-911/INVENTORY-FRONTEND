import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useWatch } from "react-hook-form";
import { useParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterProductChange, afterProductDelete, productKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { StatusChip } from "../common/DetailList";
import { formatDateTime, formatQuantity } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useEditForm, useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SaveButton, WorkError } from "../common/work";
import { useLeaveDeleted } from "../common/trail";
import { ProductChanges } from "./ProductChanges";
import {
  ProductFormFields,
  ProductInfo,
  productSchema,
  toProductForm,
  type ProductForm,
} from "./ProductFormFields";
import {
  blockingUsage,
  ProductSummary,
  useProductUsage,
  type ProductUsage,
} from "./ProductSummary";
import { PRODUCTS_PATH, useProduct, type Product } from "./products";
import { Tag } from "../common/Tag";
import { Sections } from "../common/Section";

type UpdateBody = components["schemas"]["ProductUpdateRequest"];

/**
 * S-22 제품 상세. 누구나 보고, PRODUCT_MANAGE는 고치고 지우고, MASTER_MANAGE는 사용 중지·다시
 * 사용하고, AUDIT_VIEW는 변경 이력을 본다. 이력 = 이 제품을 가리키는 처리 기록(hasHistory). 맨 위 요약 줄은 이 제품이
 * 어디에 쓰이는지(재고·문서·배정·대차·묶음, U5-12)이고, 고칠 권한이 없으면 칸 대신 정보 격자로 보인다(MS7).
 */
export function ProductDetailScreen() {
  const { id = "" } = useParams();
  const product = useProduct(id);
  return (
    <QueryState
      query={product}
      notFound="없거나 삭제된 제품입니다."
      back={{ to: PRODUCTS_PATH, label: "제품 목록" }}
    >
      {(data) => <ProductDetail product={data} />}
    </QueryState>
  );
}

function ProductDetail({ product }: { product: Product }) {
  const canManage = useCan("PRODUCT_MANAGE");
  const usage = useProductUsage(product.id!);
  const [dialog, setDialog] = useState<"activation" | "delete">();
  const [dialogKey, setDialogKey] = useState(0);
  const verb = product.isActive ? "사용 중지" : "다시 사용";

  function start(next: "activation" | "delete") {
    setDialogKey((k) => k + 1);
    setDialog(next);
  }

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        back={{ to: PRODUCTS_PATH, label: "제품 목록" }}
        title={product.itemCode}
        status={
          <>
            <StatusChip
              label={product.isActive ? "사용" : "사용 중지"}
              tone={product.isActive ? "positive" : "neutral"}
            />
            {product.hasHistory && <Tag label="처리 기록 있음" />}
          </>
        }
        meta={
          <>
            등록한 때 {formatDateTime(product.createdAt)} · 마지막 수정{" "}
            {formatDateTime(product.updatedAt)}
            {canManage && product.hasHistory && (
              <>
                <br />
                처리 기록이 있는 제품은 지울 수 없습니다. 더 쓰지 않으면 사용 중지하세요.
              </>
            )}
          </>
        }
        actions={
          <>
            <Can need="MASTER_MANAGE">
              <Button
                variant="outlined"
                aria-label={`${product.itemCode} ${verb}`}
                onClick={() => start("activation")}
              >
                {verb}
              </Button>
            </Can>
            {canManage && !product.hasHistory && (
              <Button
                color="error"
                variant="outlined"
                aria-label={`${product.itemCode} 삭제`}
                onClick={() => start("delete")}
              >
                삭제
              </Button>
            )}
          </>
        }
      />
      <ProductSummary productId={product.id!} usage={usage} unit={product.unit} />
      <Box sx={{ mt: 3 }}>
        {canManage ? (
          <EditForm key={product.id} product={product} />
        ) : (
          <ProductInfo product={product} />
        )}
      </Box>
      <Can need="AUDIT_VIEW">
        <Sections>
          <ProductChanges productId={product.id!} />
        </Sections>
      </Can>
      <ActivationDialog
        key={`activation-${dialogKey}`}
        product={product}
        usage={usage}
        open={dialog === "activation"}
        onClose={() => setDialog(undefined)}
      />
      <DeleteDialog
        key={`delete-${dialogKey}`}
        product={product}
        open={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </Box>
  );
}

const NEEDS_CORRECT = "처리 기록이 있는 제품은 기록 정정 권한이 있어야 바꿀 수 있습니다";

/** 수정 검사. 단위는 비울 수 없고, 이력 있는 제품의 Item Code·단위를 바꾸면 사유가 필요하다(INV-72). */
const editSchema = (hasHistory: boolean, original: ProductForm) =>
  productSchema.superRefine((v, ctx) => {
    if (!v.unit) {
      ctx.addIssue({ code: "custom", path: ["unit"], message: "단위를 넣어 주세요" });
    }
    if (hasHistory && (v.itemCode !== original.itemCode || v.unit !== original.unit) && !v.reason) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "사유를 넣어 주세요" });
    }
  });

/**
 * 제품 수정 (API "제품 수정", PRODUCT_MANAGE). 바꾼 칸만 보낸다. 이력 있는 제품은 시리얼 관리를
 * 바꿀 수 없고(PRODUCT_SERIAL_LOCKED, A3), Item Code·단위는 RECORD_CORRECT가 있어야 하며 사유가 필요하다
 * (INV-72).
 */
function EditForm({ product }: { product: Product }) {
  const queryClient = useQueryClient();
  const canCorrect = useCan("RECORD_CORRECT");
  const notify = useNotice();
  const hasHistory = !!product.hasHistory;
  const edit = useEditForm({
    latest: product,
    toForm: toProductForm,
    resolver: (original) => zodResolver(editSchema(hasHistory, original)),
    queryKey: productKeys.detail(product.id!),
  });
  const { form, original } = edit;
  const { errors, isDirty } = form.formState;
  useLeaveGuard(isDirty);
  const update = useMutation({
    mutationFn: async (values: ProductForm) =>
      unwrap(
        await api.PATCH("/api/v1/product/{id}", {
          params: { path: { id: product.id! } },
          body: changedFields(original, values, hasHistory, edit.version),
        }),
      ),
    onSuccess: (saved) => {
      edit.refill(saved);
      notify({ message: `${saved.itemCode} 제품을 저장했습니다` });
      void afterProductChange(queryClient, product.id!);
    },
    onError: (error) => {
      setFieldErrors(form, error);
      // 연 사이 처리 기록이 생겨 서버가 사유를 요구했다. 다시 읽어야 사유 칸이 나타난다.
      if (error instanceof ApiError && error.fieldErrors.some((e) => e.field === "reason")) {
        void queryClient.invalidateQueries({ queryKey: productKeys.detail(product.id!) });
      }
    },
  });
  useKeepFocus(update.isPending);
  const itemCode = useWatch({ control: form.control, name: "itemCode" });
  const unit = useWatch({ control: form.control, name: "unit" });
  const corrected = [
    itemCode.trim() !== original.itemCode && "Item Code",
    unit.trim() !== original.unit && "단위",
  ].filter(Boolean);

  async function reload() {
    if (await edit.reload()) update.reset();
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="제품 정보"
      inert={update.isPending}
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => update.mutate(values), onInvalid)}
    >
      {update.isError && <WorkError error={update.error} />}
      <ProductFormFields
        form={form}
        unitRequired
        locks={
          hasHistory
            ? {
                serialManaged:
                  "처리 기록이 있는 제품은 바꿀 수 없습니다. 잘못 정했으면 제품을 새로 등록해 주세요",
                itemCode: canCorrect ? undefined : NEEDS_CORRECT,
                unit: canCorrect ? undefined : NEEDS_CORRECT,
              }
            : {}
        }
        helpers={{
          itemCode: hasHistory
            ? "바꾸면 변경 이력에 남고, 지난 처리 기록의 코드는 그대로입니다"
            : undefined,
          unit: hasHistory
            ? "바꾸면 지난 기록의 수량도 새 단위로 보입니다. 표기를 바로잡을 때만 바꿔 주세요"
            : undefined,
        }}
      />
      {hasHistory && corrected.length > 0 && (
        <TextField
          label={`${corrected.join("·")} 변경 사유`}
          required
          multiline
          {...form.register("reason")}
          error={!!errors.reason}
          helperText={errors.reason?.message ?? "변경 이력에 남습니다"}
        />
      )}
      <Box>
        <SaveButton
          page
          busy={update.isPending}
          disabled={!isDirty}
          error={update.error}
          onReload={() => void reload()}
        >
          저장
        </SaveButton>
      </Box>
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
  if (hasHistory && ("itemCode" in body || "unit" in body)) body.reason = values.reason;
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
 * 사용 중지·다시 사용 (MASTER_MANAGE). 동작과 보낼 version은 열 때 정한다(key로 새로 만든다). 성공해 상태가
 * 바뀌어도 닫히는 동안 문구가 바뀌지 않게. 남은 재고·문서·배정·대차가 있으면 서버가 막고 그 양을 알려
 * 준다(INV-71). 사용 중지한 제품은 새 거래·입고에서 고를 수 없다(INV-70).
 */
function ActivationDialog({
  product: latest,
  usage,
  open,
  onClose,
}: {
  product: Product;
  /** 요약 줄의 값. 사용 중지를 막을 것을 보내기 전에 보인다(최종 판단은 서버). */
  usage: ProductUsage;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [product] = useState(latest);
  const id = product.id!;
  const action = product.isActive ? "deactivate" : "activate";
  const notify = useNotice();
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
      notify({
        message:
          action === "deactivate"
            ? `${product.itemCode} 제품을 사용 중지했습니다`
            : `${product.itemCode} 제품을 다시 사용합니다`,
      });
      onClose();
    },
  });
  const verb = action === "deactivate" ? "사용 중지" : "다시 사용";
  const refused =
    run.error instanceof ApiError && run.error.code === "PRODUCT_IN_USE"
      ? (run.error.details as OpenUsage | undefined)
      : undefined;
  // 서버가 막기 전에 보이는 것. 서버가 막았으면 그 답을 보인다.
  const blocking = action === "deactivate" && !refused ? blockingUsage(usage) : [];

  return (
    <ConfirmDialog
      open={open}
      title={`${product.itemCode} ${verb}`}
      confirmLabel={verb}
      pending={run.isPending}
      error={refused ? undefined : run.error}
      onConfirm={() => run.mutate()}
      onClose={() => {
        onClose();
        // 오류로 끝났어도 반영됐을 수 있어 이 화면을 다시 읽는다.
        if (run.isError) void afterProductChange(queryClient, id);
      }}
    >
      {refused && (
        <Alert severity="error">
          {errorMessage(run.error)}
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {OPEN_USAGE_LABELS.filter(([key]) => (refused[key] ?? 0) > 0).map(([key, label]) => (
              <li key={key}>{`${label} ${formatQuantity(refused[key])}`}</li>
            ))}
          </Box>
        </Alert>
      )}
      {blocking.length > 0 && (
        <Alert severity="warning">
          아래가 남아 있으면 사용 중지할 수 없습니다. 먼저 정리해 주세요.
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {blocking.map((b) => (
              <li key={b.label}>{`${b.label} ${formatQuantity(b.value)}`}</li>
            ))}
          </Box>
        </Alert>
      )}
      <Typography>
        {action === "deactivate"
          ? "새 거래 품목·입고·초기 재고·대차 품목에서 이 제품을 고를 수 없게 됩니다. 지난 기록과 목록에는 그대로 보입니다. 남은 재고·진행 중인 문서·배정·대차가 없어야 합니다."
          : "새 거래·입고·대차에서 이 제품을 다시 고를 수 있습니다. 품목군이 사용 중지면 먼저 품목군을 다시 사용해야 합니다."}
      </Typography>
    </ConfirmDialog>
  );
}

/** 제품 삭제 (PRODUCT_MANAGE). 이력 있는 제품은 지울 수 없어 버튼이 없다. 연 때의 version을 보낸다(key로 새로 만든다). */
function DeleteDialog({
  product: latest,
  open,
  onClose,
}: {
  product: Product;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [product] = useState(latest);
  const leave = useLeaveDeleted(PRODUCTS_PATH);
  const release = useLeaveGuard(false);
  const notify = useNotice();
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
      notify({ message: `${product.itemCode} 제품을 삭제했습니다` });
      release();
      leave();
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`${product.itemCode} 삭제`}
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={() => {
        onClose();
        // 지워졌으면 다시 읽은 상세가 없는 제품으로 보인다.
        if (remove.isError) void afterProductChange(queryClient, product.id!);
      }}
    >
      <Typography>
        {product.productName} 제품을 지웁니다. 되돌릴 수 없고, 같은 Item Code는 다시 쓸 수 없습니다.
      </Typography>
    </ConfirmDialog>
  );
}
