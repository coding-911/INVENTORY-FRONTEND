import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterWarrantyChange } from "../../api/invalidation";
import { WARRANTY_BASES, type Warranty, type WarrantyBasis } from "./warranties";
import { dialogClose } from "../common/dialog";
import { onInvalid } from "../common/focus";
import { useNotice } from "../common/notice";
import { MIN_DATE, preventEnterSubmit, SaveButton, sentLineLabel, WorkError } from "../common/work";

const fieldLabel = sentLineLabel(undefined, {
  startDate: "시작일",
  endDate: "만료일",
  basis: "시작 기준",
  note: "비고",
});

/**
 * 장비 보증 넣기·고치기 (S-46, STOCK_OPERATE). 보낸 값으로 바꾼다(비운 날짜·비고는 지운다). 두 날짜가 다 있으면
 * 확인됨, 하나라도 없으면 미확인. 비어 있던 날짜를 처음 채울 때는 사유가 없어도 되고, 이미 넣은 날짜를 바꾸거나
 * 지우면 사유가 있어야 한다(#75). 연장 보증은 만료일을 늦추고 사유를 남긴다. 날짜 변경은 변경 이력에 남는다.
 */
export function WarrantyDialog({
  open,
  equipmentId,
  warranty: latest,
  onClose,
}: {
  open: boolean;
  equipmentId: string;
  warranty: Warranty;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 연 때의 보증. 열려 있는 동안 다시 읽어 와도 이것과 비교하고 이 version을 보낸다(다른 사람의 변경을 덮지 않게).
  // 화면이 열 때마다 새로 그리므로 마운트 때가 연 때다.
  const [warranty] = useState(latest);
  const [startDate, setStartDate] = useState(warranty.startDate ?? "");
  const [endDate, setEndDate] = useState(warranty.endDate ?? "");
  const [basis, setBasis] = useState<WarrantyBasis>(
    (warranty.basis as WarrantyBasis | undefined) ?? "DELIVERY",
  );
  const [note, setNote] = useState(warranty.note ?? "");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);

  const changesEntered =
    (!!warranty.startDate && warranty.startDate !== startDate) ||
    (!!warranty.endDate && warranty.endDate !== endDate);
  const changed =
    startDate !== (warranty.startDate ?? "") ||
    endDate !== (warranty.endDate ?? "") ||
    basis !== (warranty.basis ?? "DELIVERY") ||
    note.trim() !== (warranty.note ?? "");
  const orderError =
    !!startDate && !!endDate && endDate < startDate && "만료일이 시작일보다 앞섭니다";
  const reasonError =
    changesEntered && !reason.trim() && "넣어 둔 날짜를 바꾸거나 지우는 사유를 넣어 주세요";

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/equipment/{id}/warranty", {
          params: { path: { id: equipmentId } },
          body: {
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            basis,
            note: note.trim() || undefined,
            reason: reason.trim() || undefined,
            // 보증 기록이 없던 장비는 version이 없다(서버가 새로 만든다).
            version: warranty.version,
          },
        }),
      ),
    onSuccess: async () => {
      await afterWarrantyChange(queryClient, equipmentId);
      notify({ message: "보증을 저장했습니다" });
      onClose();
    },
  });
  const serverReason =
    save.error instanceof ApiError
      ? save.error.fieldErrors.find((e) => e.field === "reason")?.message
      : undefined;

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있어 이 화면을 다시 읽는다.
    if (save.isError) void afterWarrantyChange(queryClient, equipmentId);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (orderError || reasonError) onInvalid(undefined, event);
    else save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        dirty: changed || note !== (warranty.note ?? "") || reason.trim() !== "",
        pending: save.isPending,
      })}
      aria-labelledby="warranty-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="warranty-title">
        {warranty.version == null ? "보증 넣기" : "보증 고치기"}
      </DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="warranty-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          onSubmit={submit}
          onKeyDown={preventEnterSubmit}
        >
          {save.isError && !serverReason && (
            <WorkError error={save.error} fieldLabel={fieldLabel} />
          )}
          <Stack direction="row" spacing={2}>
            <TextField
              label="시작일"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
              sx={{ width: 200 }}
            />
            <TextField
              label="만료일"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={checked && !!orderError}
              helperText={checked && orderError ? orderError : undefined}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
              sx={{ width: 200 }}
            />
          </Stack>
          <TextField
            select
            label="시작 기준"
            value={basis}
            onChange={(e) => setBasis(e.target.value as WarrantyBasis)}
            sx={{ width: 200 }}
          >
            {WARRANTY_BASES.map((b) => (
              <MenuItem key={b.value} value={b.value}>
                {b.label}
              </MenuItem>
            ))}
          </TextField>
          {changesEntered && (
            <TextField
              label="바꾸는 사유"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={(checked && !!reasonError) || !!serverReason}
              helperText={(checked && reasonError) || serverReason || "예: 연장 보증 계약서 확인"}
            />
          )}
          <TextField
            label="비고"
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Alert severity="info">
            두 날짜를 다 넣으면 확인됨, 하나라도 비우면 미확인입니다.
            {warranty.inheritedFrom && " 이어받은 보증을 고쳐도 원래 장비의 보증은 그대로입니다."}
          </Alert>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SaveButton
          form="warranty-form"
          error={save.error}
          onReload={close}
          busy={save.isPending}
          disabled={!changed}
        >
          저장
        </SaveButton>
      </DialogActions>
    </Dialog>
  );
}
