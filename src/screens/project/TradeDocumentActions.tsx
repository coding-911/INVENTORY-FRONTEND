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
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterTradeDocumentChange, tradeDocumentKeys } from "../../api/invalidation";
import { useIdempotencyKey, WorkError, today } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { productLabel } from "../product/ProductPicker";
import { TRADE_DOCUMENTS_PATH, useProject, type TradeDocument, type TradeLine } from "./projects";

// S-34 거래 문서 상세의 동작: 취소·잔량 마감(사유, 중복 요청 키), 매출로 복사, 되살리기(S-96과 같이 씀).

/**
 * 사유를 받아 보내는 대화상자. 다른 사람이 먼저 고쳤으면(VERSION_CONFLICT) 보내기 대신 다시 불러오기를
 * 보여 준다.
 */
function ReasonDialog({
  open,
  title,
  text,
  action,
  documentId,
  onClose,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  title: string;
  text: ReactNode;
  action: string;
  documentId: string;
  onClose: () => void;
  onSubmit: (reason: string) => void;
  pending: boolean;
  error: unknown;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const blank = !reason.trim();
  const conflict = error instanceof ApiError && error.code === "VERSION_CONFLICT";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{
        transition: {
          onExited: () => {
            setReason("");
            setTouched(false);
          },
        },
      }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {!!error && (
          <Box sx={{ mb: 2 }}>
            <WorkError error={error} />
          </Box>
        )}
        <DialogContentText sx={{ mb: 2 }}>{text}</DialogContentText>
        <TextField
          label="사유"
          required
          fullWidth
          multiline
          minRows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          error={touched && blank}
          helperText={touched && blank ? "사유를 적어 주세요" : undefined}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        {conflict ? (
          <Button
            onClick={() => {
              onClose();
              void queryClient.invalidateQueries({
                queryKey: tradeDocumentKeys.detail(documentId),
              });
            }}
          >
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button
            variant="contained"
            color="error"
            disabled={pending}
            onClick={() => {
              setTouched(true);
              if (!blank) onSubmit(reason.trim());
            }}
          >
            {action}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/**
 * 확정 → 취소 (DOCUMENT_MANAGE). 처리된 것(마감한 품목 포함)이나 배정이 있으면 서버가
 * TRADE_DOCUMENT_HAS_PROCESSING으로 막는다. 화면은 처리가 없을 때만 버튼을 보여 준다.
 */
export function CancelButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/cancel", {
          params: { path: { id: document.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { reason, version: document.version! },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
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
          setOpen(true);
        }}
        aria-label={`${title} 취소`}
      >
        취소
      </Button>
      <ReasonDialog
        open={open}
        title={`${title} 취소`}
        text="취소한 문서는 입고·출고에 쓸 수 없고 되돌릴 수 없습니다. 문서와 품목은 이력으로 남습니다."
        action="문서 취소"
        documentId={document.id!}
        onClose={() => setOpen(false)}
        onSubmit={(reason) => cancel.mutate(reason)}
        pending={cancel.isPending}
        error={cancel.error}
      />
    </>
  );
}

/**
 * 품목 잔량 마감 (CLOSING). 남은 수량을 더 받지·보내지 않기로 하고 닫는다. 문서의 version을 보낸다.
 * 잔량이 0이면 서버가 TRADE_LINE_CLOSED로 막는다. 화면은 잔량이 있을 때만 버튼을 보여 준다.
 */
export function CloseLineButton({
  document,
  line,
  title,
}: {
  document: TradeDocument;
  line: TradeLine;
  title: string;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const close = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/line/{lineId}/close", {
          params: {
            path: { id: document.id!, lineId: line.id! },
            header: { "Idempotency-Key": idempotency.key },
          },
          body: { reason, version: document.version! },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterTradeDocumentChange(queryClient, document.id);
      setOpen(false);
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
          setOpen(true);
        }}
        aria-label={`${label} 잔량 마감`}
      >
        잔량 마감
      </Button>
      <ReasonDialog
        open={open}
        title={`${label} 잔량 마감`}
        text={`${productLabel(line.product)}의 잔량 ${line.remainingQuantity}개를 마감합니다. 마감한 수량은 더 입고·출고할 수 없고 되돌릴 수 없습니다.`}
        action="마감"
        documentId={document.id!}
        onClose={() => setOpen(false)}
        onSubmit={(reason) => close.mutate(reason)}
        pending={close.isPending}
        error={close.error}
      />
    </>
  );
}

/**
 * 발주서·선발주 → 새 매출 문서(작성 중)로 복사 (DOCUMENT_MANAGE). 수량은 마감한 수량을 뺀 값, 경로는
 * 그대로 복사된다. 거래처는 프로젝트 고객사를 먼저 넣는다. 성공하면 새 문서로 간다.
 */
export function CopyToSalesButton({ document, title }: { document: TradeDocument; title: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [partner, setPartner] = useState<PartnerChoice | null>(null);
  const [documentNo, setDocumentNo] = useState("");
  const [documentDate, setDocumentDate] = useState(today());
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
      void navigate(`${TRADE_DOCUMENTS_PATH}/${created?.id}`);
    },
  });

  function start() {
    copy.reset();
    setPartner(null);
    setDocumentNo("");
    setDocumentDate(today());
    setTouched(false);
    setOpen(true);
  }

  return (
    <>
      <Button variant="outlined" onClick={start} aria-label={`${title} 매출로 복사`}>
        매출로 복사
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{`${title} 매출로 복사`}</DialogTitle>
        <DialogContent>
          {copy.isError && (
            <Box sx={{ mb: 2 }}>
              <WorkError error={copy.error} />
            </Box>
          )}
          <DialogContentText sx={{ mb: 2 }}>
            같은 프로젝트에 작성 중인 매출 문서를 만듭니다. 품목·경로는 그대로, 수량은 마감한 수량을
            뺀 만큼 복사합니다.
          </DialogContentText>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <PartnerPicker
              label="거래처"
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
          <Button onClick={() => setOpen(false)}>닫기</Button>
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
  const [open, setOpen] = useState(false);
  const restore = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/project/trade-document/{id}/restore", {
          params: { path: { id } },
          body: { version },
        }),
      ),
    onSuccess: async () => {
      await afterTradeDocumentChange(queryClient, id);
      setOpen(false);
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
          setOpen(true);
        }}
        aria-label={`${title} 되살리기`}
      >
        되살리기
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>{`${title} 되살리기`}</DialogTitle>
        <DialogContent>
          {restore.isError && (
            <Box sx={{ mb: 2 }}>
              <WorkError error={restore.error} />
            </Box>
          )}
          <DialogContentText>
            지우기 전 상태 그대로 목록에 다시 나옵니다. 진행 중인 프로젝트의 문서만 되살릴 수
            있습니다.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>닫기</Button>
          <Button variant="contained" onClick={() => restore.mutate()} disabled={restore.isPending}>
            되살리기
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
