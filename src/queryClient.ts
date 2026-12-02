import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api/errors";
import { ME_KEY, signedOut } from "./auth/me";

/**
 * 어느 화면에서든 세션이 끊기면(401) 로그인 화면으로, 비밀번호를 바꿔야 하면(403
 * PASSWORD_CHANGE_REQUIRED) 내 정보를 다시 읽어 S-02로 보낸다 (API 명세서 1.3·1.14).
 */
export function createQueryClient() {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error) => onApiError(queryClient, error) }),
    mutationCache: new MutationCache({ onError: (error) => onApiError(queryClient, error) }),
  });
  return queryClient;
}

function onApiError(queryClient: QueryClient, error: unknown) {
  if (!(error instanceof ApiError)) {
    return;
  }
  if (error.code === "UNAUTHENTICATED") {
    signedOut(queryClient);
  } else if (error.code === "PASSWORD_CHANGE_REQUIRED") {
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  }
}
