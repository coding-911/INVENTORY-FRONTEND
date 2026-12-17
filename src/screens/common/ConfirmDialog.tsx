import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../api/errors";
import { dialogClose } from "./dialog";
import { focusInvalidSoon } from "./focus";
import { WorkError } from "./work";

/**
 * 확인·사유 대화상자 (docs/screens/components.md). 설명(children)을 보이고, reason을 주면 사유 칸을 둔다.
 * 확인 버튼 이름은 동작 이름과 같게 쓴다(예: "처리 취소"). 위험한 동작은 destructive로 빨간 버튼.
 * 꼭 넣을 칸이 비면 보내지 않고 첫 잘못된 칸으로 간다. children에 꼭 넣을 칸이 있으면 빠진 것이 있는지를 invalid로 주고,
 * 누른 뒤 칸에 까닭을 보이도록 onInvalid를 받는다.
 * 처리 중에는 닫기까지 버튼을 모두 막고, 서버 오류는 대화상자 안에 보인다. 사유는 닫힌 뒤 비운다. 요청이
 * 오류로 끝났으면 부르는 쪽이 onClose에서 성공했을 때와 같은 조회를 다시 읽는다. 다른 사람이 먼저 고쳤으면
 * (VERSION_CONFLICT) 확인 버튼 대신 "최신 내용 다시 보기"를 두며, 누르면 닫는 것과 같다.
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  confirmAriaLabel,
  closeLabel = "닫기",
  destructive = false,
  reason,
  pending = false,
  error,
  dirty = false,
  invalid = false,
  onInvalid,
  confirmDisabled = false,
  maxWidth = "sm",
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  confirmAriaLabel?: string;
  closeLabel?: string;
  destructive?: boolean;
  reason?: { label: string; required?: boolean };
  pending?: boolean;
  /** 실패한 요청의 오류. 화면에 맞는 안내가 따로 있으면 children에 넣고 비운다. */
  error?: unknown;
  /** 사유 말고 children의 칸에 넣거나 고른 것이 있다. Esc로 닫지 않는다. */
  dirty?: boolean;
  /** children의 꼭 넣을 칸이 비었거나 잘못됐다. 확인을 눌러도 onConfirm 대신 onInvalid를 부른다. */
  invalid?: boolean;
  onInvalid?: () => void;
  confirmDisabled?: boolean;
  maxWidth?: "xs" | "sm" | "md";
  onConfirm: (reason: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const titleId = useId();
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const missing = !!reason?.required && !text.trim();
  const conflict = error instanceof ApiError && error.code === "VERSION_CONFLICT";

  function confirm() {
    setChecked(true);
    if (!missing && !invalid) {
      onConfirm(text.trim());
      return;
    }
    if (invalid) onInvalid?.();
    focusInvalidSoon(box);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty: dirty || text.trim() !== "", pending })}
      aria-labelledby={titleId}
      maxWidth={maxWidth}
      fullWidth
      slotProps={{
        transition: {
          onExited: () => {
            setText("");
            setChecked(false);
          },
        },
      }}
    >
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Stack ref={box} spacing={2} sx={{ pt: 1 }}>
          {error !== undefined && error !== null && <WorkError error={error} />}
          {children}
          {reason && (
            <TextField
              label={reason.label}
              required={reason.required}
              value={text}
              onChange={(e) => setText(e.target.value)}
              error={checked && missing}
              helperText={checked && missing ? `${reason.label}를 넣어 주세요` : undefined}
              multiline
              minRows={2}
              autoFocus
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={pending}>
          {closeLabel}
        </Button>
        {conflict ? (
          <Button variant="contained" onClick={onClose}>
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button
            variant="contained"
            color={destructive ? "error" : "primary"}
            disabled={pending || confirmDisabled}
            aria-label={confirmAriaLabel}
            onClick={confirm}
          >
            {pending ? "처리 중…" : confirmLabel}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
