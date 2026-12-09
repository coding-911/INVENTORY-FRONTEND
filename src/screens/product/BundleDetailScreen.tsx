import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, Chip, Stack, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterBundleChange, afterBundleDelete, bundleKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { StatusChip } from "../common/DetailList";
import { setFieldErrors } from "../common/forms";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import {
  BundleFormFields,
  bundleSchema,
  toBundleForm,
  toComponentsBody,
  type BundleForm,
} from "./BundleFormFields";
import { BUNDLES_PATH, useBundle, type Bundle } from "./bundles";

type UpdateBody = components["schemas"]["BundleUpdateRequest"];

/**
 * S-24 구성 묶음 상세. 누구나 구성품을 펼쳐 보고, MASTER_MANAGE는 고치고 사용 중지·다시 사용하고 지운다.
 * 납품에 쓴 묶음(hasHistory)은 지울 수 없어 사용 중지한다. 구성을 바꿔도 지난 납품은 그대로다(#90).
 */
export function BundleDetailScreen() {
  const { id = "" } = useParams();
  const bundle = useBundle(id);
  return (
    <QueryState
      query={bundle}
      notFound="없거나 삭제된 구성 묶음입니다."
      back={{ to: BUNDLES_PATH, label: "구성 묶음 목록" }}
    >
      {(data) => <BundleDetail bundle={data} />}
    </QueryState>
  );
}

function BundleDetail({ bundle }: { bundle: Bundle }) {
  const canManage = useCan("MASTER_MANAGE");
  const [dialog, setDialog] = useState<"activation" | "delete">();
  const [activationKey, setActivationKey] = useState(0);
  const verb = bundle.isActive ? "사용 중지" : "다시 사용";
  return (
    <Box>
      <PageHeader
        back={{ to: BUNDLES_PATH, label: "구성 묶음 목록" }}
        title={bundle.bundleCode}
        status={
          <>
            <StatusChip
              label={bundle.isActive ? "사용" : "사용 중지"}
              tone={bundle.isActive ? "positive" : "neutral"}
            />
            {bundle.hasHistory && <Chip label="납품 기록 있음" />}
          </>
        }
        meta={
          canManage && bundle.hasHistory
            ? "납품에 쓴 묶음은 지울 수 없습니다. 더 쓰지 않으면 사용 중지하세요. 구성을 바꿔도 지난 납품은 그대로입니다."
            : undefined
        }
        actions={
          <Can need="MASTER_MANAGE">
            <Button
              variant="outlined"
              aria-label={`${bundle.bundleCode} ${verb}`}
              onClick={() => {
                setActivationKey((k) => k + 1);
                setDialog("activation");
              }}
            >
              {verb}
            </Button>
            {!bundle.hasHistory && (
              <Button
                color="error"
                variant="outlined"
                aria-label={`${bundle.bundleCode} 삭제`}
                onClick={() => setDialog("delete")}
              >
                삭제
              </Button>
            )}
          </Can>
        }
      />
      <Box sx={{ maxWidth: 720 }}>
        <EditForm bundle={bundle} />
      </Box>
      <ActivationDialog
        key={activationKey}
        bundle={bundle}
        open={dialog === "activation"}
        onClose={() => setDialog(undefined)}
      />
      <DeleteDialog
        bundle={bundle}
        open={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </Box>
  );
}

/** 바꾼 칸만 보낸다. 구성품은 하나라도 바뀌면 통째로 보낸다(API "구성 묶음 수정"). */
function EditForm({ bundle }: { bundle: Bundle }) {
  const queryClient = useQueryClient();
  const canManage = useCan("MASTER_MANAGE");
  const original = useMemo(() => toBundleForm(bundle), [bundle]);
  const form = useForm<BundleForm>({ resolver: zodResolver(bundleSchema), values: original });
  const update = useMutation({
    mutationFn: async (values: BundleForm) => {
      const body: UpdateBody = { version: bundle.version! };
      if (values.bundleCode.trim() !== original.bundleCode)
        body.bundleCode = values.bundleCode.trim();
      if (values.bundleName.trim() !== original.bundleName)
        body.bundleName = values.bundleName.trim();
      if (values.note.trim() !== original.note) body.note = values.note.trim();
      const next = toComponentsBody(values);
      if (JSON.stringify(next) !== JSON.stringify(toComponentsBody(original)))
        body.components = next;
      return unwrap(
        await api.PATCH("/api/v1/product/bundle/{id}", {
          params: { path: { id: bundle.id! } },
          body,
        }),
      );
    },
    onSuccess: async () => {
      await afterBundleChange(queryClient, bundle.id!);
    },
    onError: (error) => setFieldErrors(form, error),
  });
  const conflict = update.error instanceof ApiError && update.error.code === "VERSION_CONFLICT";
  const { isDirty } = form.formState;

  async function reload() {
    update.reset();
    await queryClient.invalidateQueries({ queryKey: bundleKeys.detail(bundle.id!) });
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="구성 묶음 정보"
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
      <BundleFormFields form={form} readOnly={!canManage} />
      {canManage && (
        <Box>
          <Button type="submit" variant="contained" disabled={update.isPending || !isDirty}>
            저장
          </Button>
        </Box>
      )}
    </Stack>
  );
}

/** 사용 중지·다시 사용. 동작은 열 때 정한다(key로 새로 만든다). 사용 중지한 묶음은 세트 출고에서 고를 수 없다. */
function ActivationDialog({
  bundle,
  open,
  onClose,
}: {
  bundle: Bundle;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [active] = useState(!bundle.isActive);
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/product/bundle/{id}", {
          params: { path: { id: bundle.id! } },
          body: { version: bundle.version!, isActive: active },
        }),
      ),
    onSuccess: async () => {
      await afterBundleChange(queryClient, bundle.id!);
      onClose();
    },
  });
  const verb = active ? "다시 사용" : "사용 중지";
  return (
    <ConfirmDialog
      open={open}
      title={`${bundle.bundleCode} ${verb}`}
      confirmLabel={verb}
      pending={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
      onClose={onClose}
    >
      <Typography>
        {active
          ? "세트 출고에서 이 묶음을 다시 고를 수 있습니다."
          : "세트 출고에서 이 묶음을 고를 수 없게 됩니다. 지난 납품에는 그대로 보입니다."}
      </Typography>
    </ConfirmDialog>
  );
}

/** 구성 묶음 삭제. 납품에 쓴 묶음은 버튼이 없다(서버도 BUNDLE_HAS_HISTORY로 막는다). */
function DeleteDialog({
  bundle,
  open,
  onClose,
}: {
  bundle: Bundle;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/product/bundle/{id}", {
          params: { path: { id: bundle.id! } },
          body: { version: bundle.version! },
        }),
      ),
    onSuccess: async () => {
      await afterBundleDelete(queryClient, bundle.id!);
      void navigate(BUNDLES_PATH, { replace: true });
    },
  });
  return (
    <ConfirmDialog
      open={open}
      title={`${bundle.bundleCode} 삭제`}
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    >
      <Typography>
        {bundle.bundleName} 묶음을 지웁니다. 되돌릴 수 없고, 같은 묶음 코드는 다시 쓸 수 없습니다.
      </Typography>
    </ConfirmDialog>
  );
}
