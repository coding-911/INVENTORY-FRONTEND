import { Alert, Box, Button, Stack } from "@mui/material";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";

/** 처리가 끝나 결과 화면으로 옮길 때 넘기는 화면 상태. 주소가 아니라 상태라 새로고침하면 사라진다. */
export interface DoneState {
  done?: { message: string };
}

export function doneState(message: string): DoneState {
  return { done: { message } };
}

/** 방금 끝낸 처리의 알림 글자. 처리하고 옮겨 온 것이 아니면 없다. */
export function useJustDone(): string | undefined {
  const state = useLocation().state as DoneState | null;
  return state?.done?.message;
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
