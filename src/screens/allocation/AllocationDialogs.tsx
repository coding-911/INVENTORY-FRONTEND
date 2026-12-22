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
  type ButtonProps,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { dialogClose } from "../common/dialog";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterAllocationChange } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { formatQuantity } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import {
  preventEnterSubmit,
  SaveButton,
  sentLineLabel,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { LoanPicker, type LoanChoice } from "../loan/LoanPicker";
import { allocationPath, onlyShrinks, usedWord, type Allocation } from "./allocations";

// S-50 배정 상세의 동작(STOCK_OPERATE): 수량·비고 바꾸기, 다른 프로젝트·차입 상환으로 옮기기, 해제. 활성 배정만 된다.
// 사유는 이력에 남는다(비워도 된다). 화면이 열 때마다 새로 그리고, 모두 중복 요청 키와 연 때의 version을 보낸다.
// 연 동안 다시 읽어 와도 같은 버튼은 같은 요청을 보내고, 다시 열면 새 키와 지금 version으로 시작한다.
// 오류로 끝난 요청도 반영됐을 수 있어, 그 대화상자를 닫을 때 성공했을 때와 같은 화면을 다시 읽는다.

export type AllocationAction = "change" | "move" | "release";

const fieldLabel = sentLineLabel(undefined, { loanDocumentId: "차입 문서", note: "비고" });

/** 대화상자 틀. 다른 사람이 먼저 고쳤으면(VERSION_CONFLICT) 보내기 대신 다시 불러오기(닫는 것과 같다)를 보여 준다. */
function ActionDialog({
  allocationId,
  open,
  title,
  action,
  closeLabel,
  color,
  unchanged = false,
  busy,
  dirty,
  error,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  action: string;
  closeLabel: string;
  color?: ButtonProps["color"];
  /** 보낼 것이 없음. 보내기 버튼을 막는다. */
  unchanged?: boolean;
  /** 보내는 중. 닫지 않는다. */
  busy: boolean;
  /** 넣은 내용이 있음. Esc로 닫지 않는다. */
  dirty: boolean;
  error: unknown;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
  allocationId: string;
}) {
  const queryClient = useQueryClient();

  function close() {
    onClose();
    if (error) void afterAllocationChange(queryClient);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty, pending: busy })}
      fullWidth
      maxWidth="sm"
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(e);
        }}
        onKeyDown={preventEnterSubmit}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          {!!error && (
            <Box sx={{ mb: 2 }}>
              {/* 배정은 처리 이력에 남지 않는다. 바꾼 것은 배정 상세의 이력에 보인다. */}
              <WorkError
                error={error}
                fieldLabel={fieldLabel}
                check={{ label: "배정 상세", to: allocationPath(allocationId) }}
              />
            </Box>
          )}
          <Stack spacing={2} sx={{ pt: 1 }}>
            {children}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>
            {closeLabel}
          </Button>
          <SaveButton error={error} onReload={close} busy={busy} disabled={unchanged} color={color}>
            {action}
          </SaveButton>
        </DialogActions>
      </form>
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
 * 배정 가능 수량을 넘을 수 없고 보유 재고 배정만 늘린다. 검수 대기·발주 예정 배정은 줄이기만 되므로 큰 값은 보내기 전에
 * 칸에서 막는다(U5-19). 장비 배정은 수량이 1로 고정이라 비고만 바꾼다.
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
  const notify = useNotice();
  // 연 때의 값. 열려 있는 동안 다시 읽어 와도 이것과 비교하고 이 version을 보낸다(다른 사람의 변경을 되돌리지 않게).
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
  const shrinkOnly = onlyShrinks(allocation.sourceType);
  const quantityChanged = !byEquipment && quantity !== base.quantity;
  const noteChanged = note.trim() !== base.note;
  // 줄이기만 되는 배정을 늘리면 넣는 즉시 알린다(저장한 뒤 서버 오류로 알게 하지 않는다).
  const grows =
    shrinkOnly &&
    quantityChanged &&
    !quantityProblem(quantity) &&
    Number(quantity) > Number(base.quantity);
  const quantityError = quantityChanged
    ? (quantityProblem(quantity) ??
      (Number(quantity) < consumed
        ? `${used}된 수량(${formatQuantity(consumed)})보다 적게 줄일 수 없습니다`
        : grows
          ? "줄이기만 됩니다. 더 필요하면 새로 배정해 주세요"
          : undefined))
    : undefined;
  const ends = quantityChanged && !quantityError && Number(quantity) === consumed;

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
      notify({ message: "배정을 바꿨습니다" });
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <ActionDialog
      allocationId={allocation.id!}
      open={open}
      title="배정 수량·비고 바꾸기"
      action="저장"
      closeLabel="취소"
      unchanged={!quantityChanged && !noteChanged}
      busy={change.isPending}
      dirty={quantityChanged || noteChanged || reason.trim() !== ""}
      error={change.error}
      onClose={onClose}
      onSubmit={(e) => {
        setChecked(true);
        if (quantityError) onInvalid(undefined, e);
        else change.mutate();
      }}
    >
      <NumberField
        label="배정 수량"
        unit={allocation.product?.unit}
        required={!byEquipment}
        value={quantity}
        disabled={byEquipment}
        onChange={(e) => setQuantity(e.target.value)}
        error={(checked || grows) && !!quantityError}
        helperText={
          byEquipment
            ? "장비 배정은 수량을 바꿀 수 없습니다"
            : (checked || grows) && quantityError
              ? quantityError
              : ends
                ? `저장하면 이 배정은 끝납니다(${used} ${formatQuantity(consumed)})`
                : `${used} ${formatQuantity(consumed)}${shrinkOnly ? " · 줄이기만 됩니다" : ""}`
        }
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
  allocation: current,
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
  // 연 때의 배정.
  const [allocation] = useState(current);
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
      : (quantityProblem(quantity) ??
        (Number(quantity) > remaining
          ? `남은 수량(${formatQuantity(remaining)})보다 많이 옮길 수 없습니다`
          : undefined));
  // 옮긴 뒤 이 배정에 남는 수량. 비우면(장비 배정은 늘) 남은 전부를 옮긴다.
  const left = quantity === "" || quantityError ? 0 : remaining - Number(quantity);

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
      allocationId={allocation.id!}
      open={open}
      title="다른 대상으로 옮기기"
      action="옮기기"
      closeLabel="취소"
      busy={move.isPending}
      dirty={repay || project !== null || loan !== null || quantity !== "" || reason.trim() !== ""}
      error={move.error}
      onClose={onClose}
      onSubmit={(e) => {
        setChecked(true);
        if (projectError || quantityError) onInvalid(undefined, e);
        else move.mutate();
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
          required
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
          required
          noStock
          value={project}
          onChange={setProject}
          error={checked && !!projectError}
          helperText={checked ? projectError : undefined}
        />
      )}
      {!byEquipment && (
        <NumberField
          label="옮길 수량"
          unit={current.product?.unit}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          error={checked && !!quantityError}
          helperText={
            checked && quantityError
              ? quantityError
              : `비우면 남은 ${formatQuantity(remaining)} 전부를 옮깁니다`
          }
        />
      )}
      {!quantityError && (
        <DialogContentText aria-live="polite">
          {left > 0
            ? `옮긴 뒤 이 배정에 남는 수량 ${formatQuantity(left)}개`
            : "이 배정은 옮김으로 끝납니다"}
        </DialogContentText>
      )}
      <ReasonField value={reason} onChange={setReason} />
    </ActionDialog>
  );
}

/**
 * 해제. 남은 수량을 풀고, 소진된 수량은 그대로 남는다. 되돌릴 수 없다(다시 배정한다). 풀린 물건이 어떻게 되는지는 출처마다
 * 다르다(U5-19): 보유 재고는 배정 가능 수량으로, 검수 대기는 검수 대기 재고로 남고, 발주 예정은 발주 잔량이 그대로다.
 */
export function ReleaseDialog({
  open,
  allocation: current,
  onClose,
}: {
  open: boolean;
  allocation: Allocation;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const notify = useNotice();
  // 연 때의 배정.
  const [allocation] = useState(current);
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
      notify({ message: "배정을 해제했습니다" });
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <ActionDialog
      allocationId={allocation.id!}
      open={open}
      title="배정 해제"
      action="해제"
      closeLabel="닫기"
      color="error"
      busy={release.isPending}
      dirty={reason.trim() !== ""}
      error={release.error}
      onClose={onClose}
      onSubmit={() => release.mutate()}
    >
      <DialogContentText>
        남은 {formatQuantity(allocation.remainingQuantity)}개를 풉니다. {releaseResult(allocation)}{" "}
        {usedWord(allocation.sourceType)}된 수량은 그대로 남고, 해제는 되돌릴 수 없습니다.
      </DialogContentText>
      <ReasonField value={reason} onChange={setReason} />
    </ActionDialog>
  );
}

/** 해제한 뒤 풀린 수량이 어떻게 되는지(출처별). */
function releaseResult(a: Allocation): string {
  if (a.sourceType === "RECEIVED") return "물건은 검수 대기 재고로 남습니다.";
  if (a.sourceType === "PLANNED") {
    const whose = a.target?.type === "LOAN_REPAY" ? "이 차입 상환" : "이 프로젝트";
    return `발주 잔량은 그대로이고 ${whose} 몫만 풉니다.`;
  }
  return "배정 가능 수량으로 돌아갑니다.";
}
