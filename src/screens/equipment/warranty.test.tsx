import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { notificationPath } from "../admin/reviews";
import { today } from "../common/work";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김재고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "STOCK", name: "재고" },
  permissions: ["STOCK_OPERATE"] as string[],
  mustChangePassword: false,
};

const PRODUCT = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
};
const EQUIPMENT = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  product: PRODUCT,
  status: "DELIVERED",
  ownerType: "OWN",
  deliveredPartner: { id: "0195f0b2-0000-7000-8000-0000000000c1", partnerName: "가나병원" },
  lastEventDate: "2026-12-01",
  version: 3,
};
const SOURCE = { equipmentId: "0195f0b2-0000-7000-8000-00000000e009", serialNo: "SN-OLD" };

function plusDays(days: number): string {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const CONFIRMED = {
  equipment: { ...EQUIPMENT, status: "DELIVERED" },
  status: "CONFIRMED",
  startDate: "2025-12-01",
  endDate: plusDays(10),
  basis: "DELIVERY",
  version: 0,
  changes: [
    {
      newStartDate: "2025-12-01",
      newEndDate: plusDays(10),
      changedBy: { id: ME.id, name: "김재고" },
      changedAt: "2026-12-01T01:00:00Z",
    },
  ],
};
const UNKNOWN = {
  equipment: { ...EQUIPMENT, id: "0195f0b2-0000-7000-8000-00000000e002", serialNo: null },
  status: "UNKNOWN",
  inheritedFrom: SOURCE,
  version: null,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let urls: URL[] = [];
let bodies: Record<string, unknown>[] = [];
let warranty: Record<string, unknown> = CONFIRMED;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/equipment/warranty", ({ request }) => {
    urls.push(new URL(request.url));
    return page([CONFIRMED, UNKNOWN]);
  }),
  http.get("*/api/v1/equipment/:id/warranty", () => ok(warranty)),
  http.patch("*/api/v1/equipment/:id/warranty", async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    bodies.push(body);
    if (body.version === 0 && body.endDate !== CONFIRMED.endDate && !body.reason) {
      return HttpResponse.json(
        {
          status: 400,
          code: "VALIDATION_FAILED",
          message: "입력값을 확인해 주세요",
          data: { errors: [{ field: "reason", code: "REQUIRED", message: "사유를 넣어 주세요" }] },
        },
        { status: 400 },
      );
    }
    warranty = { ...CONFIRMED, endDate: body.endDate, version: 1 };
    return ok(warranty);
  }),
  http.get("*/api/v1/equipment/:id", () => ok({ ...EQUIPMENT, events: [] })),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/project", () => page([])),
  http.get("*/api/v1/partner", () => page([])),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
  server.resetHandlers();
  urls = [];
  bodies = [];
  warranty = CONFIRMED;
  ME.permissions = ["STOCK_OPERATE"];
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

describe("S-47 보증 목록", () => {
  it("보증 상태·만료일을 보이고, 미확인 장비와 이어받은 장비를 연결한다", async () => {
    ME.permissions = [];
    open("/warranty");
    const table = await screen.findByRole("table", { name: "보증 목록" });
    await within(table).findByRole("link", { name: "SN-001" });
    const [, first, second] = within(table).getAllByRole("row") as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(within(first).getByRole("link", { name: "SN-001" })).toHaveAttribute(
      "href",
      `/equipment/${EQUIPMENT.id}`,
    );
    expect(within(first).getByText("만료 임박")).toBeInTheDocument();
    expect(within(first).getByText("납품일")).toBeInTheDocument();
    expect(within(second).getByText("미확인", { selector: "a" })).toBeInTheDocument();
    expect(within(second).getByRole("link", { name: "SN-OLD" })).toHaveAttribute(
      "href",
      `/equipment/${SOURCE.equipmentId}`,
    );
    // 보증을 넣을 권한이 없으면 고르는 칸과 여러 대 넣기가 없다.
    expect(within(table).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /고른 장비에 보증 넣기/ })).not.toBeInTheDocument();
  });

  it("고른 장비에 같은 보증을 장비마다 보내고, 넣은 대수와 못 넣은 장비만 남겨 보인다", async () => {
    server.use(
      http.patch("*/api/v1/equipment/:id/warranty", async ({ request, params }) => {
        bodies.push({ id: params.id, ...((await request.json()) as Record<string, unknown>) });
        if (params.id === UNKNOWN.equipment.id) {
          return HttpResponse.json(
            {
              status: 409,
              code: "VERSION_CONFLICT",
              message: "다른 사람이 먼저 고쳤습니다",
              data: null,
            },
            { status: 409 },
          );
        }
        return ok(CONFIRMED);
      }),
      // 목록을 본 뒤 다른 사람이 SN-001의 비고를 고쳐 version이 올랐다. 넣을 때는 새로 읽은 값으로 보낸다.
      http.get("*/api/v1/equipment/:id/warranty", ({ params }) =>
        ok(
          params.id === UNKNOWN.equipment.id
            ? UNKNOWN
            : { ...CONFIRMED, note: "새 비고", version: 2 },
        ),
      ),
    );
    const router = open("/warranty");
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "보증 목록" });
    await within(table).findByRole("link", { name: "SN-001" });
    const button = screen.getByRole("button", { name: "고른 장비에 보증 넣기 (0대)" });
    expect(button).toBeDisabled();
    await ui.click(within(table).getByRole("checkbox", { name: "이 쪽 장비 모두 고르기" }));
    expect(within(table).getByRole("checkbox", { name: "SN-001 고르기" })).toBeChecked();
    // 고르는 칸을 눌러도 장비 상세로 가지 않는다.
    expect(router.state.location.pathname).toBe("/warranty");
    await ui.click(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (2대)" }));

    const dialog = await screen.findByRole("dialog", { name: "고른 장비에 보증 넣기" });
    expect(await within(dialog).findByText(/날짜가 있는 장비 1대는 바꿉니다/)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).queryByText("고른 장비의 지금 보증을 읽는 중입니다"),
      ).not.toBeInTheDocument(),
    );
    await ui.click(within(dialog).getByRole("button", { name: "2대에 넣기" }));
    expect(within(dialog).getByText("시작일을 넣어 주세요")).toBeInTheDocument();
    expect(within(dialog).getByText("날짜를 바꾸는 사유를 넣어 주세요")).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await ui.type(within(dialog).getByLabelText(/^시작일/), "2026-01-01");
    await ui.type(within(dialog).getByLabelText(/^만료일/), "2025-01-01");
    await ui.type(within(dialog).getByLabelText(/^바꾸는 사유/), "연장 계약");
    await ui.click(within(dialog).getByRole("button", { name: "2대에 넣기" }));
    expect(within(dialog).getByText("만료일이 시작일보다 앞섭니다")).toBeInTheDocument();
    await ui.clear(within(dialog).getByLabelText(/^만료일/));
    await ui.type(within(dialog).getByLabelText(/^만료일/), "2028-01-01");
    await ui.click(within(dialog).getByRole("button", { name: "2대에 넣기" }));

    expect(await screen.findByText("1대에 보증을 넣었습니다.")).toBeInTheDocument();
    expect(screen.getByText("미확인: 다른 사람이 먼저 고쳤습니다")).toBeInTheDocument();
    // 날짜가 있던 장비에만 사유를 보내고, 장비마다 새로 읽은 version·비고를 보낸다.
    expect(bodies).toEqual([
      {
        id: EQUIPMENT.id,
        startDate: "2026-01-01",
        endDate: "2028-01-01",
        basis: "DELIVERY",
        note: "새 비고",
        reason: "연장 계약",
        version: 2,
      },
      {
        id: UNKNOWN.equipment.id,
        startDate: "2026-01-01",
        endDate: "2028-01-01",
        basis: "DELIVERY",
      },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // 못 넣은 장비만 고른 채로 남는다.
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (1대)" })).toBeEnabled();
    expect(within(table).getByRole("checkbox", { name: "미확인 고르기" })).toBeChecked();
    expect(within(table).getByRole("checkbox", { name: "SN-001 고르기" })).not.toBeChecked();
  });

  it("고르는 칸은 어디를 눌러도 고르기만 바뀌고, 장비 상세에 다녀와도 고른 장비가 남는다", async () => {
    const router = open("/warranty");
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "보증 목록" });
    await within(table).findByRole("link", { name: "SN-001" });
    const pick = () => within(screen.getByRole("table", { name: "보증 목록" }));
    const box = pick().getByRole("checkbox", { name: "SN-001 고르기" });
    // 체크박스를 살짝 빗겨 칸의 빈 자리를 눌러도 상세로 가지 않고 고른다.
    await ui.click(box.closest("td")!);
    expect(box).toBeChecked();
    expect(router.state.location.pathname).toBe("/warranty");
    await ui.click(box.closest("td")!);
    expect(box).not.toBeChecked();
    // 체크박스 자체를 누르면 한 번만 바뀐다.
    await ui.click(box);
    expect(box).toBeChecked();
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (1대)" })).toBeEnabled();
    // 머리의 모두 고르기 칸도 빈 자리를 누르면 바뀐다.
    const all = pick().getByRole("checkbox", { name: "이 쪽 장비 모두 고르기" });
    await ui.click(all.closest("th")!);
    expect(all).toBeChecked();
    expect(pick().getByRole("checkbox", { name: "미확인 고르기" })).toBeChecked();
    await ui.click(all.closest("th")!);
    expect(all).not.toBeChecked();
    await ui.click(box);
    expect(box).toBeChecked();

    // 시리얼로 상세에 갔다가 브라우저 뒤로 가기로 돌아와도 남는다.
    await ui.click(pick().getByRole("link", { name: "SN-001" }));
    await screen.findByRole("region", { name: "보증" });
    await act(() => router.navigate(-1));
    expect(await pick().findByRole("checkbox", { name: "SN-001 고르기" })).toBeChecked();
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (1대)" })).toBeEnabled();

    // 줄을 눌러 상세에 갔다가 "← " 링크로 돌아와도 남는다.
    await ui.click(pick().getByText("납품일"));
    await ui.click(await screen.findByRole("link", { name: "← 보증" }));
    expect(await pick().findByRole("checkbox", { name: "SN-001 고르기" })).toBeChecked();
    expect(pick().getByRole("checkbox", { name: "미확인 고르기" })).not.toBeChecked();

    // 메뉴 등으로 새로 열면 비운다.
    await ui.click(pick().getByRole("link", { name: "SN-001" }));
    await screen.findByRole("region", { name: "보증" });
    await act(() => router.navigate("/warranty"));
    expect(await pick().findByRole("checkbox", { name: "SN-001 고르기" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (0대)" })).toBeDisabled();
  });

  it("새로 고침하거나 주소창으로 다시 열면 고른 장비를 비운다", async () => {
    const first = open("/warranty");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("checkbox", { name: "SN-001 고르기" }));
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (1대)" })).toBeEnabled();
    // 탭에 남기지 않는다(새로 고침의 첫 화면도 기록으로는 "돌아온 것"이라 남기면 되살아난다).
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("warrantyPicked"))).toEqual([]);
    first.dispose();
    cleanup();

    open("/warranty");
    expect(await screen.findByRole("checkbox", { name: "SN-001 고르기" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "고른 장비에 보증 넣기 (0대)" })).toBeDisabled();
  });

  it("교체로 보증을 넘긴 장비는 '이어받음'이고, 다시 납품해 고객에게 있으면 제 보증이다(필터와 칩이 맞는다)", async () => {
    const NEW = { id: "0195f0b2-0000-7000-8000-00000000e010", serialNo: "SN-NEW" };
    const row = (id: string, serialNo: string, equipment: Record<string, unknown>) => ({
      ...CONFIRMED,
      equipment: { ...EQUIPMENT, id, serialNo, ...equipment },
    });
    // 교체해 주기로 회수해 검수 대기. 시리얼을 모르는 새 장비가 이어받은 것도 있다.
    const returned = row("0195f0b2-0000-7000-8000-00000000e011", "SN-OLD1", {
      status: "INSPECTION",
      replacedByEquipmentId: NEW.id,
      replacedBySerialNo: NEW.serialNo,
    });
    const unknownNew = row("0195f0b2-0000-7000-8000-00000000e012", "SN-OLD2", {
      status: "IN_STOCK",
      replacedByEquipmentId: NEW.id,
      replacedBySerialNo: null,
    });
    // 회수한 뒤 다른 고객에게 다시 납품했다.
    const redelivered = row("0195f0b2-0000-7000-8000-00000000e013", "SN-OLD3", {
      status: "DELIVERED",
      replacedByEquipmentId: NEW.id,
      replacedBySerialNo: NEW.serialNo,
    });
    // 보증을 이어받은 새 장비.
    const inheritor = {
      ...row(NEW.id, NEW.serialNo, { status: "DELIVERED" }),
      inheritedFrom: { equipmentId: returned.equipment.id, serialNo: "SN-OLD1" },
    };
    server.use(
      http.get("*/api/v1/equipment/warranty", ({ request }) => {
        const query = new URL(request.url).searchParams;
        urls.push(new URL(request.url));
        // 서버의 필터: 만료 임박은 고객에게 있는 장비, 이어받은 보증은 inheritedFrom이 있는 장비.
        if (query.get("expiringWithinDays")) return page([redelivered, inheritor]);
        if (query.get("inherited") === "true") return page([inheritor]);
        if (query.get("inherited") === "false") return page([returned, unknownNew, redelivered]);
        return page([returned, unknownNew, redelivered, inheritor]);
      }),
    );
    // 시리얼 칸(고르는 칸 다음)이 그 시리얼인 줄의 보증 칩. 이어받은 장비 열에도 같은 시리얼 링크가 있다.
    const chipOf = (table: HTMLElement, serialNo: string) => {
      const rows = within(table)
        .getAllByRole("row")
        .filter((tr) => within(tr).queryAllByRole("cell")[1]?.textContent === serialNo);
      expect(rows).toHaveLength(1);
      return within(rows[0]!).getAllByRole("cell")[2]!.textContent;
    };

    const router = open("/warranty");
    let table = await screen.findByRole("table", { name: "보증 목록" });
    await within(table).findByRole("link", { name: "SN-OLD2" });
    expect(chipOf(table, "SN-OLD1")).toBe("SN-NEW가 이어받음");
    expect(chipOf(table, "SN-OLD2")).toBe("새 장비가 이어받음");
    expect(chipOf(table, "SN-OLD3")).toBe("만료 임박");
    expect(chipOf(table, "SN-NEW")).toBe("만료 임박");

    // 만료 임박 필터(고객에게 있는 장비)에는 이어받음 칩이 나오지 않는다.
    await act(() => router.navigate("/warranty?expiringWithinDays=30"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("expiringWithinDays")).toBe("30"));
    table = await screen.findByRole("table", { name: "보증 목록" });
    await waitFor(() =>
      expect(within(table).queryByRole("link", { name: "SN-OLD2" })).not.toBeInTheDocument(),
    );
    expect(chipOf(table, "SN-OLD3")).toBe("만료 임박");
    expect(chipOf(table, "SN-NEW")).toBe("만료 임박");
    expect(within(table).queryByText(/이어받음/)).not.toBeInTheDocument();

    // 이어받은 보증 필터: 이어받은 장비는 넘겨준 장비를 잇고, 넘겨준 장비는 '이어받지 않은 것만'에서 이어받음이다.
    await act(() => router.navigate("/warranty?inherited=true"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("inherited")).toBe("true"));
    table = await screen.findByRole("table", { name: "보증 목록" });
    await waitFor(() =>
      expect(within(table).queryByRole("link", { name: "SN-OLD3" })).not.toBeInTheDocument(),
    );
    expect(chipOf(table, "SN-NEW")).toBe("만료 임박");
    expect(within(table).getByRole("link", { name: "SN-OLD1" })).toHaveAttribute(
      "href",
      `/equipment/${returned.equipment.id}`,
    );
    await act(() => router.navigate("/warranty?inherited=false"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("inherited")).toBe("false"));
    table = await screen.findByRole("table", { name: "보증 목록" });
    await waitFor(() =>
      expect(within(table).queryByRole("link", { name: "SN-NEW" })).not.toBeInTheDocument(),
    );
    expect(chipOf(table, "SN-OLD1")).toBe("SN-NEW가 이어받음");
    expect(chipOf(table, "SN-OLD2")).toBe("새 장비가 이어받음");
    expect(chipOf(table, "SN-OLD3")).toBe("만료 임박");
  });

  it("만료 알림 주소(30일 안)로 열면 조건과 안내를 보이고, 필터는 주소에 담는다", async () => {
    const router = open("/warranty?expiringWithinDays=30");
    await screen.findByRole("table", { name: "보증 목록" });
    expect(screen.getByText(/납품 완료·임시 설치 장비 중 오늘부터 30일 안에/)).toBeInTheDocument();
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("expiringWithinDays")).toBe("30"));

    const ui = userEvent.setup();
    await ui.click(screen.getByLabelText("보증"));
    await ui.click(await screen.findByRole("option", { name: "미확인" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("status")).toBe("UNKNOWN"));
    expect(new URLSearchParams(router.state.location.search).get("status")).toBe("UNKNOWN");
  });

  it("다른 열로 정렬했다 만료일로 돌아오면 곧 끝나는 것부터 본다", async () => {
    open("/warranty");
    const table = await screen.findByRole("table", { name: "보증 목록" });
    const ui = userEvent.setup();
    const sorted = (value: string) =>
      waitFor(() => expect(urls.at(-1)!.searchParams.get("sort")).toBe(value));
    await ui.click(within(table).getByRole("button", { name: "시작일" }));
    await sorted("startDate,desc");
    await ui.click(within(table).getByRole("button", { name: "만료일" }));
    await sorted("endDate,asc");
    await ui.click(within(table).getByRole("button", { name: "만료일" }));
    await sorted("endDate,desc");
  });

  it("여러 대를 알린 만료 알림은 30일 안 목록으로, 한 대면 그 장비로 간다", () => {
    expect(notificationPath({ notificationType: "WARRANTY_EXPIRING" })).toBe(
      "/warranty?expiringWithinDays=30",
    );
    expect(
      notificationPath({
        notificationType: "WARRANTY_EXPIRING",
        target: { type: "EQUIPMENT", id: EQUIPMENT.id },
      }),
    ).toBe(`/equipment/${EQUIPMENT.id}`);
  });
});

describe("S-46 장비 상세의 보증", () => {
  it("보증과 변경 이력을 보이고, 권한이 없으면 고치기 버튼이 없다", async () => {
    ME.permissions = [];
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    expect(await within(section).findByText("만료 임박")).toBeInTheDocument();
    expect(within(screen.getByLabelText("보증 정보")).getByText("2025-12-01")).toBeInTheDocument();
    const history = within(section).getByRole("table", { name: "보증 변경 이력" });
    expect(within(history).getByText(`(없음) → ${CONFIRMED.endDate}`)).toBeInTheDocument();
    expect(within(section).queryByRole("button", { name: "보증 고치기" })).not.toBeInTheDocument();
  });

  it("보증 기록이 없으면 미확인으로 보이고 사유 없이 처음 넣는다", async () => {
    warranty = { ...UNKNOWN, equipment: EQUIPMENT, inheritedFrom: undefined };
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    const ui = userEvent.setup();
    await ui.click(await within(section).findByRole("button", { name: "보증 넣기" }));
    const dialog = await screen.findByRole("dialog", { name: "보증 넣기" });
    await ui.type(within(dialog).getByLabelText("시작일"), "2026-01-01");
    await ui.type(within(dialog).getByLabelText("만료일"), "2027-12-31");
    expect(within(dialog).queryByLabelText("바꾸는 사유")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      startDate: "2026-01-01",
      endDate: "2027-12-31",
      basis: "DELIVERY",
    });
    expect(bodies[0]!.version).toBeNull();
    expect(bodies[0]).not.toHaveProperty("reason");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("넣은 만료일을 바꾸려면 사유가 있어야 하고, 만료일이 시작일보다 앞서면 막는다", async () => {
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    const ui = userEvent.setup();
    await ui.click(await within(section).findByRole("button", { name: "보증 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "보증 고치기" });
    const end = within(dialog).getByLabelText("만료일");

    await ui.clear(end);
    await ui.type(end, "2025-01-01");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(within(dialog).getByText("만료일이 시작일보다 앞섭니다")).toBeInTheDocument();
    expect(
      within(dialog).getByText("넣어 둔 날짜를 바꾸거나 지우는 사유를 넣어 주세요"),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await ui.clear(end);
    await ui.type(end, "2028-12-31");
    await ui.type(within(dialog).getByLabelText("바꾸는 사유 *"), "연장 보증");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ endDate: "2028-12-31", reason: "연장 보증", version: 0 });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await within(section).findByText("2028-12-31")).toBeInTheDocument();
  });

  it("연 채 다시 읽어 와도 연 때의 값·version으로 보내고, 충돌하면 최신 내용 다시 보기로 새 내용에서 다시 연다", async () => {
    server.use(
      http.patch("*/api/v1/equipment/:id/warranty", async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          {
            status: 409,
            code: "VERSION_CONFLICT",
            message: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
            data: null,
          },
          { status: 409 },
        );
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    const ui = userEvent.setup();
    await ui.click(await within(section).findByRole("button", { name: "보증 고치기" }));
    let dialog = await screen.findByRole("dialog", { name: "보증 고치기" });
    await ui.type(within(dialog).getByLabelText("비고"), "메모");

    // 다른 사람이 만료일을 늦췄고, 화면에 돌아와 다시 받아 온다.
    warranty = { ...CONFIRMED, endDate: "2030-12-31", version: 5 };
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await within(section).findByText("2030-12-31")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("바꾸는 사유")).not.toBeInTheDocument();

    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(bodies[0]).toMatchObject({ endDate: CONFIRMED.endDate, note: "메모", version: 0 });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(within(section).getByRole("button", { name: "보증 고치기" }));
    dialog = await screen.findByRole("dialog", { name: "보증 고치기" });
    expect(within(dialog).getByLabelText("만료일")).toHaveValue("2030-12-31");
  });

  it("저장의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 보증을 다시 읽는다", async () => {
    server.use(
      http.patch("*/api/v1/equipment/:id/warranty", () => {
        warranty = { ...CONFIRMED, note: "연장 예정", version: 1 };
        return HttpResponse.error();
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    const ui = userEvent.setup();
    await ui.click(await within(section).findByRole("button", { name: "보증 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "보증 고치기" });
    await ui.type(within(dialog).getByLabelText("비고"), "연장 예정");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다. 다시 보내기 전에/),
    ).toBeInTheDocument();
    expect(within(section).queryByText("연장 예정")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await within(section).findByText("연장 예정")).toBeInTheDocument();
  });

  it("시작 기준만 바꿔도 Esc로 닫지 않는다", async () => {
    open(`/equipment/${EQUIPMENT.id}`);
    const section = await screen.findByRole("region", { name: "보증" });
    const ui = userEvent.setup();
    // 고친 것이 없으면 Esc로 닫힌다.
    await ui.click(await within(section).findByRole("button", { name: "보증 고치기" }));
    await screen.findByRole("dialog", { name: "보증 고치기" });
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(within(section).getByRole("button", { name: "보증 고치기" }));
    const dialog = await screen.findByRole("dialog", { name: "보증 고치기" });
    await ui.click(within(dialog).getByRole("combobox", { name: "시작 기준" }));
    await ui.click(await screen.findByRole("option", { name: "구매일" }));
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 400));
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "보증 고치기" })).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "시작 기준" })).toHaveTextContent("구매일");
  });

  it("보증을 못 읽으면 그 칸에서 다시 시도한다", async () => {
    server.use(
      http.get("*/api/v1/equipment/:id/warranty", () =>
        HttpResponse.json({ status: 500, code: "INTERNAL_ERROR" }, { status: 500 }),
      ),
    );
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={createMemoryRouter(routes, { initialEntries: [`/equipment/${EQUIPMENT.id}`] })}
        />
      </QueryClientProvider>,
    );
    const section = await screen.findByRole("region", { name: "보증" });
    const alert = await within(section).findByRole("alert");
    server.resetHandlers();
    await userEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await within(section).findByText("2025-12-01")).toBeInTheDocument();
    expect(within(section).queryByRole("alert")).not.toBeInTheDocument();
  });
});
