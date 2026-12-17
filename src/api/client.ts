import createClient, { type Middleware } from "openapi-fetch";
import type { paths } from "./schema";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * 바꾸는 요청에 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더로 붙인다 (API 명세서 1.3).
 * 로그인 정보는 HttpOnly SESSION 쿠키라 브라우저가 알아서 보낸다.
 */
export const xsrfMiddleware: Middleware = {
  onRequest({ request }) {
    if (SAFE_METHODS.has(request.method)) {
      return;
    }
    const token = readCookie("XSRF-TOKEN");
    if (token) {
      request.headers.set("X-XSRF-TOKEN", token);
    }
    return request;
  },
};

// 화면과 같은 주소로 보낸다. 테스트(jsdom·MSW)에서도 쓰려고 절대 주소로 두고, fetch는 부를 때 찾는다.
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  fetch: (request) => fetch(request),
});
api.use(xsrfMiddleware);

/** 바꾸는 요청을 보낼 수 있는지. 쿠키는 서버가 로그아웃 때 지우고, 다음 응답에 새로 준다. */
export const hasCsrfToken = () => !!readCookie("XSRF-TOKEN");

function readCookie(name: string): string | undefined {
  const prefix = `${name}=`;
  const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : undefined;
}
