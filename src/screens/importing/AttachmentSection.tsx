import { Alert, Box, Button, Stack, TableCell, TableRow, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterAttachmentChange } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDateTime } from "../common/lists";
import { ListTable } from "../common/ListTable";
import { useIdempotencyKey } from "../common/work";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_PAGE_SIZE,
  type AttachmentTargetType,
  duplicatesOf,
  fileProblem,
  formatBytes,
  useAttachments,
} from "./attachments";

/**
 * 증빙 첨부 칸 (규칙 #104, API 명세서 1.15). 이름·크기·올린 사람은 문서를 보는 사람 모두에게 보인다. 올리기는
 * DOCUMENT_MANAGE이고 문서 상태·마감과 상관없다. 같은 내용의 파일이 이미 붙어 있으면 그 문서를 보여 주고
 * 확인을 받아 따로 저장한다.
 */
export function AttachmentSection({
  targetType,
  targetId,
}: {
  targetType: AttachmentTargetType;
  targetId: string;
}) {
  const [page, setPage] = useState(1);
  const attachments = useAttachments(targetType, targetId, page);
  const [dialog, setDialog] = useState({ open: false, key: 0 });
  const data = attachments.data;

  return (
    <section aria-label="증빙 첨부">
      <Stack direction="row" sx={{ alignItems: "baseline", mt: 3, mb: 1, gap: 2 }}>
        <Typography variant="h6" component="h2">
          증빙 첨부
        </Typography>
        <Can need="DOCUMENT_MANAGE">
          <Button
            size="small"
            variant="outlined"
            onClick={() => setDialog((d) => ({ open: true, key: d.key + 1 }))}
          >
            파일 올리기
          </Button>
        </Can>
      </Stack>
      <ListTable
        label="증빙 첨부"
        columns={[
          { label: "파일 이름" },
          { label: "크기", numeric: true },
          { label: "올린 사람" },
          { label: "올린 때" },
          { label: "메모" },
        ]}
        query={attachments}
        rowCount={data?.items?.length ?? 0}
        empty="붙은 파일이 없습니다."
        pagination={{
          count: data?.totalCount ?? 0,
          page,
          size: ATTACHMENT_PAGE_SIZE,
          onChange: (changes) => setPage(Number(changes.page ?? 1)),
        }}
      >
        {data?.items?.map((a) => (
          <TableRow key={a.id}>
            <TableCell>{a.originalName}</TableCell>
            <TableCell align="right">{formatBytes(a.sizeBytes)}</TableCell>
            <TableCell>{a.uploadedBy?.name}</TableCell>
            <TableCell>{formatDateTime(a.uploadedAt)}</TableCell>
            <TableCell sx={{ whiteSpace: "normal", minWidth: 160 }}>{a.note ?? ""}</TableCell>
          </TableRow>
        ))}
      </ListTable>
      <UploadDialog
        key={dialog.key}
        open={dialog.open}
        targetType={targetType}
        targetId={targetId}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onUploaded={() => setPage(1)}
      />
    </section>
  );
}

function UploadDialog({
  open,
  targetType,
  targetId,
  onClose,
  onUploaded,
}: {
  open: boolean;
  targetType: AttachmentTargetType;
  targetId: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState<string>();
  const upload = useMutation({
    mutationFn: async ({ note, confirmDuplicate }: { note: string; confirmDuplicate: boolean }) => {
      const form = new FormData();
      form.append("file", file!);
      return unwrap(
        await api.POST("/api/v1/importing/attachment", {
          params: {
            query: {
              targetType,
              targetId,
              note: note || undefined,
              confirmedWarnings: confirmDuplicate ? ["FILE_DUPLICATE"] : undefined,
            },
            header: { "Idempotency-Key": idempotency.key },
          },
          body: form as never,
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },
    onSuccess: async () => {
      idempotency.renew();
      await afterAttachmentChange(queryClient, targetId);
      onUploaded();
      onClose();
    },
    onError: idempotency.afterError,
  });
  const duplicates = duplicatesOf(upload.error);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    setFile(chosen);
    setProblem(chosen ? fileProblem(chosen) : undefined);
    upload.reset();
  }

  return (
    <ConfirmDialog
      open={open}
      title="파일 올리기"
      confirmLabel={duplicates ? "그래도 올리기" : "올리기"}
      reason={{ label: "메모" }}
      pending={upload.isPending}
      error={duplicates ? undefined : upload.error}
      confirmDisabled={!file || !!problem}
      onConfirm={(note) => upload.mutate({ note, confirmDuplicate: !!duplicates })}
      onClose={onClose}
    >
      <Box>
        <Button variant="outlined" component="label">
          파일 고르기
          <input
            hidden
            type="file"
            accept={ATTACHMENT_ACCEPT}
            aria-label="올릴 파일"
            onChange={choose}
          />
        </Button>
        <Typography component="span" sx={{ ml: 2 }}>
          {file ? `${file.name} (${formatBytes(file.size)})` : "PDF·JPG·PNG, 20MB까지"}
        </Typography>
      </Box>
      {problem && <Alert severity="error">{problem}</Alert>}
      {duplicates && (
        <Alert severity="warning">
          같은 내용의 파일이 이미 붙어 있습니다. 그래도 올리면 따로 저장합니다.
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {duplicates.map((d) => (
              <li key={d.id}>
                {d.originalName} ·{" "}
                <Link to={`${TRADE_DOCUMENTS_PATH}/${d.target.id}`}>{d.target.label}</Link>
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </ConfirmDialog>
  );
}
