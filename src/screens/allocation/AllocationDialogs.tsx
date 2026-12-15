import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { dialogClose } from "../common/dialog";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterAllocationChange, allocationKeys } from "../../api/invalidation";
import { useIdempotencyKey, WorkError } from "../common/work";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { LoanPicker, type LoanChoice } from "../loan/LoanPicker";
import { usedWord, type Allocation } from "./allocations";

// S-50 배정 상세의 동작(STOCK_OPERATE): 수량·비고 바꾸기, 다른 프로젝트·차입 상환으로 옮기기, 해제. 활성 배정만 된다.
// 모두 중복 요청 키와 받은 version을 보낸다. 사유는 이력에 남는다(비워도 된다).

export type AllocationAction = "change" | "move" | "release";

const FIELD_LABELS: Record<string, string> = {
  quantity: "수량",
  projectId: "프로젝트",
  note: "비고",
  reason: "사유",
};
const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;

const POSITIVE = /^[1-9]\d*$/;

/** 대화상자 틀. 다른 사람이 먼저 고쳤으면(VERSION_CONFLICT) 보내기 대신 다시 불러오기를 보여 준다. */
function ActionDialog({
  open,
  title,
  allocationId,
  action,
  danger = false,
  pending,
  busy,
  dirty,
  error,
  onClose,
  onSubmit,
  onExited,
  children,
}: {
  open: boolean;
  title: string;
  allocationId: string;
  action: string;
  danger?: boolean;
  /** 보내기 버튼을 막는다(보내는 중이거나 보낼 것이 없음). */
  pending: boolean;
  /** 보내는 중. 닫지 않는다. */
  busy: boolean;
  /** 넣은 내용이 있음. Esc로 닫지 않는다. */
  dirty: boolean;
  error: unknown;
  onClose: () => void;
  onSubmit: () => void;
  onExited: () => void;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const conflict = error instanceof ApiError && error.code === "VERSION_CONFLICT";
  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty, pending: busy })}
      fullWidth
      maxWidth="sm"
      slotProps={{ transition: { onExited } }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {!!error && (
          <Box sx={{ mb: 2 }}>
            <WorkError error={error} fieldLabel={fieldLabel} />
          </Box>
        )}
        <Stack spacing={2} sx={{ pt: 1 }}>
          {children}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        {conflict ? (
          <Button
            onClick={() => {
              onClose();
              void queryClient.invalidateQueries({ queryKey: allocationKeys.detail(allocationId) });
            }}
          >
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button
            variant="contained"
            color={danger ? "error" : "primary"}
            disabled={pending}
            onClick={onSubmit}
          >
            {action}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <TextField
      label="사유"
      multiline
      minRows={2}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      helperText="이력에 남습니다"
    />
  );
}

/**
 * 수량·비고 바꾸기. 소진된 수량보다 적게 줄일 수 없고(INV-37), 소진된 수량과 같아지면 소진으로 끝난다. 늘리면
 * 배정 가능 수량을 넘을 수 없고 보유 재고 배정만 늘린다. 장비 배정은 수량이 1로 고정이라 비고만 바꾼다.
 */
export function ChangeDialog({
  open,
  allocation,
  onClose,
}: {
  open: boolean;
  allocation: Allocation;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  // 연 때의 값. 열려 있는 동안 다시 읽어 와도 이것과 비교하고 이 version을 보낸다(다른 사람의 변경을 되돌리지 않게).
  // 화면이 열 때마다 새로 그리므로 마운트 때가 연 때다.
  const [base] = useState(() => ({
    quantity: String(allocation.quantity ?? ""),
    note: allocation.note ?? "",
    version: allocation.version!,
  }));
  const [quantity, setQuantity] = useState(base.quantity);
  const [note, setNote] = useState(base.note);
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const byEquipment = !!allocation.equipment;
  const consumed = allocation.consumedQuantity ?? 0;
  const used = usedWord(allocation.sourceType);
  const quantityChanged = !byEquipment && quantity !== base.quantity;
  const noteChanged = note.trim() !== base.note;
  const quantityError = !POSITIVE.test(quantity)
    ? "1 이상의 수량을 넣어 주세요"
    : Number(quantity) < consumed
      ? `${used}된 수량(${consumed})보다 적게 줄일 수 없습니다`
      : undefined;

  const change = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/allocation/{id}", {
          params: { path: { id: allocation.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: {
            quantity: quantityChanged ? Number(quantity) : undefined,
            // 비고를 지우면 빈 문자열을 보낸다(서버가 비운다).
            note: noteChanged ? note.trim() : undefined,
            reason: reason.trim() || undefined,
            version: base.version,
          },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterAllocationChange(queryClient);
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <ActionDialog
      open={open}
      title="배정 수량·비고 바꾸기"
      allocationId={allocation.id!}
      action="저장"
      pending={change.isPending || (!quantityChanged && !noteChanged)}
      busy={change.isPending}
      dirty={quantityChanged || noteChanged || reason.trim() !== ""}
      error={change.error}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (!(quantityChanged && quantityError)) change.mutate();
      }}
      onExited={() => {
        setQuantity(base.quantity);
        setNote(base.note);
        setReason("");
        setChecked(false);
        change.reset();
      }}
    >
      <TextField
        label="배정 수량"
        value={quantity}
        disabled={byEquipment}
        onChange={(e) => setQuantity(e.target.value)}
        error={checked && quantityChanged && !!quantityError}
        helperText={
          byEquipment
            ? "장비 배정은 수량을 바꿀 수 없습니다"
            : checked && quantityChanged && quantityError
              ? quantityError
              : `${used} ${consumed}`
        }
        slotProps={{ htmlInput: { inputMode: "numeric" } }}
      />
      <TextField
        label="비고"
        multiline
        minRows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <ReasonField value={reason} onChange={setReason} />
    </ActionDialog>
  );
}

/**
 * 다른 대상으로 옮기기. 다른 프로젝트나 ① 현물로 갚을 차입의 상환(자사 소유 배정만, H6)으로 옮긴다. 남은 수량 안에서 옮길
 * 수량을 정한다(비우면 남은 전부, 장비 배정은 그 장비). 같은 출처·소유·장비로 새 배정이 생기고, 전부 옮기면 원래 배정은
 * 해제된다. 배정 가능 수량은 바뀌지 않는다.
 */
export function MoveDialog({
  open,
  allocation,
  onClose,
  onMoved,
}: {
  open: boolean;
  allocation: Allocation;
  onClose: () => void;
  onMoved: (to: Allocation) => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [project, setProject] = useState<ProjectChoice | null>(null);
  const [repay, setRepay] = useState(false);
  const [loan, setLoan] = useState<LoanChoice | null>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const byEquipment = !!allocation.equipment;
  const remaining = allocation.remainingQuantity ?? 0;
  const projectError = repay
    ? !loan
      ? "옮길 차입 문서를 골라 주세요"
      : loan.id === allocation.target?.loanDocument?.id
        ? "지금 배정된 차입 상환입니다"
        : undefined
    : !project
      ? "옮길 프로젝트를 골라 주세요"
      : project.id === allocation.target?.project?.id
        ? "지금 배정된 프로젝트입니다"
        : undefined;
  const quantityError =
    quantity === ""
      ? undefined
      : !POSITIVE.test(quantity)
        ? "1 이상의 수량을 넣어 주세요"
        : Number(quantity) > remaining
          ? `남은 수량(${remaining})보다 많이 옮길 수 없습니다`
          : undefined;

  const move = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/allocation/{id}/move", {
          params: { path: { id: allocation.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: {
            projectId: repay ? undefined : project!.id!,
            loanDocumentId: repay ? loan!.id! : undefined,
            quantity: quantity === "" ? undefined : Number(quantity),
            reason: reason.trim() || undefined,
            version: allocation.version!,
          },
        }),
      ),
    onSuccess: async (result) => {
      idempotency.renew();
      await afterAllocationChange(queryClient);
      onClose();
      if (result.to) onMoved(result.to);
    },
    onError: idempotency.afterError,
  });

  return (
    <ActionDialog
      open={open}
      title="다른 대상으로 옮기기"
      allocationId={allocation.id!}
      action="옮기기"
      pending={move.isPending}
      busy={move.isPending}
      dirty={project !== null || loan !== null || quantity !== "" || reason.trim() !== ""}
      error={move.error}
      onClose={onClose}
      onSubmit={() => {
        setChecked(true);
        if (!projectError && !quantityError) move.mutate();
      }}
      onExited={() => {
        setProject(null);
        setRepay(false);
        setLoan(null);
        setQuantity("");
        setReason("");
        setChecked(false);
        move.reset();
      }}
    >
      <RadioGroup
        row
        value={repay ? "repay" : "project"}
        onChange={(e) => setRepay(e.target.value === "repay")}
        aria-label="옮길 대상"
      >
        <FormControlLabel value="project" control={<Radio />} label="프로젝트" />
        <FormControlLabel
          value="repay"
          control={<Radio />}
          label="차입 상환"
          disabled={allocation.ownerType != null && allocation.ownerType !== "OWN"}
        />
      </RadioGroup>
      {repay ? (
        <LoanPicker
          label="옮길 차입 문서"
          direction="IN"
          methods={["IN_KIND"]}
          value={loan}
          onChange={setLoan}
          error={checked && !!projectError}
          helperText={checked && projectError ? projectError : "현물로 갚을 진행 중인 차입"}
        />
      ) : (
        <ProjectPicker
          label="옮길 프로젝트"
          noStock
          value={project}
          onChange={setProject}
          error={checked && !!projectError}
          helperText={checked ? projectError : undefined}
        />
      )}
      {!byEquipment && (
        <TextField
          label="옮길 수량"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          error={checked && !!quantityError}
          helperText={
            checked && quantityError ? quantityError : `비우면 남은 ${remaining} 전부를 옮깁니다`
          }
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
        />
      )}
      <ReasonField value={reason} onChange={setReason} />
    </ActionDialog>
  );
}

/** 해제. 남은 수량을 풀고, 소진된 수량은 그대로 남는다. 되돌릴 수 없다(다시 배정한다). */
export function ReleaseDialog({
  open,
  allocation,
  onClose,
}: {
  open: boolean;
  allocation: Allocation;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const [reason, setReason] = useState("");
  const release = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/allocation/{id}/release", {
          params: { path: { id: allocation.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { reason: reason.trim() || undefined, version: allocation.version! },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterAllocationChange(queryClient);
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <ActionDialog
      open={open}
      title="배정 해제"
      allocationId={allocation.id!}
      action="해제"
      danger
      pending={release.isPending}
      busy={release.isPending}
      dirty={reason.trim() !== ""}
      error={release.error}
      onClose={onClose}
      onSubmit={() => release.mutate()}
      onExited={() => {
        setReason("");
        release.reset();
      }}
    >
      <DialogContentText>
        남은 {allocation.remainingQuantity}개를 풀어 배정 가능 수량으로 돌립니다.{" "}
        {usedWord(allocation.sourceType)}된 수량은 그대로 남고, 해제는 되돌릴 수 없습니다.
      </DialogContentText>
      <ReasonField value={reason} onChange={setReason} />
    </ActionDialog>
  );
}
