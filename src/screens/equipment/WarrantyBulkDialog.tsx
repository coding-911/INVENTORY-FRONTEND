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
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterWarrantyChange, warrantyKeys } from "../../api/invalidation";
import { dialogClose } from "../common/dialog";
import { onInvalid } from "../common/focus";
import { MIN_DATE, preventEnterSubmit, SubmitButton } from "../common/work";
import { serialLabel } from "./equipment";
import { WARRANTY_BASES, type Warranty, type WarrantyBasis } from "./warranties";

export interface BulkFailure {
  equipmentId: string;
  serial: string;
  reason: string;
}

export interface BulkResult {
  done: number;
  failed: BulkFailure[];
}

const hasDate = (w: Warranty) => !!w.startDate || !!w.endDate;

/** 한 대가 실패한 까닭. 서버가 칸을 짚었으면 그 문구, 응답을 못 받았으면 확인하라고 한다. */
function failureOf(error: unknown): string {
  if (error instanceof ApiError) {
    return error.fieldErrors.length
      ? error.fieldErrors.map((f) => f.message).join(", ")
      : error.message;
  }
  return "응답을 받지 못했습니다. 반영됐는지 장비 상세에서 확인해 주세요";
}

/**
 * 고른 장비 여러 대에 같은 보증을 넣는다 (S-47, STOCK_OPERATE). 칸과 검사는 장비 상세의 보증 대화상자와 같고, 장비마다
 * 보증 넣기(PATCH)를 차례로 보낸다(각 장비의 version). 여러 대에 같은 값을 넣는 것이라 두 날짜를 모두 받는다. 이미 날짜가
 * 있는 장비는 바꾸게 되므로 사유를 받아 그 장비에만 보낸다. 비고를 비우면 장비마다 있던 비고를 그대로 둔다.
 * 고른 뒤 다른 사람이 고쳤을 수 있어 열 때 장비마다 보증을 새로 읽고, 그 값(version·날짜·비고)으로 보낸다. 못 읽은 장비는
 * 목록에서 본 값으로 보내고 서버가 마지막에 검사한다.
 * 한 대가 실패해도 나머지는 보내고, 끝나면 넣은 대수와 실패한 장비를 돌려준다.
 */
export function WarrantyBulkDialog({
  open,
  targets,
  onClose,
  onDone,
}: {
  open: boolean;
  targets: Warranty[];
  onClose: () => void;
  onDone: (result: BulkResult) => void;
}) {
  const queryClient = useQueryClient();
  const latest = useQueries({
    queries: targets.map((w) => ({
      queryKey: warrantyKeys.detail(w.equipment?.id ?? ""),
      queryFn: async () =>
        unwrap(
          await api.GET("/api/v1/equipment/{id}/warranty", {
            params: { path: { id: w.equipment?.id ?? "" } },
          }),
        ),
      refetchOnMount: "always" as const,
      retry: false,
    })),
  });
  const reading = latest.some((q) => q.isFetching);
  // 새로 읽은 보증. 못 읽었으면 목록에서 본 값.
  const current = targets.map((w, i) => latest[i]?.data ?? w);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [basis, setBasis] = useState<WarrantyBasis>("DELIVERY");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState(0);
  const dated = current.filter(hasDate).length;

  const startError = !startDate && "시작일을 넣어 주세요";
  const endError = !endDate
    ? "만료일을 넣어 주세요"
    : !!startDate && endDate < startDate && "만료일이 시작일보다 앞섭니다";
  const reasonError = dated > 0 && !reason.trim() && "날짜를 바꾸는 사유를 넣어 주세요";

  const save = useMutation({
    mutationFn: async (): Promise<BulkResult> => {
      const result: BulkResult = { done: 0, failed: [] };
      // 서버가 한 대씩 받으므로 차례로 보낸다. 앞 장비가 실패해도 다음 장비를 보낸다.
      for (const [i, w] of current.entries()) {
        setSent(i);
        const id = w.equipment?.id ?? "";
        try {
          unwrap(
            await api.PATCH("/api/v1/equipment/{id}/warranty", {
              params: { path: { id } },
              body: {
                startDate,
                endDate,
                basis,
                // 비고를 비우면 서버가 지우므로 장비마다 있던 비고를 다시 보낸다.
                note: note.trim() || w.note || undefined,
                reason: hasDate(w) ? reason.trim() : undefined,
                version: w.version ?? undefined,
              },
            }),
          );
          result.done += 1;
        } catch (error) {
          result.failed.push({
            equipmentId: id,
            serial: serialLabel(w.equipment?.serialNo),
            reason: failureOf(error),
          });
        }
      }
      return result;
    },
    onSettled: async () => {
      await Promise.all(
        targets.map((w) => afterWarrantyChange(queryClient, w.equipment?.id ?? "")),
      );
    },
    onSuccess: onDone,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (reading) return;
    if (startError || endError || reasonError) onInvalid(undefined, event);
    else save.mutate();
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, {
        dirty: !!startDate || !!endDate || basis !== "DELIVERY" || !!note || !!reason.trim(),
        pending: save.isPending,
      })}
      aria-labelledby="warranty-bulk-title"
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle id="warranty-bulk-title">고른 장비에 보증 넣기</DialogTitle>
      <DialogContent>
        <Stack
          component="form"
          id="warranty-bulk-form"
          noValidate
          spacing={2}
          sx={{ pt: 1 }}
          onSubmit={submit}
          onKeyDown={preventEnterSubmit}
        >
          <Alert severity="info">
            고른 장비 {targets.length}대에 같은 보증을 넣습니다.
            {dated > 0 && ` 날짜가 있는 장비 ${dated}대는 바꿉니다.`}
          </Alert>
          {reading && (
            <Alert severity="info" role="status">
              고른 장비의 지금 보증을 읽는 중입니다
            </Alert>
          )}
          {save.isPending && (
            <Alert severity="info" role="status">
              넣는 중 {sent + 1}/{targets.length}
            </Alert>
          )}
          <Stack direction="row" spacing={2}>
            <TextField
              label="시작일"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              error={checked && !!startError}
              helperText={checked && startError ? startError : undefined}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: MIN_DATE } }}
              sx={{ width: 200 }}
            />
            <TextField
              label="만료일"
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={checked && !!endError}
              helperText={checked && endError ? endError : undefined}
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
          {dated > 0 && (
            <TextField
              label="바꾸는 사유"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={checked && !!reasonError}
              helperText={(checked && reasonError) || "예: 연장 보증 계약서 확인"}
            />
          )}
          <TextField
            label="비고"
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            helperText="비우면 장비마다 있던 비고를 그대로 둡니다"
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>
          취소
        </Button>
        <SubmitButton form="warranty-bulk-form" busy={save.isPending || reading}>
          {targets.length}대에 넣기
        </SubmitButton>
      </DialogActions>
    </Dialog>
  );
}
