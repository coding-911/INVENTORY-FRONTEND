import { onlineManager } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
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
