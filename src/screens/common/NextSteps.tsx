import { Alert, Box, Button, Stack } from "@mui/material";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";

/** 처리가 끝나 결과 화면으로 옮길 때 넘기는 화면 상태. 결과 화면이 읽은 뒤 지우므로 새로 고침·뒤로 가기로는 다시 보이지 않는다. */
export interface DoneState {
  done?: { message: string };
}

export function doneState(message: string): DoneState {
  return { done: { message } };
}

/**
 * 방금 끝낸 처리의 알림 글자와 그것을 치우는 함수. 처리하고 옮겨 온 것이 아니면 없다. 읽은 뒤 주소의 상태를 지워 새로 고침·
 * 뒤로 가기로 돌아와도 다시 보이지 않게 한다. 그 화면에서 다른 일(수량 바꾸기·해제·처리 취소)을 시작하면 치운다.
 */
export function useJustDone(): [string | undefined, () => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useState(() => (location.state as DoneState | null)?.done?.message);
  const carried = !!(location.state as DoneState | null)?.done;
  useEffect(() => {
    if (!carried) return;
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    );
  }, [carried, navigate, location.pathname, location.search, location.hash]);
  return [message, () => setMessage(undefined)];
}

export interface NextStep {
  label: string;
  to: string;
  /** 가장 흔한 다음 일. 하나만 채운 버튼으로 둔다. */
  primary?: boolean;
}

/**
 * 처리 직후의 결과와 다음 할 일 (공통 부품 "다음 할 일"). 무엇을 했는지 한 줄, 필요하면 무엇을 몇 개 했는지(children),
 * 상황에 맞는 다음 일 버튼 2~3개를 보인다. 버튼이 없으면 알림만 보인다.
 */
export function NextSteps({
  message,
  steps,
  children,
}: {
  message: string;
  steps: NextStep[];
  children?: ReactNode;
}) {
  const ordered = [...steps].sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
  return (
    <Alert
      severity="success"
      role="status"
      sx={{ mb: 2, "& .MuiAlert-message": { width: "100%" } }}
    >
      <Box sx={{ fontWeight: 600 }}>{message}</Box>
      {children && <Box sx={{ mt: 1 }}>{children}</Box>}
      {ordered.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: "wrap", rowGap: 1 }}>
          {ordered.map((step) => (
            <Button
              key={step.to + step.label}
              component={Link}
              to={step.to}
              variant={step.primary ? "contained" : "outlined"}
              color="success"
            >
              {step.label}
            </Button>
          ))}
        </Stack>
      )}
    </Alert>
  );
}
