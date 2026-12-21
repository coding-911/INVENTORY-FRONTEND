import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const KeptContext = createContext<Map<string, unknown> | null>(null);

/**
 * 화면을 떠났다 돌아와도 남길 값(목록에서 고른 줄)을 맡아 두는 곳. 화면 틀(AppLayout)이 살아 있는 동안만 메모리에 둔다:
 * 새로 고침하거나 주소창으로 다시 열면 화면 틀이 새로 떠 비워지고, 로그아웃해도 비워진다.
 */
export function KeptProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new Map<string, unknown>());
  return <KeptContext value={store}>{children}</KeptContext>;
}

/**
 * useState와 같되 값을 key로 맡겨 둔다. restore면(뒤로 가기·"← "로 돌아옴) 맡겨 둔 값으로 시작하고, 아니면 initial로
 * 시작한다. 화면 틀 밖에서는 맡길 곳이 없어 그냥 useState다.
 */
export function useKept<T>(key: string, restore: boolean, initial: () => T) {
  const store = useContext(KeptContext);
  const state = useState<T>(() => (restore && store?.has(key) ? (store.get(key) as T) : initial()));
  const value = state[0];
  useEffect(() => {
    store?.set(key, value);
  }, [store, key, value]);
  return state;
}
