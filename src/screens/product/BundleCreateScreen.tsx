import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, Stack } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterBundleChange } from "../../api/invalidation";
import { setFieldErrors } from "../common/forms";
import { PageHeader } from "../common/PageHeader";
import {
  BundleFormFields,
  bundleSchema,
  EMPTY_BUNDLE,
  toComponentsBody,
  type BundleForm,
} from "./BundleFormFields";
import { BUNDLES_PATH, bundlePath } from "./bundles";

/** S-24 구성 묶음 만들기 (MASTER_MANAGE). 사용 중으로 만들고 상세로 간다. */
export function BundleCreateScreen() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<BundleForm>({
    resolver: zodResolver(bundleSchema),
    defaultValues: EMPTY_BUNDLE,
  });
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
      void navigate(bundlePath(bundle!.id!), { replace: true });
    },
    onError: (error) => setFieldErrors(form, error),
  });

  return (
    <Box sx={{ maxWidth: 720 }}>
      <PageHeader back={{ to: BUNDLES_PATH, label: "구성 묶음 목록" }} title="구성 묶음 만들기" />
      <Stack
        component="form"
        noValidate
        spacing={2}
        aria-label="구성 묶음 만들기"
        onSubmit={form.handleSubmit((values) => create.mutate(values))}
      >
        {create.isError && <Alert severity="error">{errorMessage(create.error)}</Alert>}
        <BundleFormFields form={form} />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" disabled={create.isPending}>
            만들기
          </Button>
          <Button component={Link} to={BUNDLES_PATH}>
            취소
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
