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
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterProjectChange, afterProjectDelete, projectKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { Can, useCan } from "../../auth/can";
import { ProjectAllocations } from "../allocation/ProjectAllocations";
import { formatDateTime } from "../common/lists";
import {
  ProjectFields,
  projectSchema,
  setProjectFieldErrors,
  type ProjectForm,
} from "./ProjectCreateDialog";
import {
  comparisonPath,
  documentStatusLabel,
  PROJECT_STATUSES,
  projectStatusLabel,
  PROJECTS_PATH,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useProject,
  type Project,
  type ProjectStatus,
} from "./projects";

type UpdateBody = components["schemas"]["ProjectUpdateRequest"];

/**
 * S-31 프로젝트 상세. 누구나 보고, DOCUMENT_MANAGE는 이름·고객사·메모·상태를 고치고 지운다. 스탁이 아니면
 * 활성 배정을 보여 준다. 납품 진행과 금액·마진은 그 묶음에서 더한다.
 */
export function ProjectDetailScreen() {
  const { id = "" } = useParams();
  const project = useProject(id);

  if (project.isPending) {
    return <CircularProgress />;
  }
  if (project.isError) {
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">
          {project.error instanceof ApiError && project.error.status === 404
            ? "없거나 삭제된 프로젝트입니다."
            : errorMessage(project.error)}
        </Alert>
        <Button component={Link} to={PROJECTS_PATH}>
          프로젝트 목록
        </Button>
      </Stack>
    );
  }
  return <ProjectDetail project={project.data} />;
}

function ProjectDetail({ project }: { project: Project }) {
  return (
    <Box sx={{ maxWidth: 960 }}>
      <Button component={Link} to={PROJECTS_PATH} sx={{ mb: 1 }}>
        ← 프로젝트 목록
      </Button>
      <Typography variant="h5" component="h1">
        {project.projectName}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ my: 1, alignItems: "center" }}>
        <Typography>{project.projectCode}</Typography>
        <Chip
          size="small"
          label={projectStatusLabel(project.status)}
          color={project.status === "ACTIVE" ? "primary" : "default"}
        />
        {project.isStock && <Chip size="small" label="스탁" />}
        <Typography variant="body2" color="text.secondary">
          만듦 {formatDateTime(project.createdAt)} · 마지막 수정 {formatDateTime(project.updatedAt)}
        </Typography>
      </Stack>
      <Box sx={{ maxWidth: 720 }}>
        <EditForm project={project} />
      </Box>
      <Divider sx={{ my: 4 }} />
      <DocumentsSection project={project} />
      {!project.isStock && (
        <>
          <Divider sx={{ my: 4 }} />
          <ProjectAllocations project={project} />
        </>
      )}
      <Can need="DOCUMENT_MANAGE">
        {!project.isStock && (
          <>
            <Divider sx={{ my: 4 }} />
            <StatusSection project={project} />
            <Divider sx={{ my: 4 }} />
            <DeleteSection project={project} />
          </>
        )}
      </Can>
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
  const canManage = useCan("DOCUMENT_MANAGE");
  const original = useMemo(() => toForm(project), [project]);
  const form = useForm<ProjectForm>({ resolver: zodResolver(projectSchema), values: original });
  const update = useMutation({
    mutationFn: async (values: ProjectForm) =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: changedFields(original, values, project.version!),
        }),
      ),
    onSuccess: async () => {
      await afterProjectChange(queryClient, project.id!);
    },
    onError: (error) => setProjectFieldErrors(form, error),
  });
  const conflict = update.error instanceof ApiError && update.error.code === "VERSION_CONFLICT";
  const { isDirty } = form.formState;

  async function reload() {
    update.reset();
    await queryClient.invalidateQueries({ queryKey: projectKeys.detail(project.id!) });
  }

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      aria-label="프로젝트 정보"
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
      <ProjectFields form={form} readOnly={!canManage} />
      {canManage && (
        <Button type="submit" variant="contained" disabled={update.isPending || !isDirty}>
          저장
        </Button>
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

/** 연결된 거래 문서(삭제된 문서 제외). 새 문서는 이 프로젝트를 고른 채 등록 화면으로 간다. */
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
        <Can need="DOCUMENT_MANAGE">
          {project.status === "ACTIVE" && (
            <Button
              component={Link}
              to={`${TRADE_DOCUMENT_NEW_PATH}?projectId=${project.id}`}
              aria-label={`${project.projectName} 거래 문서 등록`}
            >
              거래 문서 등록
            </Button>
          )}
        </Can>
      </Stack>
      <TableContainer>
        <Table size="small" aria-label="거래 문서" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>구분</TableCell>
              <TableCell>문서번호</TableCell>
              <TableCell>거래처</TableCell>
              <TableCell>문서일</TableCell>
              <TableCell>상태</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.map((doc) => (
              <TableRow key={doc.id} hover>
                <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
                <TableCell>
                  <Link to={`${TRADE_DOCUMENTS_PATH}/${doc.id}`}>
                    {doc.documentNo || "(번호 없음)"}
                  </Link>
                </TableCell>
                <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
                <TableCell>{doc.documentDate}</TableCell>
                <TableCell>{documentStatusLabel(doc.status)}</TableCell>
              </TableRow>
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

/** 상태 바꾸기 (DOCUMENT_MANAGE). 문서 조건이 안 맞으면 서버가 이유와 함께 막는다(INV-66). 스탁은 바꿀 수 없다. */
function StatusSection({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const [next, setNext] = useState<ProjectStatus>(project.status ?? "ACTIVE");
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: { version: project.version!, status: next },
        }),
      ),
    onSuccess: () => afterProjectChange(queryClient, project.id!),
  });

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        상태
      </Typography>
      {run.isError && <Alert severity="error">{errorMessage(run.error)}</Alert>}
      <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
        <TextField
          select
          size="small"
          label="상태"
          value={next}
          onChange={(e) => setNext(e.target.value as ProjectStatus)}
          sx={{ minWidth: 160 }}
        >
          {PROJECT_STATUSES.map((s) => (
            <MenuItem key={s.value} value={s.value}>
              {s.label}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="outlined"
          onClick={() => run.mutate()}
          disabled={run.isPending || next === project.status}
        >
          상태 바꾸기
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {STATUS_HELP[next]}
      </Typography>
    </Stack>
  );
}

/** 프로젝트 삭제 (DOCUMENT_MANAGE). 문서가 하나라도 있으면(삭제된 문서 포함) 서버가 막는다. */
function DeleteSection({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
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
      void navigate(PROJECTS_PATH, { replace: true });
    },
    onSettled: () => setOpen(false),
  });

  return (
    <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
      <Typography variant="h6" component="h2">
        프로젝트 삭제
      </Typography>
      {remove.isError && <Alert severity="error">{errorMessage(remove.error)}</Alert>}
      <Typography variant="body2" color="text.secondary">
        거래 문서가 있는 프로젝트(삭제된 문서 포함)는 지울 수 없습니다. 진행하지 않으면 취소하세요.
      </Typography>
      <Button
        color="error"
        variant="outlined"
        onClick={() => setOpen(true)}
        aria-label={`${project.projectName} 삭제`}
      >
        삭제
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${project.projectName} 삭제`}</DialogTitle>
        <DialogContent>
          <DialogContentText>프로젝트를 지웁니다. 되돌릴 수 없습니다.</DialogContentText>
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
