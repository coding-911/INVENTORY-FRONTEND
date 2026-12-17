import { Typography } from "@mui/material";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useBlocker } from "react-router";
import { ConfirmDialog } from "./ConfirmDialog";

// 저장하지 않은 값이 있을 때 화면을 떠나는 것 막기 (컨벤션 "입력 폼"). 라우터는 막는 것을 한 번에 하나만 두므로 화면 틀이
// 하나를 두고, 폼들은 넣던 값이 있는지만 알린다.

interface Guard {
  set: (id: string, dirty: boolean) => void;
  /** 넣던 값이 있는 폼을 모두 잊는다. */
  clear: () => void;
  /** 지금 넣던 값이 있는 폼이 있다. */
  anyDirty: () => boolean;
}

const LeaveGuard = createContext<Guard>({
  set: () => undefined,
  clear: () => undefined,
  anyDirty: () => false,
});

/** 화면 틀(AppLayout)이 한 번 둔다. 다른 화면으로 가거나, 새로고침하거나, 탭을 닫으려 하면 먼저 묻는다. */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const dirty = useRef(new Set<string>());
  const guard = useMemo<Guard>(
    () => ({
      set: (id, on) => void (on ? dirty.current.add(id) : dirty.current.delete(id)),
      clear: () => dirty.current.clear(),
      anyDirty: () => dirty.current.size > 0,
    }),
    [],
  );
  // 주소의 검색 조건이 바뀌는 것도 막는다. 처리할 문서를 ?documentId=로 바꾸면 폼이 새로 열린다.
  const blocker = useBlocker(
    ({ currentLocation: from, nextLocation: to }) =>
      guard.anyDirty() && (from.pathname !== to.pathname || from.search !== to.search),
  );
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (guard.anyDirty()) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [guard]);

  return (
    <LeaveGuard value={guard}>
      {children}
      <LeaveDialog
        open={blocker.state === "blocked"}
        onLeave={() => blocker.proceed?.()}
        onStay={() => blocker.reset?.()}
      />
    </LeaveGuard>
  );
}

/** 떠날지 묻는 창. 화면 틀 밖의 동작(로그아웃)도 쓴다. */
export function LeaveDialog({
  open,
  onLeave,
  onStay,
}: {
  open: boolean;
  onLeave: () => void;
  onStay: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="저장하지 않은 내용이 있습니다"
      confirmLabel="저장하지 않고 나가기"
      closeLabel="계속 입력"
      destructive
      maxWidth="xs"
      onConfirm={onLeave}
      onClose={onStay}
    >
      <Typography>이 화면을 나가면 넣던 내용이 사라집니다.</Typography>
    </ConfirmDialog>
  );
}

/**
 * 폼에 넣던 값이 있는 동안(dirty) 화면을 떠나기 전에 묻게 한다. 저장·삭제한 뒤 다른 화면으로 옮기는 동작은 돌려받은
 * release를 navigate 바로 앞에 부른다(그때는 폼이 아직 dirty라 묻게 된다). 화면의 다른 폼까지 모두 푼다. 응답을 기다리다
 * 이미 떠난 화면의 release는 아무것도 하지 않는다(지금 화면에서 넣던 값을 묻지 않고 버리게 된다).
 */
export function useLeaveGuard(dirty: boolean): () => void {
  const id = useId();
  const { set, clear } = useContext(LeaveGuard);
  useEffect(() => {
    set(id, dirty);
    return () => set(id, false);
  }, [set, id, dirty]);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  return useCallback(() => {
    if (here.current) clear();
  }, [clear]);
}

/** 지금 저장하지 않은 폼이 있는지 묻는 함수. */
export function useAnyDirty(): () => boolean {
  return useContext(LeaveGuard).anyDirty;
}
