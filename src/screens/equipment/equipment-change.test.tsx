import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  approverHandler,
  APPROVERS,
  layoutHandlers,
  emptyWarrantyHandler,
} from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

// S-46 장비 시리얼·메모 수정과 반품·교체 링크, S-85 기준일 전 납품 장비 등록.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: true,
  isActive: true,
};
const CABLE = {
  ...UPS,
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "0999",
  productName: "케이블",
  serialManaged: false,
};
// 단종돼 사용 중지된 모델. 지난 납품이라 S-85에서는 고를 수 있다.
const OLD_UPS = {
  ...UPS,
  id: "0195f0b2-0000-7000-8000-0000000000b3",
  itemCode: "GXT5-3K",
  productName: "단종 UPS",
  isActive: false,
};
const CUSTOMER = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  partnerName: "서울병원",
  roles: ["CUSTOMER"],
  isActive: true,
};
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000e9",
  projectCode: "P-1",
  projectName: "서울 병원",
  status: "COMPLETED",
};
const SALES = {
  id: "0195f0b2-0000-7000-8000-0000000003d9",
  tradeType: "SALES",
  documentNo: "SO-7",
  documentDate: "2025-10-01",
};
const EQUIPMENT = {
  id: "0195f0b2-0000-7000-8000-00000000e001",
  serialNo: "SN-001",
  serialStatus: "CONFIRMED",
  product: { id: UPS.id, itemCode: UPS.itemCode, productName: UPS.productName },
  status: "IN_STOCK",
  ownerType: "OWN",
  lastEventDate: "2026-12-01",
  note: "외관 긁힘",
  version: 3,
  events: [
    {
      id: "0195f0b2-0000-7000-8000-0000000002a1",
      eventType: "SERIAL_CORRECTED",
      businessDate: "2026-12-02",
      oldValue: "SN-000",
      newValue: "SN-001",
      note: "오타",
      createdBy: { id: ME.id, name: "박창고" },
      createdAt: "2026-12-02T01:00:00Z",
    },
  ],
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let equipment: Record<string, unknown> = EQUIPMENT;
let cutover: Record<string, unknown> = { cutoverDate: "2026-01-01", locked: false, version: 1 };
let requests: { body: unknown; key: string | null }[] = [];
let urls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  emptyWarrantyHandler,
  approverHandler,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/equipment/:id", () => ok(equipment)),
  http.get("*/api/v1/allocation", () => page([])),
  http.get("*/api/v1/inventory/cutover", () => ok(cutover)),
  http.get("*/api/v1/product", ({ request }) => {
    urls.push(new URL(request.url));
    return page([UPS, CABLE, OLD_UPS]);
  }),
  http.get("*/api/v1/partner", () => page([CUSTOMER])),
  http.get("*/api/v1/project", ({ request }) => {
    urls.push(new URL(request.url));
    return page([PROJECT]);
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return page([SALES]);
  }),
);

function capture(method: "post" | "patch", path: string, respond: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      requests.push({ body: await request.json(), key: request.headers.get("Idempotency-Key") });
      return respond();
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
  server.resetHandlers();
  me = ME;
  equipment = EQUIPMENT;
  cutover = { cutoverDate: "2026-01-01", locked: false, version: 1 };
  requests = [];
  urls = [];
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

async function pick(
  ui: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  label: string,
  option: RegExp,
) {
  await ui.click(within(box).getByRole("combobox", { name: label }));
  await ui.click(await screen.findByRole("option", { name: option }));
}

/** 시리얼·메모 수정은 머리의 처리 메뉴 맨 끝에 있다. */
async function openEdit(ui: ReturnType<typeof userEvent.setup>) {
  await ui.click(await screen.findByRole("button", { name: "처리" }));
  await ui.click(await screen.findByRole("menuitem", { name: "시리얼·메모 수정" }));
}

describe("S-46 장비 시리얼·메모 수정", () => {
  it("메모와 바뀐 값 이력을 보이고, STOCK_OPERATE가 없으면 수정 버튼이 없다", async () => {
    open(`/equipment/${EQUIPMENT.id}`);
    expect(
      within(await screen.findByLabelText("장비 정보")).getByText("외관 긁힘"),
    ).toBeInTheDocument();
    const history = screen.getByRole("table", { name: "장비 이력" });
    expect(within(history).getByText("시리얼 수정")).toBeInTheDocument();
    expect(within(history).getByText("SN-000 → SN-001")).toBeInTheDocument();
    // 시리얼·메모 수정은 처리 메뉴 안에 있다. 권한이 없으면 메뉴가 없다.
    expect(screen.queryByRole("button", { name: "처리" })).not.toBeInTheDocument();
  });

  it("확인된 시리얼을 바꾸려면 사유와 승인자가 필요하고 version과 함께 보낸다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("patch", "*/api/v1/equipment/:id", () => ok(equipment));
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("확인된 시리얼을 바꾸면 확인 요청이 생깁니다"),
    ).toBeInTheDocument();
    const serial = within(dialog).getByLabelText("시리얼 *");
    await ui.clear(serial);
    await ui.type(serial, "SN-002");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText("시리얼을 바꾸는 사유를 넣어 주세요"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("승인자를 골라 주세요")).toBeInTheDocument();
    expect(requests).toHaveLength(0);

    await ui.type(within(dialog).getByLabelText("바꾸는 사유 *"), "라벨 오기");
    // 본인도 고를 수 있다.
    await ui.click(within(dialog).getByRole("combobox", { name: "승인자" }));
    expect(await screen.findByRole("option", { name: "김조회 (나)" })).toBeInTheDocument();
    await ui.click(screen.getByRole("option", { name: "박승인" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.body).toEqual({
      serialNo: "SN-002",
      reason: "라벨 오기",
      reviewerId: APPROVERS[1]!.id,
      version: 3,
    });
  });

  it("미확인 시리얼은 사유 없이 채우고, 메모만 지울 수도 있다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, serialNo: null, serialStatus: "UNKNOWN" };
    capture("patch", "*/api/v1/equipment/:id", () => ok(equipment));
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("시리얼"), "SN-NEW");
    await ui.clear(within(dialog).getByLabelText("메모"));
    expect(within(dialog).queryByLabelText("바꾸는 사유")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "승인자" })).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.body).toEqual({ serialNo: "SN-NEW", note: "", version: 3 });
  });

  it("취소하고 다시 열면 저장된 값으로 열리고, 고치지 않았으면 Esc로 닫힌다", async () => {
    me = withPermissions("STOCK_OPERATE");
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    const openDialog = async () => {
      await openEdit(ui);
      return screen.findByRole("dialog");
    };
    let dialog = await openDialog();
    await ui.type(within(dialog).getByLabelText("시리얼 *"), "-X");
    await ui.type(within(dialog).getByLabelText("메모"), " 취소할 메모");
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openDialog();
    expect(within(dialog).getByLabelText("시리얼 *")).toHaveValue("SN-001");
    expect(within(dialog).getByLabelText("메모")).toHaveValue("외관 긁힘");
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("연 채 다시 읽어 와도 넣던 값과 연 때의 version으로 보내고, 충돌하면 최신 내용 다시 보기로 새 내용에서 다시 연다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("patch", "*/api/v1/equipment/:id", () => fail(409, "VERSION_CONFLICT"));
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    let dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모"), " 추가");

    // 다른 사람이 시리얼을 고쳤고, 화면에 돌아와 다시 받아 온다.
    equipment = { ...EQUIPMENT, serialNo: "SN-777", version: 4 };
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await screen.findByRole("heading", { name: "SN-777", hidden: true });
    expect(within(dialog).getByLabelText("메모")).toHaveValue("외관 긁힘 추가");

    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    const reload = await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" });
    expect(requests[0]!.body).toEqual({ note: "외관 긁힘 추가", version: 3 });
    expect(within(dialog).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    await ui.click(reload);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await openEdit(ui);
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("시리얼 *")).toHaveValue("SN-777");
    await ui.type(within(dialog).getByLabelText("메모"), " 다시");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.body).toEqual({ note: "외관 긁힘 다시", version: 4 });
  });

  it("저장의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 장비를 다시 읽는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("patch", "*/api/v1/equipment/:id", () => {
      equipment = { ...EQUIPMENT, note: "외관 긁힘 추가", version: 4 };
      return HttpResponse.error();
    });
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모"), " 추가");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다. 다시 보내기 전에/),
    ).toBeInTheDocument();
    const info = screen.getByLabelText("장비 정보");
    expect(within(info).getByText("외관 긁힘")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await within(info).findByText("외관 긁힘 추가")).toBeInTheDocument();
  });

  // 처리 메뉴 안에서 여는 대화상자라 공용 사례(test-dialogs)가 아니라 여기서 본다.
  it("보내는 동안에는 닫을 수 없고, 응답이 오면 닫는다", async () => {
    me = withPermissions("STOCK_OPERATE");
    let answer: (() => void) | undefined;
    server.use(
      http.patch("*/api/v1/equipment/:id", async () => {
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.error();
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모"), " 긁힘");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(answer).toBeDefined());
    const cancel = within(dialog).getByRole("button", { name: "취소" });
    expect(cancel).toBeDisabled();

    answer!();
    await waitFor(() => expect(cancel).toBeEnabled());
    await ui.click(cancel);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("서버가 준 칸별 오류를 칸 이름과 함께 보인다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("patch", "*/api/v1/equipment/:id", () =>
      fail(400, "VALIDATION_FAILED", "", {
        errors: [{ field: "serialNo", code: "SIZE", message: "100자까지 넣을 수 있습니다" }],
      }),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모"), " 추가");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText("시리얼: 100자까지 넣을 수 있습니다"),
    ).toBeInTheDocument();
  });

  it("납품한 장비라 막히면 서버 문구를 보여 준다", async () => {
    me = withPermissions("STOCK_OPERATE");
    capture("patch", "*/api/v1/equipment/:id", () =>
      fail(403, "FORBIDDEN", "기록 정정 권한(RECORD_CORRECT)이 있어야 고칠 수 있습니다"),
    );
    open(`/equipment/${EQUIPMENT.id}`);
    const ui = userEvent.setup();
    await openEdit(ui);
    const dialog = await screen.findByRole("dialog");
    await ui.type(within(dialog).getByLabelText("메모"), " 추가");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
  });
});

describe("S-46 납품된 장비의 반품·교체", () => {
  it("고객 반품·교체해 주기로 그 장비를 넘긴다", async () => {
    me = withPermissions("STOCK_OPERATE");
    equipment = { ...EQUIPMENT, status: "DELIVERED", project: PROJECT, deliveredPartner: CUSTOMER };
    open(`/equipment/${EQUIPMENT.id}`);
    await userEvent.setup().click(await screen.findByRole("button", { name: "처리" }));
    expect(await screen.findByRole("menuitem", { name: "교체해 주기" })).toHaveAttribute(
      "href",
      `/stock/exchange?equipment=${EQUIPMENT.id}`,
    );
    expect(screen.getByRole("menuitem", { name: "고객 반품" })).toHaveAttribute(
      "href",
      `/stock/customer-return?equipment=${EQUIPMENT.id}`,
    );
  });
});

describe("S-85 기준일 전 납품 장비 등록", () => {
  it("STOCK_ADJUST가 없으면 화면을 보여 주지 않는다", async () => {
    open("/admin/pre-cutover-delivery");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("기준일이 없으면 먼저 정하라고 안내한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    cutover = { locked: false, version: 0 };
    open("/admin/pre-cutover-delivery");
    expect(await screen.findByText(/기준일을 먼저 정해 주세요/)).toBeInTheDocument();
  });

  it("시리얼 제품·기준일 전 납품일만 받고, 끝난 프로젝트의 매출서도 연결해 등록한다", async () => {
    me = withPermissions("STOCK_ADJUST");
    capture("post", "*/api/v1/equipment/pre-cutover-delivery", () =>
      ok([{ id: "0195f0b2-0000-7000-8000-00000000e009", serialNo: "OLD-1" }], 201),
    );
    const router = open("/admin/pre-cutover-delivery");
    const ui = userEvent.setup();
    const line = await screen.findByRole("group", { name: "1번 줄" });
    await pick(ui, line, "제품", /케이블/);
    const date = within(line).getByLabelText("납품일 *");
    await ui.type(date, "2026-02-01");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(await within(line).findByText("시리얼 관리 제품만 장비로 넣습니다")).toBeInTheDocument();
    expect(
      within(line).getByText("기준일(2026-01-01)보다 앞선 날이어야 합니다"),
    ).toBeInTheDocument();
    expect(requests).toHaveLength(0);

    expect(urls.find((u) => u.pathname === "/api/v1/product")!.searchParams.has("isActive")).toBe(
      false,
    );
    await pick(ui, line, "제품", /단종 UPS \(사용 중지\)/);
    await ui.type(within(line).getByLabelText("시리얼"), "OLD-1");
    await pick(ui, line, "납품처", /서울병원/);
    await pick(ui, line, "프로젝트", /서울 병원/);
    expect(urls.find((u) => u.pathname === "/api/v1/project")!.searchParams.has("status")).toBe(
      false,
    );
    await pick(ui, line, "매출서 (선택)", /SO-7/);
    await ui.clear(date);
    await ui.type(date, "2025-10-02");
    await ui.click(screen.getByRole("button", { name: "등록" }));

    expect(await screen.findByRole("link", { name: "OLD-1" })).toBeInTheDocument();
    expect(requests[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(requests[0]!.body).toEqual({
      items: [
        {
          productId: OLD_UPS.id,
          serialNo: "OLD-1",
          deliveredPartnerId: CUSTOMER.id,
          projectId: PROJECT.id,
          deliveredDate: "2025-10-02",
          salesDocumentId: SALES.id,
        },
      ],
    });

    // 등록하고 비운 폼은 떠날 때 묻지 않는다.
    await act(() => router.navigate("/equipment"));
    expect(router.state.location.pathname).toBe("/equipment");
  });

  it("서버가 짚은 줄의 칸에 오류를 붙이고, 넣던 값이 있으면 떠나기 전에 묻는다", async () => {
    me = withPermissions("STOCK_ADJUST");
    let answer = () => undefined as void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.post("*/api/v1/equipment/pre-cutover-delivery", async () => {
        await answered;
        return fail(400, "VALIDATION_FAILED", "입력 내용을 확인해 주세요", {
          errors: [
            {
              field: "items[0].deliveredPartnerId",
              code: "NOT_FOUND",
              message: "없는 거래처입니다",
            },
          ],
        });
      }),
    );
    const router = open("/admin/pre-cutover-delivery");
    const ui = userEvent.setup();
    const line = await screen.findByRole("group", { name: "1번 줄" });
    // 빈 채로 보내면 첫 필수 칸으로 간다.
    await ui.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(within(line).getByRole("combobox", { name: "제품" })).toHaveFocus());
    await pick(ui, line, "제품", /단종 UPS/);
    await pick(ui, line, "납품처", /서울병원/);
    await pick(ui, line, "프로젝트", /서울 병원/);
    await ui.type(within(line).getByLabelText("납품일 *"), "2025-10-02");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    // 보내는 동안에는 줄을 빼거나 고칠 수 없다.
    const form = screen.getByRole("form", { name: "기준일 전 납품 장비 등록" });
    await waitFor(() => expect(form).toHaveAttribute("inert"));
    answer();
    expect(await within(line).findByText("없는 거래처입니다")).toBeInTheDocument();
    expect(form).not.toHaveAttribute("inert");
    await waitFor(() =>
      expect(within(line).getByRole("combobox", { name: "납품처" })).toHaveFocus(),
    );

    await act(() => router.navigate("/equipment"));
    expect(
      await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/pre-cutover-delivery");
  });
});
