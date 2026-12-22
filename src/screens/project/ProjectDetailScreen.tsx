import {
  Box,
  Button,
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
import { Link, useParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterProjectChange, afterProjectDelete, projectKeys } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { projectChangesOf } from "../admin/changes";
import { DELIVERIES_PATH } from "../delivery/deliveries";
import { LOANS_PATH } from "../loan/loans";
import { ProjectAllocations } from "../allocation/ProjectAllocations";
import { ExtraCostSection } from "../cost/ExtraCostSection";
import { ProjectMarginSection } from "../cost/ProjectMarginSection";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";
import { HintLabel } from "../common/HintLabel";
import { useLeaveGuard } from "../common/leave";
import { formatDateTime, formatQuantity } from "../common/lists";
import { ListRow } from "../common/ListTable";
import { MoreActions } from "../common/MoreActions";
import { useNotice } from "../common/notice";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { useLeaveDeleted } from "../common/trail";
import { PARTNERS_PATH } from "../partner/partners";
import { ProjectInfoDialog } from "./ProjectInfoDialog";
import { ProjectProgress } from "./ProjectProgress";
import {
  comparisonPath,
  DOCUMENT_STATUS_HELP,
  documentStatusLabel,
  documentStatusTone,
  PROJECT_STATUS_HELP,
  PROJECT_STATUSES,
  projectStatusLabel,
  projectStatusTone,
  PROJECTS_PATH,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useProject,
  useProjectProgress,
  type Project,
  type ProjectProgress as Progress,
  type ProjectStatus,
} from "./projects";

/**
 * S-31 프로젝트 상세 (U5-2). 누구나 보고, 맨 위 진행표로 제품별 진행을 본다. DOCUMENT_MANAGE는 거래 문서를 만들고(주 동작),
 * 상태를 바꾸고, 정보를 고치고, 지운다(더 보기). 스탁이 아니면 배정을 보여 준다. COST_VIEW는 금액·마진(스탁 제외)과
 * 부대비용(S-36)을 본다. 순서: 진행표 → 거래 문서 → 배정 → 금액·부대비용 → 정보.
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

type DialogKind = "status" | "info" | "delete";

function ProjectDetail({ project }: { project: Project }) {
  const progress = useProjectProgress(project.id!);
  const [dialog, setDialog] = useState<{ kind?: DialogKind; open: boolean; key: number }>({
    open: false,
    key: 0,
  });
  const openDialog = (kind: DialogKind) => setDialog((d) => ({ kind, open: true, key: d.key + 1 }));
  const closeDialog = () => setDialog((d) => ({ ...d, open: false }));
  const name = project.projectName ?? "";
  const customer = project.customer;

  return (
    <Box sx={{ maxWidth: 1100 }}>
      <PageHeader
        back={{ to: PROJECTS_PATH, label: "프로젝트 목록" }}
        title={name}
        status={
          <>
            <StatusChip
              label={projectStatusLabel(project.status)}
              tone={projectStatusTone(project.status)}
              description={project.status ? PROJECT_STATUS_HELP[project.status] : undefined}
            />
            {project.isStock && (
              <StatusChip label="스탁" tone="neutral" description={GLOSSARY.stockProject} />
            )}
          </>
        }
        meta={
          <>
            {project.projectCode}
            {customer?.id && (
              <>
                {" · "}
                <Link to={`${PARTNERS_PATH}/${customer.id}`}>{customer.partnerName}</Link>
              </>
            )}
            {` · 만든 때 ${formatDateTime(project.createdAt)}`}
            {project.isStock && (
              <Box component="span" sx={{ display: "block" }}>
                남는 재고를 모아 두는 프로젝트입니다. 쓸 곳이 정해지면 배정을 옮기세요.
              </Box>
            )}
          </>
        }
        actions={
          <>
            {project.status === "ACTIVE" && (
              <Can need="DOCUMENT_MANAGE">
                <Button
                  variant="contained"
                  component={Link}
                  to={`${TRADE_DOCUMENT_NEW_PATH}?projectId=${project.id}`}
                  aria-label={`${name} 거래 문서 만들기`}
                >
                  거래 문서 만들기
                </Button>
              </Can>
            )}
            {!project.isStock && (
              <Can need="DOCUMENT_MANAGE">
                <Button variant="outlined" onClick={() => openDialog("status")}>
                  상태 바꾸기
                </Button>
              </Can>
            )}
            <MoreActions
              items={[
                { label: "매입·매출 비교", to: comparisonPath(project.id!) },
                !project.isStock && {
                  label: "납품 현황",
                  to: `${DELIVERIES_PATH}?projectId=${project.id}`,
                },
                { label: "대차", to: `${LOANS_PATH}?projectId=${project.id}` },
                { label: "변경 이력", need: "AUDIT_VIEW", to: projectChangesOf(project.id!) },
                !project.isStock && {
                  label: "삭제",
                  need: "DOCUMENT_MANAGE",
                  danger: true,
                  onClick: () => openDialog("delete"),
                },
              ]}
            />
          </>
        }
      />
      <ProjectProgress project={project} progress={progress} />
      <Divider sx={{ my: 4 }} />
      <DocumentsSection project={project} progress={progress.data} />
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
      <Divider sx={{ my: 4 }} />
      <InfoSection project={project} onEdit={() => openDialog("info")} />

      {dialog.kind === "status" && (
        <StatusDialog key={dialog.key} open={dialog.open} project={project} onClose={closeDialog} />
      )}
      {dialog.kind === "info" && (
        <ProjectInfoDialog
          key={dialog.key}
          open={dialog.open}
          project={project}
          onClose={closeDialog}
        />
      )}
      {dialog.kind === "delete" && (
        <DeleteDialog key={dialog.key} open={dialog.open} project={project} onClose={closeDialog} />
      )}
    </Box>
  );
}

/** 이름·고객사·메모. 누구나 보고 DOCUMENT_MANAGE는 수정 대화상자로 고친다. */
function InfoSection({ project, onEdit }: { project: Project; onEdit: () => void }) {
  return (
    <Stack component="section" aria-label="정보" spacing={1}>
      <Stack direction="row" sx={{ alignItems: "center", gap: 2 }}>
        <Typography variant="h6" component="h2">
          정보
        </Typography>
        <Can need="DOCUMENT_MANAGE">
          <Button
            size="small"
            variant="outlined"
            onClick={onEdit}
            aria-label={`${project.projectName} 정보 수정`}
          >
            수정
          </Button>
        </Can>
      </Stack>
      <DetailList label="프로젝트 정보">
        <DetailItem label="프로젝트명">{project.projectName}</DetailItem>
        <DetailItem label="프로젝트 코드">{project.projectCode}</DetailItem>
        <DetailItem label="고객사">
          {project.customer?.id && (
            <Link to={`${PARTNERS_PATH}/${project.customer.id}`}>
              {project.customer.partnerName}
            </Link>
          )}
        </DetailItem>
        <DetailItem label="만든 때">{formatDateTime(project.createdAt)}</DetailItem>
        <DetailItem label="마지막 수정">{formatDateTime(project.updatedAt)}</DetailItem>
        <DetailItem label="메모" wide>
          {project.note && (
            <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
              {project.note}
            </Box>
          )}
        </DetailItem>
      </DetailList>
    </Stack>
  );
}

/**
 * 연결된 거래 문서(삭제된 문서 제외) 중 최근 것. 더 있으면 이 프로젝트로 필터한 거래 문서 목록으로 보낸다. "처리"는 진행표의 문서별 합(수량 − 마감 중 처리한 수)이고 확정·완료 문서에만 있다.
 * 새 문서는 화면 머리의 거래 문서 만들기로 만든다.
 */
function DocumentsSection({ project, progress }: { project: Project; progress?: Progress }) {
  const documents = project.documents ?? [];
  const total = project.documentCount ?? documents.length;
  const processed = new Map((progress?.documents ?? []).map((d) => [d.id, d]));
  return (
    <Stack component="section" aria-label="거래 문서" spacing={2}>
      <Typography variant="h6" component="h2">
        거래 문서
      </Typography>
      <TableContainer>
        <Table size="small" aria-label="거래 문서" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>문서번호</TableCell>
              <TableCell>상태</TableCell>
              <TableCell>구분</TableCell>
              <TableCell>거래처</TableCell>
              <TableCell>문서일</TableCell>
              <TableCell align="right">
                <HintLabel
                  label="처리"
                  hint="처리한 수량 / 문서 수량(잔량 마감한 수량 제외)입니다. 매입은 입고·직납, 매출은 납품(반품 제외)을 셉니다. 확정·완료 문서만 셉니다."
                />
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.map((doc) => {
              const sum = processed.get(doc.id);
              return (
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
                      description={doc.status ? DOCUMENT_STATUS_HELP[doc.status] : undefined}
                    />
                  </TableCell>
                  <TableCell>{tradeTypeLabel(doc.tradeType)}</TableCell>
                  <TableCell>{doc.partner?.partnerName ?? ""}</TableCell>
                  <TableCell>{doc.documentDate}</TableCell>
                  <TableCell align="right">
                    {sum
                      ? `${formatQuantity(sum.fulfilledQuantity)}/${formatQuantity(sum.quantity)}`
                      : "—"}
                  </TableCell>
                </ListRow>
              );
            })}
            {documents.length === 0 && (
              <TableRow>
                <TableCell colSpan={6}>거래 문서가 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {total > documents.length && (
        <Typography variant="body2">
          최근 {formatQuantity(documents.length)}건입니다.{" "}
          <Link to={`${TRADE_DOCUMENTS_PATH}?projectId=${project.id}`}>
            거래 문서 {formatQuantity(total)}건 모두 보기
          </Link>
        </Typography>
      )}
    </Stack>
  );
}

const STATUS_HELP: Record<ProjectStatus, string> = {
  ACTIVE: "진행 중인 프로젝트에만 거래 문서를 넣을 수 있습니다.",
  COMPLETED: "모든 문서가 완료·취소됐을 때 완료할 수 있습니다.",
  CANCELLED: "모든 문서가 취소됐을 때 취소할 수 있습니다.",
};

/**
 * 상태 바꾸기 (DOCUMENT_MANAGE). 문서 조건이 안 맞으면 서버가 이유와 함께 막는다(INV-66). 스탁은 바꿀 수 없다. 연 때의
 * version을 보내, 연 사이 다른 사람이 고쳤으면 버전 충돌로 안다("최신 내용 다시 보기"는 닫고 다시 읽는다). 화면이 열 때마다
 * 새로 그린다(key).
 */
function StatusDialog({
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
  const [project] = useState(latest);
  const [status, setStatus] = useState<ProjectStatus>(project.status ?? "ACTIVE");
  const run = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/project/{id}", {
          params: { path: { id: project.id! } },
          body: { version: project.version!, status },
        }),
      ),
    onSuccess: async (saved) => {
      // 다시 읽기를 기다리는 사이 정보를 저장해도 옛 version을 보내 충돌로 나오지 않게 한다.
      if (saved) queryClient.setQueryData(projectKeys.detail(project.id!), saved);
      onClose();
      notify({ message: `${project.projectName} 프로젝트의 상태를 바꿨습니다` });
      await afterProjectChange(queryClient, project.id!);
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title={`${project.projectName} 상태 바꾸기`}
      confirmLabel="상태 바꾸기"
      closeLabel="취소"
      pending={run.isPending}
      error={run.error}
      dirty={status !== project.status}
      confirmDisabled={status === project.status}
      check={null}
      onConfirm={() => run.mutate()}
      onClose={() => {
        onClose();
        // 오류로 끝났어도 반영됐을 수 있다. 버전 충돌이면 이것이 최신 내용을 읽는다.
        if (run.isError) void afterProjectChange(queryClient, project.id!);
      }}
    >
      <TextField
        select
        label="상태"
        value={status}
        onChange={(e) => setStatus(e.target.value as ProjectStatus)}
        disabled={run.isPending}
        helperText={STATUS_HELP[status]}
      >
        {PROJECT_STATUSES.map((s) => (
          <MenuItem key={s.value} value={s.value}>
            {s.label}
          </MenuItem>
        ))}
      </TextField>
    </ConfirmDialog>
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
  const notify = useNotice();
  const leave = useLeaveDeleted(PROJECTS_PATH);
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
      notify({ message: `${project.projectName} 프로젝트를 삭제했습니다` });
      release();
      leave();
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
