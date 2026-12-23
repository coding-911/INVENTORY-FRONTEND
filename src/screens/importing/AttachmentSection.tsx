import {
  Alert,
  Box,
  Button,
  Link as MuiLink,
  Stack,
  TableCell,
  TableRow,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { afterAttachmentChange } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDateTime } from "../common/lists";
import { ListTable } from "../common/ListTable";
import { useNotice } from "../common/notice";
import { useIdempotencyKey, type CheckPlace } from "../common/work";
import { TRADE_DOCUMENTS_PATH } from "../project/projects";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_PAGE_SIZE,
  type Attachment,
  attachmentContentPath,
  checkAttachment,
  type AttachmentTargetType,
  type DuplicateAttachment,
  duplicatesOf,
  fileProblem,
  formatBytes,
  MAX_ATTACHMENT_NOTE,
  useAttachments,
} from "./attachments";

/** 올리기·삭제는 처리 이력에 남지 않는다. 응답을 잃으면 붙은 문서의 첨부 목록에서 본다. */
const TARGET_CHECK: Record<AttachmentTargetType, (id: string) => CheckPlace> = {
  TRADE_DOCUMENT: (id) => ({ label: "거래 문서", to: `${TRADE_DOCUMENTS_PATH}/${id}` }),
};

/**
 * 증빙 첨부 칸 (규칙 #104, API 명세서 1.15). 이름·크기·올린 사람은 문서를 보는 사람 모두에게 보인다. 열기·내려받기는
 * COST_VIEW(INV-86), 올리기·삭제는 DOCUMENT_MANAGE이고 문서 상태·마감과 상관없다. 같은 내용의 파일이 이미 붙어 있으면
 * 그 문서를 보여 주고 확인을 받아 따로 저장한다. 붙은 파일이 없으면 빈 표 대신 "첨부 없음" 한 줄과 올리기만 보인다(U5-7).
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
  const [detaching, setDetaching] = useState<{ target?: Attachment; open: boolean }>({
    open: false,
  });
  const data = attachments.data;
  const none = page === 1 && !!data && (data.items?.length ?? 0) === 0;
  const openUpload = () => setDialog((d) => ({ open: true, key: d.key + 1 }));
  const [openError, setOpenError] = useState<unknown>();
  const check = useMutation({ mutationFn: checkAttachment });

  function openFile(a: Attachment) {
    // 클릭하는 순간 창을 열어야 팝업 차단에 걸리지 않는다. 열 수 있는지 확인한 뒤 주소를 넣는다.
    const win = window.open("", "_blank");
    if (win) win.opener = null;
    setOpenError(undefined);
    check.mutate(a.id!, {
      onSuccess: () => {
        const url = attachmentContentPath(a.id!);
        if (win) win.location.href = url;
        else window.open(url, "_blank", "noopener");
      },
      onError: (error) => {
        win?.close();
        setOpenError(error);
      },
    });
  }

  function download(a: Attachment) {
    setOpenError(undefined);
    check.mutate(a.id!, {
      onSuccess: () => {
        const link = document.createElement("a");
        link.href = attachmentContentPath(a.id!, true);
        link.download = a.originalName ?? "";
        document.body.append(link);
        link.click();
        link.remove();
      },
      onError: setOpenError,
    });
  }

  const uploadDialog = (
    <UploadDialog
      key={dialog.key}
      open={dialog.open}
      targetType={targetType}
      targetId={targetId}
      onClose={() => setDialog((d) => ({ ...d, open: false }))}
      onUploaded={() => setPage(1)}
    />
  );

  const detachDialog = (
    <DetachDialog
      open={detaching.open}
      attachment={detaching.target}
      targetType={targetType}
      targetId={targetId}
      onClose={() => setDetaching((d) => ({ ...d, open: false }))}
      onDetached={() => {
        // 이 쪽의 마지막 하나를 뗐으면 앞 쪽으로 간다.
        if (page > 1 && data?.items?.length === 1) setPage(page - 1);
      }}
    />
  );

  // 마지막 첨부를 지우면 "첨부 없음" 줄로 바뀐다. 대화상자는 같은 자리에 두어 바뀌는 동안에도 남게 한다.
  return (
    <section aria-label="증빙 첨부">
      {none ? (
        <Stack direction="row" sx={{ alignItems: "baseline", mt: 3, gap: 2 }}>
          <Typography variant="h6" component="h2">
            증빙 첨부
          </Typography>
          <Typography color="text.secondary">첨부 없음</Typography>
          <Can need="DOCUMENT_MANAGE">
            <Button size="small" variant="outlined" onClick={openUpload} aria-label="파일 올리기">
              올리기
            </Button>
          </Can>
        </Stack>
      ) : (
        <>
          <Stack direction="row" sx={{ alignItems: "baseline", mt: 3, mb: 1, gap: 2 }}>
            <Typography variant="h6" component="h2">
              증빙 첨부
            </Typography>
            <Can need="DOCUMENT_MANAGE">
              <Button size="small" variant="outlined" onClick={openUpload}>
                파일 올리기
              </Button>
            </Can>
          </Stack>
          {openError !== undefined && (
            <Alert severity="error" sx={{ mb: 1 }} onClose={() => setOpenError(undefined)}>
              파일을 열지 못했습니다. {errorMessage(openError)}
            </Alert>
          )}
          {/* 이름만 보이고 열 수 없는 파일이 있으면 까닭을 한 번 적는다(U4-17). 열 수 있는지는 서버가 파일마다 준다. */}
          {data?.items?.some((a) => !a.canOpen) && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              파일 열기·내려받기는 금액 보기 권한이 있거나 자기가 올린 파일이어야 합니다.
            </Typography>
          )}
          <ListTable
            label="증빙 첨부"
            columns={[
              { label: "파일 이름" },
              { label: "크기", numeric: true },
              { label: "올린 사람" },
              { label: "올린 때" },
              { label: "메모" },
              { label: "" },
            ]}
            query={attachments}
            rowCount={data?.items?.length ?? 0}
            emptyMark={false}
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
                {/* 파일 이름은 300자까지라 칸을 넘으면 줄이고 전체 이름은 마우스를 올려 본다. */}
                <TableCell
                  title={a.originalName}
                  sx={{
                    maxWidth: 360,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {/* 열 수 없는 사람(COST_VIEW 없음)에게는 이름만 보인다(INV-86). */}
                  {a.canOpen ? (
                    <MuiLink
                      href={attachmentContentPath(a.id!)}
                      target="_blank"
                      rel="noopener"
                      onClick={(event) => {
                        event.preventDefault();
                        openFile(a);
                      }}
                    >
                      {a.originalName}
                    </MuiLink>
                  ) : (
                    a.originalName
                  )}
                </TableCell>
                <TableCell align="right">{formatBytes(a.sizeBytes)}</TableCell>
                <TableCell>{a.uploadedBy?.name}</TableCell>
                <TableCell>{formatDateTime(a.uploadedAt)}</TableCell>
                {/* 메모는 1000자까지라 두 줄까지만 보이고 전체는 마우스를 올려 본다. */}
                <TableCell
                  title={a.note ?? undefined}
                  sx={{ whiteSpace: "normal", minWidth: 160, maxWidth: 360 }}
                >
                  <Box
                    sx={{
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      wordBreak: "break-all",
                    }}
                  >
                    {a.note ?? ""}
                  </Box>
                </TableCell>
                <TableCell>
                  <Stack direction="row" sx={{ gap: 1 }}>
                    {a.canOpen && (
                      <Button
                        size="small"
                        href={attachmentContentPath(a.id!, true)}
                        aria-label={`${a.originalName} 내려받기`}
                        onClick={(event) => {
                          event.preventDefault();
                          download(a);
                        }}
                      >
                        내려받기
                      </Button>
                    )}
                    <Can need="DOCUMENT_MANAGE">
                      <Button
                        size="small"
                        color="error"
                        aria-label={`${a.originalName} 삭제`}
                        onClick={() => setDetaching({ target: a, open: true })}
                      >
                        삭제
                      </Button>
                    </Can>
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </ListTable>
        </>
      )}
      {uploadDialog}
      {detachDialog}
    </section>
  );
}

/** 첨부 삭제는 되돌리지 않는다(잘못 지우면 다시 올린다). 파일은 서버에 보관된다. */
function DetachDialog({
  open,
  attachment,
  targetType,
  targetId,
  onClose,
  onDetached,
}: {
  open: boolean;
  attachment: Attachment | undefined;
  targetType: AttachmentTargetType;
  targetId: string;
  onClose: () => void;
  onDetached: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const detach = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.DELETE("/api/v1/importing/attachment/{id}", { params: { path: { id } } })),
    onSuccess: async () => {
      await afterAttachmentChange(queryClient, targetId);
      onDetached();
      onClose();
      notify({ message: `${attachment?.originalName} 파일을 삭제했습니다` });
    },
  });

  return (
    <ConfirmDialog
      open={open}
      title="첨부 삭제"
      confirmLabel="삭제"
      destructive
      pending={detach.isPending}
      error={detach.error}
      check={TARGET_CHECK[targetType](targetId)}
      onConfirm={() => attachment && detach.mutate(attachment.id!)}
      onClose={() => {
        // 오류로 끝났어도 반영됐을 수 있어 목록을 다시 읽는다.
        if (detach.isError) void afterAttachmentChange(queryClient, targetId);
        detach.reset();
        onClose();
      }}
    >
      <Typography>
        {attachment?.originalName}을(를) 이 문서에서 삭제합니다. 되돌릴 수 없고, 다시 필요하면
        올려야 합니다.
      </Typography>
    </ConfirmDialog>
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
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState<string>();
  const [noteProblem, setNoteProblem] = useState<string>();
  // 이 파일과 내용이 같은 첨부. 파일을 바꿀 때만 지운다. 확인하고 보낸 응답을 잃어도 같은 버튼이 같은 확인을 붙여
  // 보내야 같은 요청이다.
  const [duplicates, setDuplicates] = useState<DuplicateAttachment[]>();
  // 오류로 끝난 요청이 있다. 파일을 다시 골라 오류를 지워도 닫을 때 목록을 다시 읽게 따로 둔다.
  const [failed, setFailed] = useState(false);
  const upload = useMutation({
    mutationFn: async ({ note, confirmDuplicate }: { note: string; confirmDuplicate: boolean }) => {
      // 대상·메모도 본문 칸으로 보낸다(주소에 넣으면 긴 메모가 주소 길이 한도에 걸린다).
      const form = new FormData();
      form.append("file", file!);
      form.append("targetType", targetType);
      form.append("targetId", targetId);
      if (note) form.append("note", note);
      if (confirmDuplicate) form.append("confirmedWarnings", "FILE_DUPLICATE");
      return unwrap(
        await api.POST("/api/v1/importing/attachment", {
          params: { header: { "Idempotency-Key": idempotency.key } },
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
      notify({ message: `${file!.name} 파일을 올렸습니다` });
    },
    onError: (error) => {
      idempotency.afterError(error);
      setFailed(true);
      const found = duplicatesOf(error);
      if (found) setDuplicates(found);
    },
  });

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    setFile(chosen);
    setProblem(chosen ? fileProblem(chosen) : undefined);
    setDuplicates(undefined);
    upload.reset();
  }

  return (
    <ConfirmDialog
      open={open}
      title="파일 올리기"
      confirmLabel={duplicates ? "그래도 올리기" : "올리기"}
      closeLabel="취소"
      reason={{ label: "메모" }}
      pending={upload.isPending}
      error={duplicatesOf(upload.error) ? undefined : upload.error}
      check={TARGET_CHECK[targetType](targetId)}
      dirty={!!file}
      confirmDisabled={!file || !!problem}
      onConfirm={(note) => {
        const tooLong = note.length > MAX_ATTACHMENT_NOTE;
        setNoteProblem(tooLong ? `메모는 ${MAX_ATTACHMENT_NOTE}자까지 쓸 수 있습니다` : undefined);
        if (!tooLong) upload.mutate({ note, confirmDuplicate: !!duplicates });
      }}
      onClose={() => {
        if (failed) void afterAttachmentChange(queryClient, targetId);
        onClose();
      }}
    >
      <Box>
        <Button variant="outlined" component="label" disabled={upload.isPending}>
          파일 고르기
          <input
            hidden
            type="file"
            disabled={upload.isPending}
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
      {noteProblem && <Alert severity="error">{noteProblem}</Alert>}
      {duplicates && (
        <Alert severity="warning">
          같은 내용의 파일이 이미 붙어 있습니다. 그래도 올리면 따로 저장합니다.
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {duplicates.map((d) => (
              <li key={d.id}>
                {d.originalName} ·{" "}
                {/* 새 탭에서 연다. 여기서 옮겨 가면 이 대화상자와 늦게 온 응답을 놓친다. */}
                <Link
                  to={`${TRADE_DOCUMENTS_PATH}/${d.target.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {d.target.label}
                </Link>
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </ConfirmDialog>
  );
}
