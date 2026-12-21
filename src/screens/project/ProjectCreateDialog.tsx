import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProjectCreate } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { setFieldErrors } from "../common/forms";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SubmitButton, WorkError } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { dialogClose } from "../common/dialog";

export const projectSchema = z.object({
  projectName: z
    .string()
    .trim()
    .min(1, "프로젝트명을 넣어 주세요")
    .max(200, "200자까지 넣을 수 있습니다"),
  customer: z.custom<PartnerChoice | null>(),
  note: z.string(),
});
export type ProjectForm = z.infer<typeof projectSchema>;

/** 서버 칸별 오류를 폼에 붙인다. 서버 칸 customerId는 폼 칸 customer다. */
export function setProjectFieldErrors(form: UseFormReturn<ProjectForm>, error: unknown) {
  setFieldErrors(form, error, { customerId: "customer" });
}

const EMPTY: ProjectForm = { projectName: "", customer: null, note: "" };

/**
 * 프로젝트 이름·고객사·메모 칸. 만들기와 상세(S-31)가 같이 쓴다. 고객사는 없어도 되지만, 고객사가 있던 프로젝트를 고칠 때는
 * 비울 수 없어 필수로 보인다(customerRequired).
 */
export function ProjectFields({
  form,
  readOnly = false,
  customerRequired = false,
}: {
  form: UseFormReturn<ProjectForm>;
  readOnly?: boolean;
  customerRequired?: boolean;
}) {
  const { errors } = form.formState;
  return (
    <>
      <TextField
        label="프로젝트명"
        required={!readOnly}
        {...form.register("projectName")}
        error={!!errors.projectName}
        helperText={errors.projectName?.message}
        slotProps={{ htmlInput: { readOnly } }}
      />
      <Controller
        control={form.control}
        name="customer"
        render={({ field }) => (
          <PartnerPicker
            label="고객사"
            preferRole="CUSTOMER"
            value={field.value}
            onChange={field.onChange}
            disabled={readOnly}
            required={customerRequired && !readOnly}
            error={!!errors.customer}
            helperText={errors.customer?.message}
          />
        )}
      />
      <TextField
        label="메모"
        multiline
        minRows={2}
        {...form.register("note")}
        error={!!errors.note}
        helperText={errors.note?.message}
        slotProps={{ htmlInput: { readOnly } }}
      />
    </>
  );
}

/** S-30 프로젝트 만들기 (DOCUMENT_MANAGE). 코드(P-연도-일련번호)는 서버가 붙인다. */
export function ProjectCreateDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const form = useForm<ProjectForm>({ resolver: zodResolver(projectSchema), defaultValues: EMPTY });
  const create = useMutation({
    mutationFn: async ({ projectName, customer, note }: ProjectForm) =>
      unwrap(
        await api.POST("/api/v1/project", {
          body: { projectName, customerId: customer?.id, note: note || undefined },
        }),
      ),
    onSuccess: async (project) => {
      await afterProjectCreate(queryClient);
      close();
      notify({ message: `${project?.projectName ?? ""} 프로젝트를 만들었습니다`.trim() });
      if (project?.id) onCreated(project.id);
    },
    onError: (error) => setProjectFieldErrors(form, error),
  });

  function close() {
    // 오류로 끝났어도 만들어졌을 수 있다. 뒤의 목록에서 확인할 수 있게 다시 읽는다.
    if (create.isError) void afterProjectCreate(queryClient);
    form.reset(EMPTY);
    create.reset();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: form.formState.isDirty, pending: create.isPending })}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>프로젝트 만들기</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="project-create"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label="프로젝트 만들기"
          onKeyDown={preventEnterSubmit}
          onSubmit={form.handleSubmit((values) => create.mutate(values), onInvalid)}
        >
          {create.isError && <WorkError error={create.error} />}
          <ProjectFields form={form} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={create.isPending}>
          취소
        </Button>
        <SubmitButton form="project-create" busy={create.isPending}>
          만들기
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}
