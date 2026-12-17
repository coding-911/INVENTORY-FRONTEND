import { Alert, Button, Snackbar } from "@mui/material";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

interface Notice {
  message: string;
  /** 알림 안에서 바로 할 수 있는 일 하나(예: 되살리기). */
  action?: { label: string; onClick: () => void };
}

const NoticeContext = createContext<(notice: Notice) => void>(() => undefined);

const SHOWN_MS = 6000;

/**
 * 끝난 일을 알리는 짧은 알림 (docs/screens/components.md). 화면 틀이 한 번 둔다. 화면을 옮겨도 남아서, 저장하고 목록으로
 * 가거나 대화상자를 닫은 뒤에도 무엇이 끝났는지 보인다. 오류는 여기 쓰지 않고 그 자리에 보인다(WorkError).
 */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Notice & { key: number }>();
  const [open, setOpen] = useState(false);
  const notify = useCallback((notice: Notice) => {
    setShown((last) => ({ ...notice, key: (last?.key ?? 0) + 1 }));
    setOpen(true);
  }, []);
  const action = shown?.action;

  return (
    <NoticeContext value={notify}>
      {children}
      <Snackbar
        key={shown?.key}
        open={open}
        autoHideDuration={SHOWN_MS}
        onClose={(_, reason) => {
          if (reason !== "clickaway") setOpen(false);
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          severity="success"
          variant="outlined"
          role="status"
          sx={{ bgcolor: "background.paper", boxShadow: 3 }}
          onClose={action ? undefined : () => setOpen(false)}
          action={
            action && (
              <Button
                color="inherit"
                onClick={() => {
                  setOpen(false);
                  action.onClick();
                }}
              >
                {action.label}
              </Button>
            )
          }
        >
          {shown?.message}
        </Alert>
      </Snackbar>
    </NoticeContext>
  );
}

/** 끝난 일을 알린다. 대상 이름과 동작을 한 줄로 쓴다(예: "본사 창고를 저장했습니다"). */
export function useNotice() {
  return useContext(NoticeContext);
}
