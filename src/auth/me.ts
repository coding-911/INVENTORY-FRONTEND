import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { ApiError, unwrap } from "../api/errors";
import type { components } from "../api/schema";

export type Me = components["schemas"]["MeResponse"];

export const ME_KEY = ["user", "me"] as const;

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
  return useQuery({ queryKey: ME_KEY, queryFn: fetchMe, retry: false, staleTime: Infinity });
}

/** 로그아웃·비밀번호 변경·탈퇴로 세션이 끝났을 때. 다른 화면의 캐시도 모두 버린다. */
export function signedOut(queryClient: QueryClient) {
  const meHash = JSON.stringify(ME_KEY);
  queryClient.removeQueries({ predicate: (query) => query.queryHash !== meHash });
  queryClient.setQueryData(ME_KEY, null);
}
