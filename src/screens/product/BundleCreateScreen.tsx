import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Button, Stack } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterBundleChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import {
  bundleFieldLabel,
  BundleFormFields,
  bundleSchema,
  EMPTY_BUNDLE,
  setBundleErrors,
  toComponentsBody,
  type BundleForm,
} from "./BundleFormFields";
import { BUNDLES_PATH, bundlePath } from "./bundles";

/** S-24 구성 묶음 등록 (MASTER_MANAGE). 사용 중으로 등록하고 상세로 간다. */
export function BundleCreateScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<BundleForm>({
    resolver: zodResolver(bundleSchema),
    defaultValues: EMPTY_BUNDLE,
  });
  const release = useLeaveGuard(form.formState.isDirty);
  const notify = useNotice();
  const create = useMutation({
    mutationFn: async (values: BundleForm) =>
      unwrap(
        await api.POST("/api/v1/product/bundle", {
          body: {
            bundleCode: values.bundleCode.trim(),
            bundleName: values.bundleName.trim(),
            note: values.note.trim() || undefined,
            components: toComponentsBody(values),
          },
        }),
      ),
    onSuccess: async (bundle) => {
      await afterBundleChange(queryClient);
      notify({ message: `${bundle!.bundleCode} 구성 묶음을 등록했습니다` });
      release();
      void navigate(bundlePath(bundle!.id!), { replace: true });
    },
    onError: (error) => setBundleErrors(form, error),
  });
  useKeepFocus(create.isPending);

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader back={{ to: BUNDLES_PATH, label: "구성 묶음 목록" }} title="구성 묶음 등록" />
      <Stack
        component="form"
        noValidate
        spacing={2}
        aria-label="구성 묶음 등록"
        // 보내는 사이 줄을 빼면 서버가 짚은 줄 번호가 다른 줄을 가리킨다.
        inert={create.isPending}
        onKeyDown={preventEnterSubmit}
        onSubmit={form.handleSubmit((values) => create.mutate(values), onInvalid)}
      >
        {create.isError && <WorkError error={create.error} fieldLabel={bundleFieldLabel} />}
        <BundleFormFields form={form} />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <SubmitButton page busy={create.isPending}>
            등록
          </SubmitButton>
          <Button component={Link} to={BUNDLES_PATH}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
