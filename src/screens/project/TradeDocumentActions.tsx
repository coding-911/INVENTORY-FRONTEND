import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterLineClose, afterTradeDocumentChange } from "../../api/invalidation";
import type { ReleasedAllocation } from "../allocation/AllocationParts";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import {
  sentLineLabel,
  useIdempotencyKey,
  WorkError,
  today,
  type CheckPlace,
} from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { productLabel } from "../product/ProductPicker";
import { TRADE_DOCUMENTS_PATH, useProject, type TradeDocument, type TradeLine } from "./projects";
import { dialogClose } from "../common/dialog";

// S-34 거래 문서 상세의 동작: 취소·잔량 마감(사유, 중복 요청 키), 매출서로 복사, 되살리기(S-96과 같이 씀).
// 오류로 끝난 요청도 반영됐을 수 있어, 그 대화상자를 닫을 때 성공했을 때와 같은 화면을 다시 읽는다. version은 대화상자를
// 연 때의 것을 보낸다. 연 동안 화면을 다시 읽어 와도 바꾸지 않아, 다른 사람이 먼저 고쳤으면 충돌로 안다.

/** 거래 문서 동작은 처리 이력에 남지 않는다. 응답을 잃으면 그 문서에서 반영됐는지 본다. */
export function documentCheck(document: TradeDocument): CheckPlace {
  return { label: "거래 문서", to: `${TRADE_DOCUMENTS_PATH}/${document.id}` };
}

/** 사유를 받아 보내는 대화상자. */
function ReasonDialog({
  document,
  open,
  title,
  text,
  action,
  onClose,
  onSubmit,
  pending,
  error,
}: {
  document: TradeDocument;
  open: boolean;
  title: string;
  text: ReactNode;
  action: string;
  onClose: () => void;
  onSubmit: (reason: string) => void;
  pending: boolean;
  error: unknown;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={title}
      confirmLabel={action}
      destructive
      reason={{ label: "사유", required: true }}
      pending={pending}
      error={error}
      check={documentCheck(document)}
      onConfirm={onSubmit}
      onClose={onClose}
    >
      <Typography>{text}</Typography>
    </ConfirmDialog>
  );
}

/**
 * 확정 → 취소 (DOCUMENT_MANAGE). 처리된 것(마감한 품목 포함)이나 배정이 있으면 서버가
 * TRADE_DOCUMENT_HAS_PROCESSING으로 막는다. 화면은 처리가 없을 때만 버튼을 보여 준다.
 */
export function CancelButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(document.version!);
  const cancel = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/cancel", {
          params: { path: { id: document.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { reason, version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
      notify({ message: `${title} 문서를 취소했습니다` });
    },
    onError: idempotency.afterError,
  });

  return (
    <>
      <Button
        color="error"
        variant="outlined"
        onClick={() => {
          cancel.reset();
          setOpenedVersion(document.version!);
          setOpen(true);
        }}
        aria-label={`${title} 취소`}
      >
        취소
      </Button>
      <ReasonDialog
        document={document}
        open={open}
        title={`${title} 취소`}
        text="취소한 문서는 입고·출고에 쓸 수 없고 되돌릴 수 없습니다. 문서와 품목은 이력으로 남습니다."
        action="문서 취소"
        onClose={() => {
          setOpen(false);
          if (cancel.isError) void afterTradeDocumentChange(queryClient, document.id);
        }}
        onSubmit={(reason) => cancel.mutate(reason)}
        pending={cancel.isPending}
        error={cancel.error}
      />
    </>
  );
}

/**
 * 품목 잔량 마감 (CLOSING). 남은 수량을 더 받지·보내지 않기로 하고 닫는다. 문서의 version을 보낸다.
 * 잔량이 0이면 서버가 TRADE_LINE_CLOSED로 막는다. 화면은 잔량이 있을 때만 버튼을 보여 준다. 마감하면 잔량이
 * 0이 되어 이 버튼이 사라지므로, 풀린 예정 배정(#88)은 onReleased로 문서 화면에 넘겨 거기서 보여 준다.
 */
export function CloseLineButton({
  document,
  line,
  title,
  onReleased,
}: {
  document: TradeDocument;
  line: TradeLine;
  title: string;
  onReleased: (lineLabel: string, released: ReleasedAllocation[]) => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(document.version!);
  const close = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/line/{lineId}/close", {
          params: {
            path: { id: document.id!, lineId: line.id! },
            header: { "Idempotency-Key": idempotency.key },
          },
          body: { reason, version: openedVersion },
        }),
      ),
    onSuccess: async (closed) => {
      idempotency.renew();
      const released = closed?.releasedAllocations ?? [];
      await afterLineClose(queryClient, document.id!, released.length > 0);
      setOpen(false);
      notify({ message: `${label}의 잔량을 마감했습니다` });
      if (released.length) onReleased(label, released);
    },
    onError: idempotency.afterError,
  });
  const label = `${title} ${line.lineNo}번 품목`;

  return (
    <>
      <Button
        size="small"
        onClick={() => {
          close.reset();
          setOpenedVersion(document.version!);
          setOpen(true);
        }}
        aria-label={`${label} 잔량 마감`}
      >
        잔량 마감
      </Button>
      <ReasonDialog
        document={document}
        open={open}
        title={`${label} 잔량 마감`}
        text={`${productLabel(line.product)}의 잔량 ${formatQuantity(line.remainingQuantity)}개를 마감합니다. 마감한 수량은 더 입고·출고할 수 없고 되돌릴 수 없습니다. 이 품목에 걸린 예정 배정은 함께 풀리고 배정한 사람에게 알림이 갑니다.`}
        action="마감"
        onClose={() => {
          setOpen(false);
          // 예정 배정이 풀렸는지 응답이 없어 모르므로 풀린 것으로 본다.
          if (close.isError) void afterLineClose(queryClient, document.id!, true);
        }}
        onSubmit={(reason) => close.mutate(reason)}
        pending={close.isPending}
        error={close.error}
      />
    </>
  );
}

/**
 * 발주서·선발주 → 새 매출서(작성 중)로 복사 (DOCUMENT_MANAGE). 수량은 마감한 수량을 뺀 값, 경로는
 * 그대로 복사된다. 거래처는 프로젝트 고객사를 먼저 넣는다. 성공하면 새 문서로 간다.
 */
export function CopyToSalesButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const [open, setOpen] = useState(false);
  const [partner, setPartner] = useState<PartnerChoice | null>(null);
  const [documentNo, setDocumentNo] = useState("");
  const [documentDate, setDocumentDate] = useState(today());
  // 연 때의 문서일. 문서일을 바꾸면 넣은 것으로 본다.
  const [openedDate, setOpenedDate] = useState(documentDate);
  const [touched, setTouched] = useState(false);
  const project = useProject(open ? (document.project?.id ?? "") : "");
  const customer = project.data?.customer;
  const chosen =
    partner ?? (customer ? { id: customer.id, partnerName: customer.partnerName } : null);

  const copy = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/copy-to-sales", {
          params: { path: { id: document.id! } },
          body: {
            partnerId: chosen!.id!,
            documentNo: documentNo.trim() || undefined,
            documentDate: documentDate || undefined,
          },
        }),
      ),
    onSuccess: async (created) => {
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
      notify({ message: `${title} 문서를 매출서로 복사했습니다` });
      void navigate(`${TRADE_DOCUMENTS_PATH}/${created?.id}`);
    },
  });

  function start() {
    copy.reset();
    setPartner(null);
    setDocumentNo("");
    const date = today();
    setDocumentDate(date);
    setOpenedDate(date);
    setTouched(false);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    if (copy.isError) void afterTradeDocumentChange(queryClient, document.id);
  }

  return (
    <>
      <Button variant="outlined" onClick={start} aria-label={`${title} 매출서로 복사`}>
        매출서로 복사
      </Button>
      <Dialog
        open={open}
        onClose={dialogClose(close, {
          dirty: partner !== null || documentNo.trim() !== "" || documentDate !== openedDate,
          pending: copy.isPending,
        })}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>{`${title} 매출서로 복사`}</DialogTitle>
        <DialogContent>
          {copy.isError && (
            <Box sx={{ mb: 2 }}>
              <WorkError
                error={copy.error}
                fieldLabel={sentLineLabel([], { documentDate: "문서일" })}
              />
            </Box>
          )}
          <DialogContentText sx={{ mb: 2 }}>
            같은 프로젝트에 작성 중인 매출서를 만듭니다. 품목·경로는 그대로, 수량은 마감한 수량을 뺀
            만큼 복사합니다.
          </DialogContentText>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <PartnerPicker
              label="거래처"
              required
              preferRole="CUSTOMER"
              value={chosen}
              onChange={setPartner}
              error={touched && !chosen}
              helperText={touched && !chosen ? "거래처를 골라 주세요" : undefined}
            />
            <TextField
              label="문서번호"
              value={documentNo}
              onChange={(e) => setDocumentNo(e.target.value)}
            />
            <TextField
              type="date"
              label="문서일"
              value={documentDate}
              onChange={(e) => setDocumentDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={copy.isPending}>
            취소
          </Button>
          <Button
            variant="contained"
            disabled={copy.isPending}
            onClick={() => {
              setTouched(true);
              if (chosen) copy.mutate();
            }}
          >
            복사
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

/**
 * 지운 거래 문서 되살리기 (DOCUMENT_MANAGE, S-34·S-96). 진행 중인 프로젝트의 문서만 되살릴 수 있고,
 * 아니면 서버가 이유를 문구로 준다(TRADE_DOCUMENT_STATE_INVALID).
 */
export function RestoreButton({
  id,
  version,
  title,
  onRestored,
}: {
  id: string;
  version: number;
  title: string;
  onRestored?: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(version);
  const restore = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/restore", {
          params: { path: { id } },
          body: { version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      await afterTradeDocumentChange(queryClient, id);
      setOpen(false);
      notify({ message: `${title} 문서를 되살렸습니다` });
      onRestored?.();
    },
  });

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        onClick={() => {
          restore.reset();
          setOpenedVersion(version);
          setOpen(true);
        }}
        aria-label={`${title} 되살리기`}
      >
        되살리기
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 되살리기`}
        confirmLabel="되살리기"
        pending={restore.isPending}
        error={restore.error}
        onConfirm={() => restore.mutate()}
        onClose={() => {
          setOpen(false);
          if (restore.isError) void afterTradeDocumentChange(queryClient, id);
        }}
      >
        <Typography>
          지우기 전 상태 그대로 목록에 다시 나옵니다. 진행 중인 프로젝트의 문서만 되살릴 수
          있습니다.
        </Typography>
      </ConfirmDialog>
    </>
  );
}
