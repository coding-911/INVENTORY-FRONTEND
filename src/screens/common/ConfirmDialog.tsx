import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from "@mui/material";
import { useId, useState, type ReactNode } from "react";
import { ApiError } from "../../api/errors";
import { dialogClose } from "./dialog";
import { WorkError } from "./work";

/**
 * 확인·사유 대화상자 (docs/screens/components.md). 설명(children)을 보이고, reason을 주면 사유 칸을 둔다.
 * 확인 버튼 이름은 동작 이름과 같게 쓴다(예: "처리 취소"). 위험한 동작은 destructive로 빨간 버튼.
 * 처리 중에는 버튼을 막고, 서버 오류는 대화상자 안에 보인다. 사유는 닫힌 뒤 비운다. 다른 사람이 먼저
 * 고쳤으면(VERSION_CONFLICT) onReload가 있을 때 확인 버튼 대신 "최신 내용 다시 보기"를 둔다.
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  confirmAriaLabel,
  destructive = false,
  reason,
  pending = false,
  error,
  confirmDisabled = false,
  maxWidth = "sm",
  onConfirm,
  onClose,
  onReload,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  confirmAriaLabel?: string;
  destructive?: boolean;
  reason?: { label: string; required?: boolean };
  pending?: boolean;
  /** 실패한 요청의 오류. 화면에 맞는 안내가 따로 있으면 children에 넣고 비운다. */
  error?: unknown;
  confirmDisabled?: boolean;
  maxWidth?: "xs" | "sm" | "md";
  onConfirm: (reason: string) => void;
  onClose: () => void;
  /** 최신 내용을 다시 받는다. 주면 VERSION_CONFLICT일 때 확인 대신 이 버튼을 둔다. 대화상자는 닫는다. */
  onReload?: () => void;
  children?: ReactNode;
}) {
  const titleId = useId();
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  const missing = !!reason?.required && !text.trim();
  const conflict = error instanceof ApiError && error.code === "VERSION_CONFLICT";

  function confirm() {
    setChecked(true);
    if (!missing) onConfirm(text.trim());
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty: text.trim() !== "", pending })}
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
        <Stack spacing={2} sx={{ pt: 1 }}>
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
        <Button onClick={onClose}>닫기</Button>
        {conflict && onReload ? (
          <Button
            variant="contained"
            onClick={() => {
              onClose();
              onReload();
            }}
          >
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
