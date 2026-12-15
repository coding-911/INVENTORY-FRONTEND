import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { WarehousePicker } from "./WarehousePicker";

/** 271개: 한 번에 부를 수 있는 200개를 넘는다. 5번은 사용 중지. */
const WAREHOUSES = Array.from({ length: 271 }, (_, i) => {
  const no = String(i + 1).padStart(3, "0");
  return {
    id: `wh-${no}`,
    warehouseCode: `W-${no}`,
    warehouseName: `창고 ${no}호`,
    isActive: i !== 4,
    version: 0,
  };
});

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
let urls: URL[] = [];

const server = setupServer(
  http.get("*/api/v1/warehouse", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const keyword = url.searchParams.get("keyword") ?? "";
    const isActive = url.searchParams.get("isActive");
    const size = Number(url.searchParams.get("size"));
    const found = WAREHOUSES.filter(
      (w) =>
        (w.warehouseCode.includes(keyword) || w.warehouseName.includes(keyword)) &&
        (isActive === null || String(w.isActive) === isActive),
    );
    return ok({ items: found.slice(0, size), page: 1, size, totalCount: found.length });
  }),
  http.get("*/api/v1/warehouse/:id", ({ params }) =>
    ok(WAREHOUSES.find((w) => w.id === params.id)),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls = [];
});
afterAll(() => server.close());

const picked: (string | undefined)[] = [];
afterEach(() => void picked.splice(0));

function Harness({ initial, activeOnly }: { initial?: string; activeOnly?: boolean }) {
  const [id, setId] = useState(initial);
  return (
    <WarehousePicker
      value={id}
      onChange={(next) => {
        picked.push(next);
        setId(next);
      }}
      activeOnly={activeOnly}
    />
  );
}

function open(props: { initial?: string; activeOnly?: boolean } = {}) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
  return screen.getByRole("combobox", { name: "창고" });
}

describe("창고 고르기", () => {
  it("201번째 뒤의 창고도 이름으로 서버에서 찾아 고른다", async () => {
    const ui = userEvent.setup();
    const box = open();
    await ui.click(box);
    expect(await screen.findAllByRole("option")).toHaveLength(20);

    await ui.type(box, "창고 271");
    await ui.click(await screen.findByRole("option", { name: "W-271 창고 271호" }));
    expect(picked).toEqual(["wh-271"]);
    expect(box).toHaveValue("W-271 창고 271호");

    // 고른 이름을 검색어로 쓰지 않아, 다시 열면 처음 목록이 나온다.
    await ui.click(box);
    expect(await screen.findByRole("option", { name: "W-001 창고 001호" })).toBeInTheDocument();
    expect(urls.map((u) => u.searchParams.get("keyword"))).toEqual([null, "창고 271"]);
  });

  it("고른 창고가 처음 목록에 없어도 코드·이름을 보이고, 지울 수 있다", async () => {
    const ui = userEvent.setup();
    const box = open({ initial: "wh-250" });
    await waitFor(() => expect(box).toHaveValue("W-250 창고 250호"));

    await ui.clear(box);
    expect(picked).toEqual([undefined]);
    expect(box).toHaveValue("");
  });

  it("activeOnly면 사용 중인 창고만 찾지만, 지금 값이 사용 중지된 창고면 그대로 보인다", async () => {
    const ui = userEvent.setup();
    const box = open({ initial: "wh-005", activeOnly: true });
    await waitFor(() => expect(box).toHaveValue("W-005 창고 005호 (사용 중지)"));

    await ui.clear(box);
    await ui.type(box, "W-005");
    expect(await screen.findByText("맞는 창고가 없습니다")).toBeInTheDocument();
    expect(urls.at(-1)!.searchParams.get("isActive")).toBe("true");
  });
});
