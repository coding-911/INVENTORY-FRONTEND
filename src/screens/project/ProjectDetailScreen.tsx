import { zodResolver } from "@hookform/resolvers/zod";
import {
  Box,
  Button,
  Chip,
  Divider,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProjectChange, afterProjectDelete, projectKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { DELIVERIES_PATH } from "../delivery/deliveries";
import { LOANS_PATH } from "../loan/loans";
import { ProjectAllocations } from "../allocation/ProjectAllocations";
import { ExtraCostSection } from "../cost/ExtraCostSection";
import { ProjectMarginSection } from "../cost/ProjectMarginSection";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime } from "../common/lists";
import { ListRow } from "../common/ListTable";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { readLatest, useEditForm, useKeepFocus } from "../common/useEditForm";
import { preventEnterSubmit, SaveButton, WorkError } from "../common/work";
import {
  ProjectFields,
  projectSchema,
  setProjectFieldErrors,
  type ProjectForm,
} from "./ProjectCreateDialog";
import {
  comparisonPath,
  documentStatusLabel,
  documentStatusTone,
  PROJECT_STATUSES,
  projectStatusLabel,
  PROJECTS_PATH,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useProject,
  type Project,
  type ProjectStatus,
  projectStatusTone,
} from "./projects";
import { StatusChip } from "../common/DetailList";
import { useForgetRecent } from "../common/trail";

type UpdateBody = components["schemas"]["ProjectUpdateRequest"];

/**
 * S-31 프로젝트 상세. 누구나 보고, DOCUMENT_MANAGE는 이름·고객사·메모·상태를 고치고 지운다. 스탁이 아니면
 * 활성 배정을 보여 준다. COST_VIEW는 금액·마진(스탁 제외)과 부대비용(S-36)을 본다.
 */
export function ProjectDetailScreen() {
  const { id = "" } = useParams();
  const project = useProject(id);
  return (
    <QueryState
      query={project}
      notFound="없거나 삭제된 프로젝트입니다."
      back={{ to: PROJECTS_PATH, label: "프로젝트 목록" }}
    >
      {(data) => <ProjectDetail key={data.id} project={data} />}
    </QueryState>
  );
}

function ProjectDetail({ project }: { project: Project }) {
  const [deleting, setDeleting] = useState({ open: false, key: 0 });
  return (
    <Box sx={{ maxWidth: 960 }}>
      <PageHeader
        back={{ to: PROJECTS_PATH, label: "프로젝트 목록" }}
        title={project.projectName ?? ""}
        status={
          <>
            <StatusChip
              label={projectStatusLabel(project.status)}
              tone={projectStatusTone(project.status)}
            />
            {project.isStock && <Chip label="스탁" />}
          </>
        }
        meta={`${project.projectCode} · 만든 때 ${formatDateTime(project.createdAt)} · 마지막 수정 ${formatDateTime(project.updatedAt)}`}
        actions={
          !project.isStock && (
            <Can need="DOCUMENT_MANAGE">
              <Button
                color="error"
                variant="outlined"
                aria-label={`${project.projectName} 삭제`}
                onClick={() => setDeleting((d) => ({ open: true, key: d.key + 1 }))}
              >
                삭제
              </Button>
            </Can>
          )
        }
      />
      <Box sx={{ maxWidth: 720 }}>
        <EditForm project={project} />
      </Box>
      <Can need="DOCUMENT_MANAGE">
        {!project.isStock && (
          <>
            <Divider sx={{ my: 4 }} />
            <StatusSection project={project} />
          </>
        )}
      </Can>
      <Divider sx={{ my: 4 }} />
      <DocumentsSection project={project} />
      {!project.isStock && (
        <>
          <Divider sx={{ my: 4 }} />
          <ProjectAllocations project={project} />
        </>
      )}
      <Can need="COST_VIEW">
        {!project.isStock && (
          <>
            <Divider sx={{ my: 4 }} />
            <ProjectMarginSection project={project} />
          </>
        )}
        <Divider sx={{ my: 4 }} />
        <ExtraCostSection project={project} />
      </Can>
      <DeleteDialog
        key={deleting.key}
        project={project}
        open={deleting.open}
        onClose={() => setDeleting((d) => ({ ...d, open: false }))}
      />
    </Box>
  );
}

function toForm(project: Project): ProjectForm {
  return {
    projectName: project.projectName ?? "",
    customer: project.customer ?? null,
    note: project.note ?? "",
  };
}

/** 이름·고객사·메모 수정. 바꾼 칸만 보낸다. DOCUMENT_MANAGE가 없으면 보기만 한다. */
function EditForm({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const canManage = useCan("DOCUMENT_MANAGE");
  const edit = useEditForm({
    latest: project,
    toForm,
    resolver: () => zodResolver(projectSchema),
    queryKey: projectKeys.detail(project.id!),
  });
  const { form, original } = edit;
  const update = useMutation({
    mutationFn: async (values: ProjectForm) =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: changedFields(original, values, edit.version),
        }),
      ),
    onSuccess: (saved) => {
      edit.refill(saved);
      notify({ message: `${saved?.projectName ?? project.projectName} 프로젝트를 저장했습니다` });
      void afterProjectChange(queryClient, project.id!);
    },
    onError: (error) => setProjectFieldErrors(form, error),
  });
  useKeepFocus(update.isPending);
  const { isDirty } = form.formState;
  useLeaveGuard(isDirty);

  async function reload() {
    if (await edit.reload()) update.reset();
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="프로젝트 정보"
      inert={update.isPending}
      onKeyDown={preventEnterSubmit}
      onSubmit={form.handleSubmit((values) => update.mutate(values), onInvalid)}
    >
      {update.isError && <WorkError error={update.error} />}
      <ProjectFields form={form} readOnly={!canManage} />
      {canManage && (
        <SaveButton
          busy={update.isPending}
          disabled={!isDirty}
          error={update.error}
          onReload={() => void reload()}
        >
          저장
        </SaveButton>
      )}
    </Stack>
  );
}

/**
 * 바꾼 칸만 담은 요청 본문. 비운 메모는 빈 문자열로 보내 서버가 비운다(API 명세서 1.9). 고객사는 고를
 * 수만 있고 비울 수 없다(서버가 null을 "안 바꿈"으로 본다).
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

/** 연결된 거래 문서(삭제된 문서 제외). 새 문서는 이 프로젝트를 고른 채 만들기 화면으로 간다. */
function DocumentsSection({ project }: { project: Project }) {
  const documents = project.documents ?? [];
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          거래 문서
        </Typography>
        <Button
          component={Link}
          to={comparisonPath(project.id!)}
          aria-label={`${project.projectName} 매입·매출 비교`}
        >
          매입·매출 비교
        </Button>
        <Button
          component={Link}
          to={`${LOANS_PATH}?projectId=${project.id}`}
          aria-label={`${project.projectName} 대차`}
        >
          대차
        </Button>
        {!project.isStock && (
          <Button
            component={Link}
            to={`${DELIVERIES_PATH}?projectId=${project.id}`}
            aria-label={`${project.projectName} 납품 현황`}
          >
            납품 현황
          </Button>
        )}
        <Can need="DOCUMENT_MANAGE">
          {project.status === "ACTIVE" && (
            <Button
              component={Link}
              to={`${TRADE_DOCUMENT_NEW_PATH}?projectId=${project.id}`}
              aria-label={`${project.projectName} 거래 문서 만들기`}
            >
              거래 문서 만들기
            </Button>
          )}
        </Can>
      </Stack>
      <TableContainer>
        <Table size="small" aria-label="거래 문서" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>문서번호</TableCell>
              <TableCell>상태</TableCell>
              <TableCell>구분</TableCell>
              <TableCell>거래처</TableCell>
              <TableCell>문서일</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.map((doc) => (
              <ListRow key={doc.id} to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                <TableCell>
                  <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                    {doc.documentNo || "(번호 없음)"}
                  </Link>
                </TableCell>
                <TableCell>
                  <StatusChip
                    label={documentStatusLabel(doc.status)}
                    tone={documentStatusTone(doc.status)}
                  />
                </TableCell>
                <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
                <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
                <TableCell>{doc.documentDate}</TableCell>
              </ListRow>
            ))}
            {documents.length === 0 && (
              <TableRow>
                <TableCell colSpan={5}>거래 문서가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}

const STATUS_HELP: Record<ProjectStatus, string> = {
  ACTIVE: "진행 중인 프로젝트에만 거래 문서를 넣을 수 있습니다.",
  COMPLETED: "모든 문서가 완료·취소됐을 때 완료할 수 있습니다.",
  CANCELLED: "모든 문서가 취소됐을 때 취소할 수 있습니다.",
};

/**
 * 상태 바꾸기 (DOCUMENT_MANAGE). 문서 조건이 안 맞으면 서버가 이유와 함께 막는다(INV-66). 스탁은 바꿀 수 없다. 고른 사이
 * 다른 사람이 상태를 바꿨으면 고를 때의 version을 보내 버전 충돌로 알게 한다. 이름 수정처럼 상태가 그대로인 변경은 따라간다.
 */
function StatusSection({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  /** 고른 상태와 고를 때의 프로젝트. */
  const [choice, setChoice] = useState<{ status: ProjectStatus; from: Project }>();
  const next = choice?.status ?? project.status ?? "ACTIVE";
  const base = choice && choice.from.status !== project.status ? choice.from : project;
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: { version: base.version!, status: next },
        }),
      ),
    onSuccess: async (saved) => {
      // 다시 읽기를 기다리는 사이 이름을 저장해도 옛 version을 보내 충돌로 나오지 않게 한다.
      if (saved) queryClient.setQueryData(projectKeys.detail(project.id!), saved);
      setChoice(undefined);
      notify({ message: `${project.projectName} 프로젝트의 상태를 바꿨습니다` });
      await afterProjectChange(queryClient, project.id!);
    },
  });

  async function reload() {
    const fresh = await readLatest<Project>(queryClient, projectKeys.detail(project.id!));
    if (!fresh) return;
    run.reset();
    // 다른 사람이 상태를 바꿨으면 고른 것을 버리고 지금 상태를 보인다.
    setChoice((c) => (c?.from.status === fresh.status ? c : undefined));
  }

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        상태
      </Typography>
      {run.isError && <WorkError error={run.error} />}
      <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
        <TextField
          select
          size="small"
          label="상태"
          value={next}
          onChange={(e) => {
            const status = e.target.value as ProjectStatus;
            setChoice(status === project.status ? undefined : { status, from: project });
          }}
          disabled={run.isPending}
          sx={{ minWidth: 160 }}
        >
          {PROJECT_STATUSES.map((s) => (
            <MenuItem key={s.value} value={s.value}>
              {s.label}
            </MenuItem>
          ))}
        </TextField>
        <SaveButton
          type="button"
          variant="outlined"
          busy={run.isPending}
          disabled={next === project.status}
          error={run.error}
          onReload={() => void reload()}
          onClick={() => run.mutate()}
        >
          상태 바꾸기
        </SaveButton>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {STATUS_HELP[next]}
      </Typography>
    </Stack>
  );
}

/**
 * 프로젝트 삭제 (DOCUMENT_MANAGE). 문서가 하나라도 있으면(삭제된 문서 포함) 서버가 막는다. 연 때의 version을 보낸다(key로
 * 새로 만든다).
 */
function DeleteDialog({
  project: latest,
  open,
  onClose,
}: {
  project: Project;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  // 고치던 이름·메모는 프로젝트와 함께 지운다. 묻지 않고 목록으로 간다.
  const forget = useForgetRecent();
  const release = useLeaveGuard(false);
  const [project] = useState(latest);
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: { version: project.version! },
        }),
      ),
    onSuccess: async () => {
      await afterProjectDelete(queryClient, project.id!);
      forget(`${PROJECTS_PATH}/${project.id}`);
      notify({ message: `${project.projectName} 프로젝트를 삭제했습니다` });
      release();
      void navigate(PROJECTS_PATH, { replace: true });
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`${project.projectName} 삭제`}
      confirmLabel="삭제"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onConfirm={() => remove.mutate()}
      onClose={() => {
        onClose();
        // 지워졌으면 다시 읽은 상세가 없는 프로젝트로 보인다.
        if (remove.isError) void afterProjectChange(queryClient, project.id!);
      }}
    >
      <Typography>
        프로젝트를 지웁니다. 되돌릴 수 없습니다. 거래 문서가 있는 프로젝트(삭제된 문서 포함)는 지울
        수 없으니 진행하지 않으면 취소 상태로 바꾸세요.
      </Typography>
    </ConfirmDialog>
  );
}
