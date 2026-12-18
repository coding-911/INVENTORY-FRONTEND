import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { emptyWarrantyHandler, layoutHandlers } from "../../test-handlers";
import { daysBefore, today } from "../common/work";

// S-46 상태별 처리 버튼과 현장 수리 기록.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "역할" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const EQUIPMENT = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  serialStatus: "CONFIRMED",
  product: {
    id: "0195f0b2-0000-7000-8000-0000000000b1",
    itemCode: "01230850",
    productName: "UPS 3kVA",
  },
  status: "DEFECTIVE",
  currentLocation: {
    id: "0195f0b2-0000-7000-8000-0000000000c1",
    locationCode: "A-01",
    locationName: "1층 선반",
    locationType: "INTERNAL",
    isActive: true,
  },
  ownerType: "OWN",
  lastEventDate: "2026-12-01",
  version: 0,
  events: [],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });

let me: Record<string, unknown> = ME;
let equipment: Record<string, unknown> = EQUIPMENT;
let posts: { body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  emptyWarrantyHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/equipment/:id", () => ok(equipment)),
  http.get("*/api/v1/allocation", () => ok({ items: [], page: 1, size: 50, totalCount: 0 })),
  http.post(`*/api/v1/equipment/${EQUIPMENT.id}/field-repair`, async ({ request }) => {
    posts.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
    return ok({ id: "0195f0b2-0000-7000-8000-0000000002a9", eventType: "FIELD_REPAIR" }, 201);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  equipment = EQUIPMENT;
  posts = [];
});
afterAll(() => server.close());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** 머리의 "처리" 메뉴를 열고 항목 이름을 차례로 돌려준다. */
async function openActions(ui: ReturnType<typeof userEvent.setup>) {
  await ui.click(await screen.findByRole("button", { name: "처리" }));
  const menu = await screen.findByRole("menu");
  return within(menu)
    .getAllByRole("menuitem")
    .map((item) => item.textContent);
}

describe("S-46 상태별 처리와 현장 수리", () => {
  it("불량 장비는 수리 보내기가 주 동작이고 폐기 요청은 처리 메뉴에 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/equipment/${EQUIPMENT.id}`);
    const repair = await screen.findByRole("link", { name: "수리 보내기" });
    expect(repair).toHaveAttribute("href", `/stock/repair-out?equipment=${EQUIPMENT.id}`);
    expect(repair).toHaveClass("MuiButton-contained");
    expect(screen.getByRole("link", { name: "처리 이력 보기" })).not.toHaveClass(
      "MuiButton-contained",
    );
    const ui = userEvent.setup();
    expect(await openActions(ui)).toEqual(["폐기 요청", "시리얼·메모 수정"]);
    expect(screen.getByRole("menuitem", { name: "폐기 요청" })).toHaveAttribute(
      "href",
      `/stock/disposal?equipment=${EQUIPMENT.id}`,
    );
    expect(screen.queryByRole("button", { name: "현장 수리 기록" })).not.toBeInTheDocument();
  });

  it("수리 중 장비는 수리 받기가 주 동작이고, 정상 재고는 채운 버튼 없이 메뉴에 둔다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "IN_REPAIR" };
    open(`/equipment/${EQUIPMENT.id}`);
    const receive = await screen.findByRole("link", { name: "수리 받기" });
    expect(receive).toHaveAttribute("href", `/stock/repair-in?equipment=${EQUIPMENT.id}`);
    expect(receive).toHaveClass("MuiButton-contained");
    cleanup();

    equipment = { ...EQUIPMENT, status: "IN_STOCK" };
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    expect(await openActions(ui)).toEqual(["수리 보내기", "시리얼·메모 수정"]);
    expect(document.querySelector(".MuiButton-contained")).toBeNull();
  });

  it("납품된 장비는 현장 수리 기록이 주 동작이고 반품·교체는 처리 메뉴에 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    expect(await screen.findByRole("button", { name: "현장 수리 기록" })).toHaveClass(
      "MuiButton-contained",
    );
    const ui = userEvent.setup();
    expect(await openActions(ui)).toEqual(["고객 반품", "교체해 주기", "시리얼·메모 수정"]);
  });

  it("교체된 장비와 새 장비를 서로 잇는다", async () => {
    const next = "0195f0b2-0000-7000-8000-00000000e002";
    equipment = {
      ...EQUIPMENT,
      status: "REPLACED",
      currentLocation: undefined,
      replacedByEquipmentId: next,
    };
    server.use(
      http.get(`*/api/v1/equipment/${next}`, () =>
        ok({ ...EQUIPMENT, id: next, serialNo: "SN-002", status: "IN_STOCK", events: [] }),
      ),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const info = await screen.findByLabelText("장비 정보");
    expect(await within(info).findByRole("link", { name: "SN-002" })).toHaveAttribute(
      "href",
      `/equipment/${next}`,
    );
    expect(within(info).getByText("이 장비를 대신한 장비")).toBeInTheDocument();
  });

  it("권한이 없으면 처리 버튼이 없다", async () => {
    open(`/equipment/${EQUIPMENT.id}`);
    expect(await screen.findByText("마지막 처리일")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "수리 보내기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "처리" })).not.toBeInTheDocument();
  });

  it("납품된 장비에 현장 수리를 기록한다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    expect(await within(dialog).findByText("고친 내용을 넣어 주세요")).toBeInTheDocument();

    await ui.type(within(dialog).getByRole("textbox", { name: "고친 내용" }), "팬 교체");
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.body).toEqual({ businessDate: today(), note: "팬 교체" });
    expect(posts[0]!.key).toBeNull();
    expect(screen.queryByRole("link", { name: "수리 보내기" })).not.toBeInTheDocument();
  });

  it("현장 수리의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 장비를 다시 읽는다. 연 동안에는 읽지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    let reads = 0;
    server.use(
      http.get("*/api/v1/equipment/:id", () => {
        reads++;
        return ok(equipment);
      }),
      http.post("*/api/v1/equipment/:id/field-repair", () => {
        equipment = { ...equipment, note: "팬 교체 기록됨" };
        return HttpResponse.error();
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    await ui.type(within(dialog).getByRole("textbox", { name: "고친 내용" }), "팬 교체");
    await ui.click(within(dialog).getByRole("button", { name: "기록" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(reads).toBe(1);

    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await screen.findByText("팬 교체 기록됨")).toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it("현장 수리의 고친 날만 바꿔도 Esc로 닫지 않는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", currentLocation: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "현장 수리 기록" }));
    const dialog = await screen.findByRole("dialog", { name: "현장 수리 기록" });
    const date = within(dialog).getByLabelText("고친 날 *");
    const yesterday = daysBefore(today(), 1);
    await ui.clear(date);
    await ui.type(date, yesterday);
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "현장 수리 기록" })).toBeInTheDocument();
    expect(date).toHaveValue(yesterday);
  });
});
