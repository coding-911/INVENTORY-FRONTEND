import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterBundleChange, afterBundleDelete, bundleKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { useLeaveDeleted } from "../common/trail";
import { StatusChip } from "../common/DetailList";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useEditForm, useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SaveButton, WorkError } from "../common/work";
import {
  bundleFieldLabel,
  BundleFormFields,
  BundleInfo,
  bundleSchema,
  setBundleErrors,
  toBundleForm,
  toComponentsBody,
  type BundleForm,
} from "./BundleFormFields";
import { BUNDLES_PATH, useBundle, type Bundle } from "./bundles";
import { Tag } from "../common/Tag";

type UpdateBody = components["schemas"]["BundleUpdateRequest"];

/**
 * S-24 구성 묶음 상세. 누구나 구성품을 펼쳐 보고(권한이 없으면 정보 격자와 읽기 전용 표, MS7), MASTER_MANAGE는 고치고
 * 사용 중지·다시 사용하고 지운다.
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
  const [dialogKey, setDialogKey] = useState(0);
  const verb = bundle.isActive ? "사용 중지" : "다시 사용";

  function start(next: "activation" | "delete") {
    setDialogKey((k) => k + 1);
    setDialog(next);
  }

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        back={{ to: BUNDLES_PATH, label: "구성 묶음 목록" }}
        title={bundle.bundleCode}
        status={
          <>
            <StatusChip
              label={bundle.isActive ? "사용" : "사용 중지"}
              tone={bundle.isActive ? "positive" : "neutral"}
            />
            {bundle.hasHistory && <Tag label="납품 기록 있음" />}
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
              onClick={() => start("activation")}
            >
              {verb}
            </Button>
            {!bundle.hasHistory && (
              <Button
                color="error"
                variant="outlined"
                aria-label={`${bundle.bundleCode} 삭제`}
                onClick={() => start("delete")}
              >
                삭제
              </Button>
            )}
          </Can>
        }
      />
      {canManage ? <EditForm key={bundle.id} bundle={bundle} /> : <BundleInfo bundle={bundle} />}
      <ActivationDialog
        key={`activation-${dialogKey}`}
        bundle={bundle}
        open={dialog === "activation"}
        onClose={() => setDialog(undefined)}
      />
      <DeleteDialog
        key={`delete-${dialogKey}`}
        bundle={bundle}
        open={dialog === "delete"}
        onClose={() => setDialog(undefined)}
      />
    </Box>
  );
}

/** 바꾼 칸만 보낸다. 구성품은 하나라도 바뀌면 통째로 보낸다(API "구성 묶음 수정", MASTER_MANAGE). */
function EditForm({ bundle }: { bundle: Bundle }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const edit = useEditForm({
    latest: bundle,
    toForm: toBundleForm,
    resolver: () => zodResolver(bundleSchema),
    queryKey: bundleKeys.detail(bundle.id!),
  });
  const { form, original } = edit;
  const { isDirty } = form.formState;
  useLeaveGuard(isDirty);
  const update = useMutation({
    mutationFn: async (values: BundleForm) => {
      const body: UpdateBody = { version: edit.version };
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
    onSuccess: (saved) => {
      edit.refill(saved);
      notify({ message: `${saved.bundleCode} 구성 묶음을 저장했습니다` });
      void afterBundleChange(queryClient, bundle.id!);
    },
    onError: (error) => setBundleErrors(form, error),
  });
  useKeepFocus(update.isPending);

  async function reload() {
    if (await edit.reload()) update.reset();
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="구성 묶음 정보"
      inert={update.isPending}
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => update.mutate(values), onInvalid)}
    >
      {update.isError && <WorkError error={update.error} fieldLabel={bundleFieldLabel} />}
      <BundleFormFields form={form} />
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

/**
 * 사용 중지·다시 사용. 동작과 보낼 version은 열 때 정한다(key로 새로 만든다). 사용 중지한 묶음은 세트 출고에서 고를
 * 수 없다.
 */
function ActivationDialog({
  bundle: latest,
  open,
  onClose,
}: {
  bundle: Bundle;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [bundle] = useState(latest);
  const active = !bundle.isActive;
  const notify = useNotice();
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
      notify({
        message: active
          ? `${bundle.bundleCode} 구성 묶음을 다시 사용합니다`
          : `${bundle.bundleCode} 구성 묶음을 사용 중지했습니다`,
      });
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
      onClose={() => {
        onClose();
        // 오류로 끝났어도 반영됐을 수 있어 이 화면을 다시 읽는다.
        if (run.isError) void afterBundleChange(queryClient, bundle.id!);
      }}
    >
      <Typography>
        {active
          ? "세트 출고에서 이 묶음을 다시 고를 수 있습니다."
          : "세트 출고에서 이 묶음을 고를 수 없게 됩니다. 지난 납품에는 그대로 보입니다."}
      </Typography>
    </ConfirmDialog>
  );
}

/**
 * 구성 묶음 삭제. 납품에 쓴 묶음은 버튼이 없다(서버도 BUNDLE_HAS_HISTORY로 막는다). 연 때의 version을 보낸다(key로
 * 새로 만든다).
 */
function DeleteDialog({
  bundle: latest,
  open,
  onClose,
}: {
  bundle: Bundle;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [bundle] = useState(latest);
  const leave = useLeaveDeleted(BUNDLES_PATH);
  const release = useLeaveGuard(false);
  const notify = useNotice();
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
      notify({ message: `${bundle.bundleCode} 구성 묶음을 삭제했습니다` });
      release();
      leave();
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
      onClose={() => {
        onClose();
        // 지워졌으면 다시 읽은 상세가 없는 묶음으로 보인다.
        if (remove.isError) void afterBundleChange(queryClient, bundle.id!);
      }}
    >
      <Typography>
        {bundle.bundleName} 묶음을 지웁니다. 되돌릴 수 없고, 같은 묶음 코드는 다시 쓸 수 없습니다.
      </Typography>
    </ConfirmDialog>
  );
}
