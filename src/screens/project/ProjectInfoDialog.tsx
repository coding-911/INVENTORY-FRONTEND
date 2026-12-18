import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProjectChange, projectKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { dialogClose } from "../common/dialog";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SaveButton, WorkError } from "../common/work";
import {
  ProjectFields,
  projectSchema,
  setProjectFieldErrors,
  type ProjectForm,
} from "./ProjectCreateDialog";
import type { Project } from "./projects";

type UpdateBody = components["schemas"]["ProjectUpdateRequest"];

function toForm(project: Project): ProjectForm {
  return {
    projectName: project.projectName ?? "",
    customer: project.customer ?? null,
    note: project.note ?? "",
  };
}

/** 고객사가 있던 프로젝트는 고객사를 비울 수 없다(서버가 null을 "안 바꿈"으로 본다). 저장 전에 칸 오류로 막는다. */
const keepCustomerSchema = projectSchema.refine((values) => !!values.customer, {
  path: ["customer"],
  message: "고객사는 비울 수 없습니다. 다른 고객사를 고르세요",
});

/**
 * 바꾼 칸만 담은 요청 본문. 비운 메모는 빈 문자열로 보내 서버가 비운다(API 명세서 1.9). 고객사는 고를
 * 수만 있고 비울 수 없다(keepCustomerSchema).
 */
function changedFields(original: ProjectForm, values: ProjectForm, version: number): UpdateBody {
  const body: UpdateBody = { version };
  if (values.projectName.trim() !== original.projectName) body.projectName = values.projectName;
  if (values.note !== original.note) body.note = values.note;
  if (values.customer?.id && values.customer.id !== original.customer?.id) {
    body.customerId = values.customer.id;
  }
  return body;
}

/**
 * S-31 프로젝트 정보 수정 (DOCUMENT_MANAGE, U5-2). 이름·고객사·메모를 고친다. 연 때의 내용과 비교해 바꾼 칸만 보내고 연 때의
 * version을 보낸다. 열린 동안 다른 사람이 고친 것을 다시 읽어 와도 넣던 값은 그대로 두어, 저장할 때 버전 충돌로 알게 한다.
 * "최신 내용 다시 보기"는 닫고 다시 읽는다(다시 열면 새 내용). 화면이 열 때마다 새로 그린다(key).
 */
export function ProjectInfoDialog({
  open,
  project: latest,
  onClose,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 연 때의 프로젝트. 마운트 때가 연 때다.
  const [project] = useState(latest);
  const [original] = useState(() => toForm(project));
  const customerRequired = !!original.customer;
  const form = useForm<ProjectForm>({
    resolver: zodResolver(customerRequired ? keepCustomerSchema : projectSchema),
    defaultValues: original,
  });
  const { isDirty } = form.formState;
  const save = useMutation({
    mutationFn: async (values: ProjectForm) =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: changedFields(original, values, project.version!),
        }),
      ),
    onSuccess: (saved) => {
      // 다시 읽기를 기다리지 않고 저장한 내용과 version을 화면에 넣는다(바로 상태를 바꿔도 새 version을 보낸다).
      if (saved) queryClient.setQueryData(projectKeys.detail(project.id!), saved);
      form.reset(saved ? toForm(saved) : form.getValues());
      notify({ message: `${saved?.projectName ?? project.projectName} 프로젝트를 저장했습니다` });
      void afterProjectChange(queryClient, project.id!);
      onClose();
    },
    onError: (error) => setProjectFieldErrors(form, error),
  });
  useLeaveGuard(open && isDirty && !save.isSuccess);

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있다. 버전 충돌이면 이것이 최신 내용을 읽는다.
    if (save.isError) void afterProjectChange(queryClient, project.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: isDirty, pending: save.isPending })}
      aria-labelledby="project-info-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="project-info-title">프로젝트 정보 수정</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="project-info"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          aria-label="프로젝트 정보"
          onKeyDown={preventEnterSubmit}
          onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
        >
          {save.isError && <WorkError error={save.error} />}
          <ProjectFields form={form} customerRequired={customerRequired} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SaveButton
          form="project-info"
          busy={save.isPending}
          disabled={!isDirty}
          error={save.error}
          onReload={close}
        >
          저장
        </SaveButton>
      </DialogActions>
    </Dialog>
  );
}
