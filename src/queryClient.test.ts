import { onlineManager } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "./api/errors";
import { createQueryClient } from "./queryClient";

afterEach(() => onlineManager.setOnline(true));

it("인터넷이 끊긴 채 보내면 바로 실패하고, 다시 연결돼도 저절로 보내지 않는다", async () => {
  const queryClient = createQueryClient();
  queryClient.mount();
  const send = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
  onlineManager.setOnline(false);
  const mutation = queryClient.getMutationCache().build(queryClient, { mutationFn: send });
  const result = mutation.execute(undefined).catch((error: unknown) => error);
  await vi.waitFor(() => expect(mutation.state.status).toBe("error"));
  expect(mutation.state.isPaused).toBe(false);
  expect(await result).toBeInstanceOf(TypeError);

  onlineManager.setOnline(true);
  await queryClient.resumePausedMutations();
  expect(send).toHaveBeenCalledTimes(1);
  queryClient.unmount();
});

it("조회는 401·403·404면 다시 시도하지 않고, 다른 오류는 세 번까지 다시 시도한다", () => {
  const retry = createQueryClient().getDefaultOptions().queries?.retry;
  if (typeof retry !== "function") throw new Error("retry가 함수가 아니다");
  for (const [status, code] of [
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
  ] as const) {
    expect(retry(0, new ApiError(status, code, ""))).toBe(false);
  }
  const serverError = new ApiError(500, "INTERNAL_ERROR", "");
  expect([0, 1, 2, 3].map((count) => retry(count, serverError))).toEqual([true, true, true, false]);
  expect(retry(0, new TypeError("Failed to fetch"))).toBe(true);
});
