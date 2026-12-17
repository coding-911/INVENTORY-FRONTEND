import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterReversal } from "../../api/invalidation";
import { useCan } from "../../auth/can";
import { serialLabel } from "../equipment/equipment";
import { focusInvalidSoon } from "../common/focus";
import { useNotice } from "../common/notice";
import { daysBefore, today, useIdempotencyKey, WorkError } from "../common/work";
import {
  type LedgerLine,
  signed,
  type StockTransaction,
  TRANSACTIONS_PATH,
  transactionTypeLabel,
} from "./inventory";
import { dialogClose } from "../common/dialog";

/** 아직 취소되지 않은 줄. 취소 줄(REVERSAL)은 다시 취소할 수 없다. */
export function reversibleLines(t: StockTransaction): LedgerLine[] {
  // 승인 대기·반려 묶음은 원장에 없어 취소할 것이 없다(서버 NOT_POSTED).
  if (t.transactionType === "REVERSAL" || t.status !== "POSTED") return [];
  const reversed = new Set(t.reversedBy?.map((r) => r.lineNo));
  return (t.lines ?? []).filter((l) => !reversed.has(l.lineNo));
}

const LOAN_SETTLEMENT =
  "대차 정산은 묶음 전체만 취소합니다. 정산 기록이 취소되고 정산 수량·문서 상태(상환이면 상환 배정 소진, 전환이면 거래 문서 처리 수량도)가 되돌아가며 장비는 원래 자리·소유로 돌아갑니다.";

/** 묶음 전체만 취소하는 처리 유형과 그 안내(줄을 고르지 않는다). */
const WHOLE_ONLY: Record<string, string> = {
  ISSUE:
    "출고는 묶음 전체만 취소합니다. 납품도 함께 취소되고 장비는 원래 위치로 돌아갑니다. 일부만 바꾸려면 정정을 쓰세요.",
  CUSTOMER_RETURN:
    "고객 반품은 묶음 전체만 취소합니다. 반품 수량과 매출 처리 수량이 되돌아가고 장비는 다시 납품 완료가 됩니다.",
  EXCHANGE:
    "교체는 묶음 전체만 취소합니다. 회수 장비는 다시 납품 완료, 대체 장비는 원래 위치로 돌아가고 교체 연결과 이어받은 보증이 지워집니다.",
  SUPPLIER_RETURN:
    "공급사 반품은 묶음 전체만 취소합니다. 발주 처리 수량(교환 요청) 또는 품목 수량(환불)이 되돌아가고 장비는 원래 위치로 돌아갑니다.",
  LOAN_IN_REPAY: LOAN_SETTLEMENT,
  LOAN_IN_RETURN: LOAN_SETTLEMENT,
  LOAN_OUT_RETURN: LOAN_SETTLEMENT,
  LOAN_OUT_SETTLE: LOAN_SETTLEMENT,
  OWNERSHIP_TRANSFER: LOAN_SETTLEMENT,
};

/**
 * 처리 취소 (S-49, STOCK_OPERATE. 초기 재고는 STOCK_ADJUST도). 원래 줄을 지우지 않고 반대 수량 줄을
 * 원래 처리 날짜로 만든다. 짝 줄(옮기기·검수 판정)은 하나만 골라도 함께 취소된다. 출고는 묶음 전체만
 * 취소하고 납품도 취소된다. 성공하면 새 취소 처리의 상세로 간다.
 */
export function ReversalDialog({
  open,
  transaction,
  onClose,
}: {
  open: boolean;
  transaction: StockTransaction;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const canCorrect = useCan("RECORD_CORRECT");
  const lines = reversibleLines(transaction);
  const whole = WHOLE_ONLY[transaction.transactionType ?? ""];
  const opening = transaction.transactionType === "OPENING";
  const [selected, setSelected] = useState(() => new Set(lines.map((l) => l.id!)));
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // 고른 줄 중 아직 남은 줄만. 연 채 다시 읽어 와 다른 사람이 취소한 줄이 빠져도 맞게 센다.
  const picked = lines.filter((l) => selected.has(l.id!)).map((l) => l.id!);
  const all = picked.length === lines.length;

  const tooOld =
    !opening && !canCorrect && (transaction.businessDate ?? "") < daysBefore(today(), 7);
  const reasonError = !reason.trim() && "취소 사유를 넣어 주세요";
  const selectError = !whole && picked.length === 0 && "취소할 줄을 골라 주세요";

  /** 짝 줄은 함께 고르고 함께 뺀다(서버도 짝을 함께 취소한다). */
  function toggle(line: LedgerLine) {
    const group = line.pairId ? lines.filter((l) => l.pairId === line.pairId) : [line];
    const next = new Set(selected);
    const on = !selected.has(line.id!);
    for (const l of group) {
      if (on) next.add(l.id!);
      else next.delete(l.id!);
    }
    setSelected(next);
  }

  const reverse = useMutation({
    /** 보낸 줄을 variables에 남긴다. 응답을 잃은 뒤 다시 읽은 줄과 견준다. */
    mutationFn: async (sent: string[]) =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-transaction/{id}/reversal", {
          params: {
            path: { id: transaction.id! },
            header: { "Idempotency-Key": idempotency.key },
          },
          // 남은 줄을 전부 고르면 비워 보낸다(서버가 아직 취소되지 않은 줄 전부를 취소한다).
          body: {
            reason: reason.trim(),
            lineIds: whole || all ? [] : sent,
          },
        }),
      ),
    onSuccess: async (created) => {
      idempotency.renew();
      await afterReversal(queryClient);
      onClose();
      notify({ message: "처리를 취소했습니다" });
      navigate(`${TRANSACTIONS_PATH}/${created.id}`);
    },
    onError: idempotency.afterError,
  });

  // 연 채 다시 읽어 와 보니 남은 줄이 없다: 응답을 못 받은 취소가 반영됐거나 다른 사람이 취소했다. 묶음 전체만
  // 취소하는 유형은 줄을 보내지 않아 같은 버튼이 처음 결과를 받는다.
  const nothingLeft = !whole && lines.length === 0 && !reverse.isPending && !reverse.isSuccess;

  // 보낸 줄이 다시 읽은 목록에서 빠졌다: 그 취소가 반영됐거나 다른 사람이 취소했다. 남은 줄을 이어서 보내면
  // 취소하려던 것이 아닌 줄까지 취소될 수 있어 막는다.
  const sentGone =
    !whole && reverse.isError && reverse.variables.some((id) => !lines.some((l) => l.id === id));

  function submit() {
    setChecked(true);
    if (!reasonError && !selectError) reverse.mutate(picked);
    else focusInvalidSoon(box);
  }

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있다. 닫으면 뒤의 처리 상세를 다시 읽는다.
    if (reverse.isError) void afterReversal(queryClient);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        // 처음엔 남은 줄을 다 고른다. 줄을 빼기만 해도 넣은 것으로 본다.
        dirty: reason.trim() !== "" || !all,
        pending: reverse.isPending,
      })}
      aria-labelledby="reversal-title"
      maxWidth="md"
      fullWidth
    >
      <DialogTitle id="reversal-title">처리 취소</DialogTitle>
      <DialogContent ref={box}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {nothingLeft ? (
            <Alert severity="info">이미 모두 취소된 처리입니다</Alert>
          ) : sentGone ? (
            <Alert severity="info">
              보낸 줄 가운데 이미 취소된 줄이 있습니다. 남은 줄도 취소하려면 닫고 다시 열어 주세요.
            </Alert>
          ) : (
            reverse.isError && <ReversalError error={reverse.error} onLeave={close} />
          )}
          <Typography>
            {transaction.transactionNo}의 줄을 지우지 않고 반대 수량으로 기록합니다. 처리 날짜는
            원래 처리 날짜({transaction.businessDate})입니다.
          </Typography>
          {tooOld && (
            <Alert severity="warning">
              7일보다 지난 처리는 기록 정정 권한이 있어야 취소할 수 있습니다.
            </Alert>
          )}
          {whole ? (
            <Alert severity="info">{whole}</Alert>
          ) : (
            <Stack role="group" aria-label="취소할 줄">
              {lines.map((line) => (
                <FormControlLabel
                  key={line.id}
                  control={
                    <Checkbox checked={selected.has(line.id!)} onChange={() => toggle(line)} />
                  }
                  label={lineText(line)}
                />
              ))}
              {lines.some((l) => l.pairId) && (
                <Typography variant="body2" color="text.secondary">
                  나가는 줄과 들어오는 줄은 짝이라 함께 취소됩니다.
                </Typography>
              )}
              {checked && selectError && !nothingLeft && !sentGone && (
                <Typography variant="body2" color="error">
                  {selectError}
                </Typography>
              )}
            </Stack>
          )}
          <TextField
            label="취소 사유"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={checked && !!reasonError}
            helperText={checked && reasonError ? reasonError : undefined}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={reverse.isPending}>
          닫기
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={tooOld || nothingLeft || sentGone || reverse.isPending}
          onClick={submit}
        >
          처리 취소
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function lineText(line: LedgerLine): string {
  const where = `${line.location?.locationCode ?? ""} ${line.location?.locationName ?? ""}`.trim();
  const serial = line.equipment ? ` ${serialLabel(line.equipment.serialNo)}` : "";
  return `${line.lineNo}번 줄: ${line.itemCodeSnapshot} ${line.productNameSnapshot} · ${where} · ${signed(line.quantityDelta)}${serial}`;
}

interface ReversalDetails {
  reason?: string;
  lineIds?: string[];
  transactions?: { id: string; transactionNo: string; transactionType: string }[];
}

/** REVERSAL_NOT_ALLOWED는 이유(details.reason)별로 안내한다(API "처리 취소"). */
function ReversalError({ error, onLeave }: { error: unknown; onLeave: () => void }) {
  if (!(error instanceof ApiError && error.code === "REVERSAL_NOT_ALLOWED")) {
    return <WorkError error={error} />;
  }
  const d = (error.details ?? {}) as ReversalDetails;
  switch (d.reason) {
    case "LATER_TRANSACTIONS":
      return (
        <Alert severity="error">
          이 처리 뒤에 같은 장비를 움직인 처리가 있습니다. 뒤 처리부터 취소해 주세요.
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {d.transactions?.map((t) => (
              <li key={t.id}>
                <Link to={`${TRANSACTIONS_PATH}/${t.id}`} onClick={onLeave}>
                  {t.transactionNo}
                </Link>{" "}
                ({transactionTypeLabel(t.transactionType)})
              </li>
            ))}
          </ul>
        </Alert>
      );
    case "ALREADY_REVERSED":
      return (
        <Alert severity="error">
          이미 취소된 줄이 있습니다. 다른 사람이 먼저 취소했을 수 있으니 다시 열어 확인해 주세요.
        </Alert>
      );
    case "WHOLE_TRANSACTION_ONLY":
      return <Alert severity="error">이 처리는 묶음 전체만 취소할 수 있습니다.</Alert>;
    case "RETURNED":
      return (
        <Alert severity="error">
          반품을 받은 출고는 취소할 수 없습니다. 그 반품 처리를 먼저 취소해 주세요.
        </Alert>
      );
    case "SUPPLIER_RETURNED":
      return (
        <Alert severity="error">
          이 입고에서 공급사에 반품한 수량이 있어 취소할 수 없습니다. 공급사 반품을 먼저 취소해
          주세요.
        </Alert>
      );
    case "LOAN_SETTLED":
      return (
        <Alert severity="error">
          이 처리로 받거나 내보낸 대차 품목을 이미 정산해 취소할 수 없습니다. 정산을 먼저 취소해
          주세요.
        </Alert>
      );
    case "TRADE_LINE_REMAINING":
      return (
        <Alert severity="error">
          그 뒤 같은 문서 품목을 다시 처리해 잔량이 모자라 되돌릴 수 없습니다. 뒤 처리를 먼저
          취소하거나 문서를 고쳐 주세요.
        </Alert>
      );
    case "NOT_POSTED":
      return (
        <Alert severity="error">
          확정되지 않은 처리라 취소할 것이 없습니다. 승인 대기이거나 반려된 처리는 재고가 움직이지
          않았습니다.
        </Alert>
      );
    case "REVERSAL_LINE":
      return <Alert severity="error">취소 처리는 다시 취소할 수 없습니다.</Alert>;
    default:
      return <WorkError error={error} />;
  }
}
