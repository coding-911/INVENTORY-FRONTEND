import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterEquipmentChange } from "../../api/invalidation";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import { useCan } from "../../auth/can";
import { everDelivered, type Equipment } from "./equipment";
import { dialogClose } from "../common/dialog";
import { onInvalid } from "../common/focus";
import { useNotice } from "../common/notice";
import { preventEnterSubmit, SaveButton, sentLineLabel, WorkError } from "../common/work";

const fieldLabel = sentLineLabel(undefined, { reason: "바꾸는 사유" });

/**
 * 장비 시리얼·메모 수정 (S-46, STOCK_OPERATE). 미확인 시리얼을 채우면 확인된 시리얼이 된다. 확인된
 * 시리얼을 바꾸면 사유와 승인자가 필요하고, 누가 고치든 사후 확인 요청이 생겨 고른 승인자에게 알림이 간다. 고객에게 납품한 적 있는 장비의
 * 시리얼은 RECORD_CORRECT가 있어야 고친다(서버가 403, INV-61·77). 권한이 없으면 시리얼 칸을 잠그고 메모만 고친다.
 * 재고 수량은 바뀌지 않는다.
 */
export function EquipmentEditDialog({
  open,
  equipment: latest,
  onClose,
}: {
  open: boolean;
  equipment: Equipment;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  // 연 때의 장비. 열려 있는 동안 다시 읽어 와도 이것과 비교하고 이 version을 보낸다(다른 사람의 변경을 덮지 않게).
  // 화면이 열 때마다 새로 그리므로 마운트 때가 연 때다.
  const [equipment] = useState(latest);
  const [serialNo, setSerialNo] = useState(equipment.serialNo ?? "");
  const [note, setNote] = useState(equipment.note ?? "");
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [checked, setChecked] = useState(false);

  const confirmed = equipment.serialStatus === "CONFIRMED";
  // 납품한 적 있는 장비의 확인된 시리얼은 RECORD_CORRECT가 있어야 고친다. 서버가 막기 전에 칸을 잠가 둔다(INV-61).
  const canCorrect = useCan("RECORD_CORRECT");
  const serialLocked = confirmed && !canCorrect && everDelivered(equipment.events);
  const serialChanged = serialNo.trim() !== (equipment.serialNo ?? "");
  const noteChanged = note.trim() !== (equipment.note ?? "");
  const serialError = serialChanged && !serialNo.trim() && "시리얼을 비울 수 없습니다";
  const reasonError =
    confirmed && serialChanged && !reason.trim() && "시리얼을 바꾸는 사유를 넣어 주세요";
  const reviewerError = confirmed && serialChanged && !reviewer && "승인자를 골라 주세요";

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PATCH("/api/v1/equipment/{id}", {
          params: { path: { id: equipment.id! } },
          body: {
            serialNo: serialChanged ? serialNo.trim() : undefined,
            // 메모를 지우면 빈 문자열을 보낸다(서버가 비운다).
            note: noteChanged ? note.trim() : undefined,
            reason: reason.trim() || undefined,
            // 확인된 시리얼을 바꿀 때만 확인 요청이 생겨 승인자를 보낸다.
            reviewerId: confirmed && serialChanged ? reviewer?.id : undefined,
            version: equipment.version ?? 0,
          },
        }),
      ),
    onSuccess: async () => {
      await afterEquipmentChange(queryClient, equipment.id!);
      notify({ message: "시리얼·메모를 저장했습니다" });
      onClose();
    },
  });

  function close() {
    onClose();
    // 오류로 끝났어도 반영됐을 수 있어 이 화면을 다시 읽는다.
    if (save.isError) void afterEquipmentChange(queryClient, equipment.id!);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (serialError || reasonError || reviewerError) onInvalid(undefined, event);
    else save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        dirty:
          serialNo !== (equipment.serialNo ?? "") ||
          note !== (equipment.note ?? "") ||
          reason.trim() !== "",
        pending: save.isPending,
      })}
      aria-labelledby="equipment-edit-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="equipment-edit-title">시리얼·메모 수정</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="equipment-edit"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          onSubmit={submit}
          onKeyDown={preventEnterSubmit}
        >
          {save.isError && <WorkError error={save.error} fieldLabel={fieldLabel} />}
          <TextField
            label="시리얼"
            required={confirmed && !serialLocked}
            disabled={serialLocked}
            value={serialNo}
            onChange={(e) => setSerialNo(e.target.value)}
            error={checked && !!serialError}
            helperText={
              checked && serialError
                ? serialError
                : serialLocked
                  ? "납품한 장비의 시리얼은 기록 정정 권한자가 고칩니다"
                  : confirmed
                    ? "확인된 시리얼을 바꾸면 사후 확인 요청이 생깁니다"
                    : "미확인 시리얼입니다. 채우면 확인된 시리얼이 됩니다"
            }
          />
          {confirmed && serialChanged && (
            <>
              <TextField
                label="바꾸는 사유"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={checked && !!reasonError}
                helperText={checked && reasonError ? reasonError : undefined}
              />
              <ApproverPicker
                value={reviewer}
                onChange={setReviewer}
                error={checked && !!reviewerError}
                helperText={checked && reviewerError ? reviewerError : undefined}
              />
            </>
          )}
          <TextField
            label="메모"
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={save.isPending}>
          취소
        </Button>
        <SaveButton
          form="equipment-edit"
          error={save.error}
          onReload={close}
          busy={save.isPending}
          disabled={!serialChanged && !noteChanged}
        >
          저장
        </SaveButton>
      </DialogActions>
    </Dialog>
  );
}
