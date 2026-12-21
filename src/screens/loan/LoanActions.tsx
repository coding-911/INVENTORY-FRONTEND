import { Alert, Button, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterLoanChange, afterLoanSettle } from "../../api/invalidation";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { type CheckPlace, MIN_DATE, useIdempotencyKey } from "../common/work";
import { useLeaveDeleted } from "../common/trail";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import { LOANS_PATH, type Loan, type LoanSettlement } from "./loans";

// 오류로 끝난 요청도 반영됐을 수 있어, 그 대화상자를 닫을 때 성공했을 때와 같은 화면을 다시 읽는다. version은 대화상자를
// 연 때의 것을 보낸다. 연 동안 화면을 다시 읽어 와도 바꾸지 않아, 다른 사람이 먼저 고쳤으면 충돌로 안다.

/**
 * 여기 동작(기한·승인 요청·삭제·되살리기·재고 없는 정산의 취소)은 처리 묶음을 만들지 않는다. 응답을 잃으면 대차 상세에서
 * 본다(지운 문서도 상세가 보인다).
 */
export function loanCheck(id: string): CheckPlace {
  return { label: "대차 상세", to: `${LOANS_PATH}/${id}` };
}

/**
 * 기한 바꾸기 (STOCK_OPERATE, 진행 중인 문서). 기한은 바로 바뀌고 사유가 변경 이력에 남으며, 고른 사람에게 사후 확인 요청이
 * 간다. 확인 전인 기한 변경 요청이 있으면 서버는 새 요청을 만들지 않고 그 요청에서 이 변경도 함께 확인하므로, 확인자를 고르지
 * 않고 그 요청의 확인자를 알린다(서버가 확인자를 꼭 받으므로 그 확인자를 보낸다). 그 확인자가 그 사이 승인 권한을 잃어
 * 서버가 확인자를 거절하면(`reviewerId` 오류) 확인자 칸을 보인다. 서버는 그래도 기다리는 요청을 그대로 쓰므로(확인자도
 * 그대로, 새로 고른 사람에게 알림 없음) 그렇게 알리고, 고른 사람은 서버 검사를 지나는 데만 쓴다.
 */
export function DueDateButton({ loan, title }: { loan: Loan; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const [open, setOpen] = useState(false);
  // 연 때의 문서
  const [opened, setOpened] = useState(loan);
  const [dueDate, setDueDate] = useState("");
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [checked, setChecked] = useState(false);
  // 기다리는 요청의 확인자를 서버가 거절해 확인자를 직접 고른다.
  const [pickReviewer, setPickReviewer] = useState(false);
  // 연 때 확인 전인 기한 변경 요청(그 확인자가 이 변경도 확인한다).
  const waiting = opened.reviews?.find(
    (r) => r.requestType === "LOAN_DUE_CHANGE" && r.status === "PENDING" && r.reviewer?.id,
  );
  const joinWaiting = !!waiting && !pickReviewer;
  const reviewerId = joinWaiting ? waiting.reviewer?.id : reviewer?.id;
  const change = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/due-date", {
          params: { path: { id: loan.id! } },
          body: { dueDate, reason, reviewerId, version: opened.version! },
        }),
      ),
    onSuccess: async () => {
      await afterLoanChange(queryClient, loan.id);
      setOpen(false);
      notify({ message: `${title} 기한을 바꿨습니다` });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fieldErrors.some((e) => e.field === "reviewerId")) {
        setPickReviewer(true);
      }
    },
  });
  const serverDateError =
    change.error instanceof ApiError
      ? change.error.fieldErrors.find((e) => e.field === "dueDate")?.message
      : undefined;
  const dateError = checked && !dueDate ? "새 기한을 넣어 주세요" : serverDateError;
  const reviewerMissing = checked && !reviewerId;
  // 기다리는 요청의 확인자가 거절됐다: 아래 안내가 대신 말하므로 서버 문구(승인자: …)는 감춘다.
  const waitingRejected =
    !!waiting &&
    pickReviewer &&
    change.error instanceof ApiError &&
    change.error.fieldErrors.some((e) => e.field === "reviewerId");

  function start() {
    change.reset();
    setOpened(loan);
    setDueDate(loan.dueDate ?? "");
    setReviewer(null);
    setChecked(false);
    setPickReviewer(false);
    setOpen(true);
  }

  return (
    <>
      <Button variant="outlined" onClick={start} aria-label={`${title} 기한 바꾸기`}>
        기한 바꾸기
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 기한 바꾸기`}
        confirmLabel="기한 바꾸기"
        closeLabel="취소"
        reason={{ label: "사유", required: true }}
        pending={change.isPending}
        error={serverDateError || waitingRejected ? undefined : change.error}
        check={loanCheck(loan.id!)}
        dirty={reviewer !== null || dueDate !== (opened.dueDate ?? "")}
        invalid={!dueDate || !reviewerId}
        onInvalid={() => setChecked(true)}
        onConfirm={(reason) => change.mutate(reason)}
        onClose={() => {
          setOpen(false);
          if (change.isError) void afterLoanChange(queryClient, loan.id);
        }}
      >
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>
            지금 기한: {loan.dueDate ?? "없음"}.{" "}
            {waiting
              ? "기한은 바로 바뀝니다."
              : "기한은 바로 바뀌고, 고른 사람이 나중에 확인합니다."}
          </Typography>
          {joinWaiting && (
            <Alert severity="info">
              확인 대기 중인 요청(확인자 {waiting.reviewer?.name})에서 이 변경도 함께 확인합니다.
            </Alert>
          )}
          {waiting && pickReviewer && (
            <Alert severity="warning">
              확인 대기 중인 요청의 확인자({waiting.reviewer?.name})는 지금 승인 권한이 없습니다. 이
              변경은 그 요청에 함께 남고, 승인 권한이 있는 사람 누구나 승인함에서 확인할 수
              있습니다. 저장하려면 승인 권한이 있는 사람을 한 명 골라 주세요.
            </Alert>
          )}
          <TextField
            type="date"
            label="새 기한"
            required
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            error={!!dateError}
            helperText={dateError}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
          />
          {!joinWaiting && (
            <ApproverPicker
              label="확인자"
              value={reviewer}
              onChange={setReviewer}
              error={reviewerMissing}
              helperText={
                reviewerMissing
                  ? "확인자를 골라 주세요"
                  : waiting
                    ? "기다리는 요청의 확인자는 바뀌지 않고, 알림도 가지 않습니다"
                    : "고른 사람에게 확인 요청 알림이 갑니다"
              }
            />
          )}
        </Stack>
      </ConfirmDialog>
    </>
  );
}

/** 대여 승인 요청 (STOCK_OPERATE). 반려됐거나 삭제·복구로 요청이 닫힌 대여만 다시 요청한다. */
export function ApprovalRequestButton({ loan, title }: { loan: Loan; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(loan.version!);
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [checked, setChecked] = useState(false);
  const reviewerMissing = checked && !reviewer;
  const request = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/approval-request", {
          params: { path: { id: loan.id! } },
          body: { reviewerId: reviewer?.id, version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      await afterLoanChange(queryClient, loan.id);
      setOpen(false);
      notify({ message: `${title} 승인을 요청했습니다` });
    },
  });

  function start() {
    request.reset();
    setOpenedVersion(loan.version!);
    setReviewer(null);
    setChecked(false);
    setOpen(true);
  }

  return (
    <>
      <Button variant="contained" onClick={start} aria-label={`${title} 승인 요청`}>
        승인 요청
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 승인 요청`}
        confirmLabel="승인 요청"
        closeLabel="취소"
        pending={request.isPending}
        error={request.error}
        check={loanCheck(loan.id!)}
        dirty={reviewer !== null}
        invalid={!reviewer}
        onInvalid={() => setChecked(true)}
        onConfirm={() => request.mutate()}
        onClose={() => {
          setOpen(false);
          if (request.isError) void afterLoanChange(queryClient, loan.id);
        }}
      >
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>대여는 승인을 받아야 내보낼 수 있습니다.</Typography>
          <ApproverPicker
            value={reviewer}
            onChange={setReviewer}
            error={reviewerMissing}
            helperText={reviewerMissing ? "승인자를 골라 주세요" : undefined}
          />
        </Stack>
      </ConfirmDialog>
    </>
  );
}

/** 대차 문서 삭제 (STOCK_OPERATE). 받거나 내보내거나 정산한 문서는 지울 수 없다. 대기 중인 대여 승인 요청은 닫힌다. */
export function DeleteLoanButton({ loan, title }: { loan: Loan; title: string }) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 상세에 열려 있는 다른 폼(대여료)의 넣던 값은 문서와 함께 지운다. 묻지 않고 온 곳으로 간다.
  const leave = useLeaveDeleted(LOANS_PATH);
  const release = useLeaveGuard(false);
  const [open, setOpen] = useState(false);
  const [openedVersion, setOpenedVersion] = useState(loan.version!);
  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/api/v1/loan/{id}", {
          params: { path: { id: loan.id! } },
          body: { version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      await afterLoanChange(queryClient, loan.id);
      setOpen(false);
      notify({ message: `${title} 문서를 삭제했습니다` });
      release();
      leave();
    },
  });

  return (
    <>
      <Button
        color="error"
        variant="outlined"
        onClick={() => {
          remove.reset();
          setOpenedVersion(loan.version!);
          setOpen(true);
        }}
        aria-label={`${title} 삭제`}
      >
        삭제
      </Button>
      <ConfirmDialog
        open={open}
        title={`${title} 삭제`}
        confirmLabel="삭제"
        destructive
        pending={remove.isPending}
        error={remove.error}
        check={loanCheck(loan.id!)}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          setOpen(false);
          if (remove.isError) void afterLoanChange(queryClient, loan.id);
        }}
      >
        <Typography>
          문서를 지웁니다. 지운 문서는 목록에 나오지 않고 삭제된 문서에서 되살릴 수 있습니다.
          {loan.approval?.status === "PENDING" &&
            " 대기 중인 승인 요청은 닫히고, 되살리면 다시 요청해야 합니다."}
        </Typography>
      </ConfirmDialog>
    </>
  );
}

/** 삭제된 대차 문서 되살리기 (STOCK_OPERATE). S-72와 S-96에서 쓴다. */
export function RestoreLoanButton({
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
        await api.POST("/api/v1/loan/{id}/restore", {
          params: { path: { id } },
          body: { version: openedVersion },
        }),
      ),
    onSuccess: async () => {
      await afterLoanChange(queryClient, id);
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
        check={loanCheck(id)}
        onConfirm={() => restore.mutate()}
        onClose={() => {
          setOpen(false);
          if (restore.isError) void afterLoanChange(queryClient, id);
        }}
      >
        <Typography>
          지우기 전 상태 그대로 목록에 다시 나옵니다. 삭제할 때 닫힌 대여 승인 요청은 다시 요청해야
          합니다.
        </Typography>
      </ConfirmDialog>
    </>
  );
}

/**
 * 정산 취소 (STOCK_OPERATE). 재고 없이 한 정산(이미 납품한 것의 매입 전환)만 여기서 취소한다. 재고가 움직인 정산은 그 처리를
 * 처리 이력에서 취소한다(서버는 REVERSAL_NOT_ALLOWED). 정산 수량·문서 상태·거래 문서 처리 수량이 되돌아간다.
 */
export function SettlementCancelButton({
  loan,
  settlement,
  label,
}: {
  loan: Loan;
  settlement: LoanSettlement;
  label: string;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const idempotency = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: async (reason: string) =>
      unwrap(
        await api.POST("/api/v1/loan/{id}/settlements/{settlementId}/cancel", {
          params: {
            path: { id: loan.id!, settlementId: settlement.id! },
            header: { "Idempotency-Key": idempotency.key },
          },
          body: { reason },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterLoanSettle(queryClient, loan.id!);
      setOpen(false);
      notify({ message: `${label} 정산을 취소했습니다` });
    },
    onError: idempotency.afterError,
  });

  return (
    <>
      <Button
        size="small"
        onClick={() => {
          cancel.reset();
          setOpen(true);
        }}
        aria-label={`${label} 정산 취소`}
      >
        정산 취소
      </Button>
      <ConfirmDialog
        open={open}
        title={`${label} 정산 취소`}
        confirmLabel="정산 취소"
        reason={{ label: "사유", required: true }}
        pending={cancel.isPending}
        error={cancel.error}
        check={loanCheck(loan.id!)}
        onConfirm={(reason) => cancel.mutate(reason)}
        onClose={() => {
          setOpen(false);
          if (cancel.isError) void afterLoanSettle(queryClient, loan.id!);
        }}
      >
        <Typography sx={{ pt: 1 }}>
          {settlement.settledDate}에 정산한 {formatQuantity(settlement.quantity)}개를 되돌립니다.
          정산 수량이 줄고
          {settlement.tradeDocument
            ? ` ${settlement.tradeDocument.documentNo}의 처리 수량도 줄어듭니다.`
            : ""}
        </Typography>
      </ConfirmDialog>
    </>
  );
}
