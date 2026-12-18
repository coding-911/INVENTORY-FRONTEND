import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "../api/client";
import { ApiError, unwrap } from "../api/errors";
import type { components } from "../api/schema";

export type Me = components["schemas"]["MeResponse"];

export const ME_KEY = ["user", "me"] as const;

/**
 * 권한은 계정·역할 관리자가 바꿀 수 있다. 5분이 지나면 화면을 새로 열거나 창으로 돌아올 때 다시 읽어 새로고침 없이도
 * 메뉴가 바뀐다. 그 사이 서버가 권한이 없다(403 FORBIDDEN)고 하면 바로 다시 읽는다(queryClient, U4-14).
 */
export const ME_STALE_MS = 5 * 60 * 1000;

/** 내 정보. 로그인하지 않았으면 null (401). 이 요청의 응답에 XSRF-TOKEN 쿠키가 온다. */
async function fetchMe(): Promise<Me | null> {
  try {
    return unwrap(await api.GET("/api/v1/user/me"));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

/** 화면을 새로 열 때 로그인 여부와 권한 목록을 확인한다 (화면 목록 2절). */
export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: fetchMe, retry: false, staleTime: ME_STALE_MS });
}

/**
 * 로그인한 채로 내 권한 목록이 바뀌면 onChange를 한 번 부른다(U4-14). 메뉴는 권한으로 그리므로 저절로 바뀌지만, 말없이
 * 바뀌면 찾던 메뉴가 왜 없어졌는지 모른다. 처음 읽을 때·로그인·로그아웃·다른 사람으로 바뀔 때는 부르지 않는다.
 */
export function usePermissionsChanged(me: Me | null | undefined, onChange: () => void) {
  const userId = me?.id;
  const permissions = me ? [...(me.permissions ?? [])].sort().join(",") : undefined;
  const last = useRef({ userId, permissions });
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const before = last.current;
    last.current = { userId, permissions };
    const changed =
      !!userId &&
      before.userId === userId &&
      before.permissions !== undefined &&
      permissions !== undefined &&
      before.permissions !== permissions;
    if (changed) latest.current();
  }, [userId, permissions]);
}

/** 로그아웃·비밀번호 변경·탈퇴로 세션이 끝났을 때. 다른 화면의 캐시도 모두 버린다. */
export function signedOut(queryClient: QueryClient) {
  const meHash = JSON.stringify(ME_KEY);
  queryClient.removeQueries({ predicate: (query) => query.queryHash !== meHash });
  queryClient.setQueryData(ME_KEY, null);
}
