import { afterEach, describe, expect, it } from "vitest";
import { xsrfMiddleware } from "./client";

function run(method: string) {
  const request = new Request("http://localhost/api/v1/user/me", { method });
  const handler = xsrfMiddleware.onRequest!;
  // openapi-fetch가 넘기는 값 중 미들웨어가 쓰는 것은 request뿐이다
  return Promise.resolve(handler({ request } as Parameters<typeof handler>[0])).then(
    (result) => (result as Request | undefined) ?? request,
  );
}

describe("xsrfMiddleware", () => {
  afterEach(() => {
    document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  });

  it("바꾸는 요청에는 XSRF-TOKEN 쿠키 값을 헤더로 붙인다", async () => {
    document.cookie = "XSRF-TOKEN=abc%3D1";

    const request = await run("POST");

    expect(request.headers.get("X-XSRF-TOKEN")).toBe("abc=1");
  });

  it("GET에는 붙이지 않는다", async () => {
    document.cookie = "XSRF-TOKEN=abc";

    const request = await run("GET");

    expect(request.headers.get("X-XSRF-TOKEN")).toBeNull();
  });
});
