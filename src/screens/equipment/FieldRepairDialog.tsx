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
import { useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterFieldRepair } from "../../api/invalidation";
import { BusinessDateField, today, WorkError } from "../common/work";
import type { Equipment } from "./equipment";
import { dialogClose } from "../common/dialog";

/** 현장 수리를 기록할 수 있는 장비 상태(고객에게 나가 있는 장비). */
export const FIELD_REPAIRABLE = ["DELIVERED", "TEMP_INSTALLED"];

/**
 * 현장 수리 기록 (S-46, STOCK_OPERATE, 재고 원장 처리 규칙 5.7). 고객 현장에서 고치고 끝난 수리를 장비
 * 이력에만 남긴다. 재고·장비 상태·마지막 처리일은 그대로다. 날짜는 업무 날짜 규칙을 따르고 마지막 처리일보다
 * 앞설 수 없다(EQUIPMENT_DATE_ORDER). 중복 요청 키는 받지 않는 API다.
 */
export function FieldRepairDialog({
  open,
  equipment,
  onClose,
}: {
  open: boolean;
  equipment: Equipment;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  // 연 때의 날짜. 고친 날을 바꾸면 넣은 것으로 본다.
  const [openedDate] = useState(today);
  const [businessDate, setBusinessDate] = useState(openedDate);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const noteError = !note.trim() && "고친 내용을 넣어 주세요";

  const record = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/equipment/{id}/field-repair", {
          params: { path: { id: equipment.id! } },
          body: { businessDate, note: note.trim() },
        }),
      ),
    onSuccess: async () => {
      await afterFieldRepair(queryClient, equipment.id!);
      onClose();
    },
  });

  function close() {
    onClose();
    // 오류로 끝났어도 기록됐을 수 있어 이 화면을 다시 읽는다.
    if (record.isError) void afterFieldRepair(queryClient, equipment.id!);
  }

  function submit() {
    setChecked(true);
    if (!noteError && businessDate) record.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        dirty: note.trim() !== "" || businessDate !== openedDate,
        pending: record.isPending,
      })}
      aria-labelledby="field-repair-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="field-repair-title">현장 수리 기록</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {record.isError && <WorkError error={record.error} />}
          <BusinessDateField label="고친 날" value={businessDate} onChange={setBusinessDate} />
          <TextField
            label="고친 내용"
            required
            multiline
            minRows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={checked && !!noteError}
            helperText={checked && noteError ? noteError : "장비 이력에만 남고 재고는 그대로입니다"}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={record.isPending}>
          취소
        </Button>
        <Button variant="contained" disabled={record.isPending} onClick={submit}>
          기록
        </Button>
      </DialogActions>
    </Dialog>
  );
}
