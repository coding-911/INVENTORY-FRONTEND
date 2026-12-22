import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, serverMessage } from "../../test-handlers";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const P1 = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  projectCode: "P-2026-000001",
  projectName: "서울 데이터센터",
  status: "ACTIVE",
  isStock: false,
  documents: [],
  version: 0,
};
const P2 = {
  ...P1,
  id: "0195f0b2-0000-7000-8000-0000000000d2",
  projectCode: "P-2026-000002",
  projectName: "부산 센터",
};
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: false,
  isActive: true,
};
const RACK = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "02000001",
  productName: "랙 PDU",
  serialManaged: true,
  isActive: true,
};
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000f1", partnerName: "한빛전자" };
const USER = { id: ME.id, name: "박창고" };

const A1 = {
  id: "0195f0b2-0000-7000-8000-00000000a001",
  target: {
    type: "PROJECT",
    project: { id: P1.id, projectCode: P1.projectCode, projectName: P1.projectName },
  },
  product: { id: UPS.id, itemCode: UPS.itemCode, productName: UPS.productName },
  sourceType: "STOCK",
  ownerType: "OWN",
  quantity: 5,
  consumedQuantity: 2,
  remainingQuantity: 3,
  status: "ACTIVE",
  createdBy: USER,
  createdAt: "2026-12-01T01:00:00Z",
  version: 0,
};
const A1_DETAIL = {
  ...A1,
  events: [
    {
      action: "ALLOCATE",
      quantity: 5,
      reason: "초도 배정",
      actedBy: USER,
      actedAt: "2026-12-01T01:00:00Z",
    },
    { action: "CONSUME", quantity: 2, actedBy: USER, actedAt: "2026-12-02T01:00:00Z" },
    { action: "CHANGE", quantity: 1, actedBy: USER, actedAt: "2026-12-03T01:00:00Z" },
    {
      action: "MOVE_OUT",
      quantity: 1,
      actedBy: USER,
      actedAt: "2026-12-04T01:00:00Z",
      relatedAllocation: {
        id: "0195f0b2-0000-7000-8000-00000000a002",
        target: {
          type: "PROJECT",
          project: { id: P2.id, projectCode: P2.projectCode, projectName: P2.projectName },
        },
      },
    },
  ],
};
const A2_ID = "0195f0b2-0000-7000-8000-00000000a002";
const PO_DOC = "0195f0b2-0000-7000-8000-0000000000e7";
const PO_LINE = "0195f0b2-0000-7000-8000-0000000000e8";
const PO_LINE_FULL = "0195f0b2-0000-7000-8000-0000000000e9";
const PO_REF = {
  id: PO_LINE,
  lineNo: 1,
  documentId: PO_DOC,
  documentNo: "PO-7",
  tradeType: "PURCHASE",
  partner: PARTNER,
};
/** 발주 품목에 건 예정 배정 */
const A3 = {
  ...A1,
  id: "0195f0b2-0000-7000-8000-00000000a003",
  target: {
    type: "PROJECT",
    project: { id: P2.id, projectCode: P2.projectCode, projectName: P2.projectName },
  },
  product: { id: RACK.id, itemCode: RACK.itemCode, productName: RACK.productName },
  sourceType: "PLANNED",
  sourceTradeLine: PO_REF,
  ownerType: undefined,
  quantity: 4,
  consumedQuantity: 0,
  remainingQuantity: 4,
};
const PLANNED_CANDIDATES = [
  {
    tradeLine: PO_REF,
    project: { id: P2.id, projectCode: P2.projectCode, projectName: P2.projectName },
    remainingQuantity: 10,
    plannedAllocated: 4,
  },
  {
    tradeLine: { ...PO_REF, id: PO_LINE_FULL, lineNo: 2 },
    project: { id: P2.id, projectCode: P2.projectCode, projectName: P2.projectName },
    remainingQuantity: 2,
    plannedAllocated: 2,
  },
];

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });
const fail = (code: string, details?: unknown) =>
  HttpResponse.json(
    { status: 400, code, message: serverMessage(code), data: details ? { details } : null },
    { status: 400 },
  );

let urls: URL[] = [];
let availableCalls = 0;
let equipmentUrls: URL[] = [];
let sent: { path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/allocation", ({ request }) => {
    urls.push(new URL(request.url));
    return ok({
      items: [A1, A3],
      page: 1,
      size: 50,
      totalCount: 2,
      summary: { stockQuantity: 3, receivedQuantity: 0, plannedQuantity: 4 },
    });
  }),
  http.get("*/api/v1/allocation/available/equipment", ({ request }) => {
    const url = new URL(request.url);
    equipmentUrls.push(url);
    const serial = url.searchParams.get("serialNo");
    const items = [
      {
        equipment: { id: "0195f0b2-0000-7000-8000-00000000e001", serialNo: "SN-001" },
        ownerType: "OWN",
        location: { id: "0195f0b2-0000-7000-8000-0000000000c1", locationCode: "A-01" },
      },
    ];
    // 시리얼로 찾기 전에는 120대 중 첫 페이지라고 답한다.
    return ok({ items, page: 1, size: 50, totalCount: serial ? 1 : 120 });
  }),
  http.get("*/api/v1/allocation/available", ({ request }) => {
    availableCalls++;
    const productId = new URL(request.url).searchParams.get("productId");
    return productId === RACK.id
      ? ok({
          productId,
          availableQuantity: 1,
          owners: [
            { ownerType: "OWN", stockQuantity: 1, allocatedQuantity: 0, availableQuantity: 1 },
          ],
        })
      : ok({
          productId,
          availableQuantity: 3,
          owners: [
            { ownerType: "OWN", stockQuantity: 8, allocatedQuantity: 5, availableQuantity: 3 },
            {
              ownerType: "THIRD_PARTY",
              ownerPartner: PARTNER,
              stockQuantity: 2,
              allocatedQuantity: 2,
              availableQuantity: 0,
            },
          ],
          plannedCandidates: PLANNED_CANDIDATES,
        });
  }),
  http.get("*/api/v1/allocation/:id", () => ok(A1_DETAIL)),
  http.get("*/api/v1/project", ({ request }) => {
    urls.push(new URL(request.url));
    return page([P1, P2]);
  }),
  http.get("*/api/v1/project/:id", ({ params }) => ok(params.id === P2.id ? P2 : P1)),
  http.get("*/api/v1/product", () => page([UPS, RACK])),
  http.get("*/api/v1/product/:id", () => ok(UPS)),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  urls = [];
  sent = [];
  availableCalls = 0;
  equipmentUrls = [];
});
afterAll(() => server.close());

function loginWith(...permissions: string[]) {
  server.use(http.get("*/api/v1/user/me", () => ok({ ...ME, permissions })));
}

/** 바꾸는 요청을 받아 둔다. */
function capture(
  method: "post" | "patch",
  path: string,
  respond: () => Response | Promise<Response>,
) {
  server.use(
    http[method](path, async ({ request }) => {
      sent.push({
        path: new URL(request.url).pathname,
        body: await request.json(),
        key: request.headers.get("Idempotency-Key"),
      });
      return respond();
    }),
  );
}

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const allocationUrls = () => urls.filter((u) => u.pathname === "/api/v1/allocation");

describe("S-50 배정 현황", () => {
  it("권한이 없어도 보고, 상태를 고르지 않으면 활성만 부른다. 배정하기는 보이지 않는다", async () => {
    open("/allocations");
    const table = await screen.findByRole("table", { name: "배정 목록" });
    expect(
      await within(table).findByRole("link", { name: "P-2026-000001 서울 데이터센터" }),
    ).toHaveAttribute("href", `/projects/${P1.id}`);
    expect(within(table).getByText("보유 재고")).toBeInTheDocument();
    expect(table.querySelector(`a[href="/allocations/${A1.id}"]`)).not.toBeNull();
    expect(within(table).getByRole("link", { name: "PO-7 · 1번" })).toHaveAttribute(
      "href",
      `/trade-documents/${PO_DOC}`,
    );
    // 예정 배정은 아직 받지 않은 재고라 소유가 없다.
    const planned = within(table)
      .getByRole("link", { name: "PO-7 · 1번" })
      .closest("tr") as HTMLElement;
    expect(within(planned).getByText("—")).toBeInTheDocument();
    expect(within(planned).queryByText("자사")).not.toBeInTheDocument();
    expect(screen.getByLabelText("출처별 배정 중 수량")).toHaveTextContent(
      "배정 중인 남은 수량: 보유 재고 3 · 검수 대기 0 · 발주 예정 4",
    );
    expect(allocationUrls()[0]!.searchParams.getAll("status")).toEqual(["ACTIVE"]);
    expect(screen.queryByRole("link", { name: "배정하기" })).not.toBeInTheDocument();
  });

  it("목록의 상태 칩에 뜻이 있고, 마지막 동작으로 푼 배정과 옮겨서 끝난 배정을 가린다 (AL8)", async () => {
    server.use(
      http.get("*/api/v1/allocation", () =>
        page([
          A1,
          {
            ...A1,
            id: "0195f0b2-0000-7000-8000-0000000007f9",
            status: "RELEASED",
            lastAction: "RELEASE",
          },
          {
            ...A1,
            id: "0195f0b2-0000-7000-8000-0000000007fa",
            status: "RELEASED",
            lastAction: "MOVE_OUT",
          },
        ]),
      ),
    );
    open("/allocations?status=ACTIVE&status=RELEASED");
    const table = await screen.findByRole("table", { name: "배정 목록" });
    const chipOf = async (label: string) =>
      (await within(table).findByText(label, { selector: ".MuiChip-label" })).closest(
        ".MuiChip-root",
      );
    expect(await chipOf("배정 중")).toHaveAccessibleDescription(
      "남은 수량이 이 대상 몫으로 잡혀 있습니다.",
    );
    expect(await chipOf("해제")).toHaveAccessibleDescription(
      "남은 수량을 풀어 끝난 배정입니다. 다시 쓰려면 새로 배정합니다.",
    );
    expect(await chipOf("옮김")).toHaveAccessibleDescription(
      "남은 수량을 모두 다른 대상으로 옮겨 끝난 배정입니다.",
    );
  });

  it("주소의 프로젝트로 찾고 고르기 칸에 이름을 보인다. 배정하기는 그 프로젝트로 연다", async () => {
    loginWith("STOCK_OPERATE");
    open(`/allocations?projectId=${P1.id}`);
    await screen.findByRole("table", { name: "배정 목록" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    expect(allocationUrls()[0]!.searchParams.get("projectId")).toBe(P1.id);
    expect(screen.getByRole("link", { name: "배정하기" })).toHaveAttribute(
      "href",
      `/allocations/new?projectId=${P1.id}`,
    );
  });
});

describe("S-50 배정 상세", () => {
  it("권한이 없으면 정보와 이력만 보고 바꾸는 버튼은 없다", async () => {
    open(`/allocations/${A1.id}`);
    expect(await screen.findByRole("heading", { name: "01230850 UPS 3kVA" })).toBeInTheDocument();
    const history = screen.getByRole("table", { name: "배정 이력" });
    expect(within(history).getByText("초도 배정")).toBeInTheDocument();
    expect(within(history).getByText("출고 소진")).toBeInTheDocument();
    // 늘린 수량은 +로, 옮김은 상대 배정으로 가는 링크와 함께 보인다.
    expect(within(history).getByText("+1")).toBeInTheDocument();
    expect(
      within(history).getByRole("link", { name: `${P2.projectCode} ${P2.projectName}` }),
    ).toHaveAttribute("href", `/allocations/${A2_ID}`);
    expect(screen.getByText("남은 수량", { selector: "dt" }).nextElementSibling).toHaveTextContent(
      "3",
    );
    expect(screen.queryByRole("button", { name: /배정 해제/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /배정 옮기기/ })).not.toBeInTheDocument();
  });

  it("전환으로 끝난 검수 대기 배정은 전환됨으로 보이고, 이력 화살표는 출처 단계로 방향을 가린다", async () => {
    const related = (id: string, sourceType: string) => ({
      id,
      sourceType,
      target: A3.target,
    });
    server.use(
      http.get("*/api/v1/allocation/:id", () =>
        ok({
          ...A3,
          sourceType: "RECEIVED",
          status: "CONSUMED",
          quantity: 4,
          consumedQuantity: 4,
          remainingQuantity: 0,
          events: [
            {
              action: "CONVERT",
              quantity: 4,
              actedBy: USER,
              actedAt: "2026-12-01T01:00:00Z",
              relatedAllocation: related("0195f0b2-0000-7000-8000-00000000a010", "PLANNED"),
            },
            {
              action: "CONVERT",
              quantity: 4,
              actedBy: USER,
              actedAt: "2026-12-02T01:00:00Z",
              relatedAllocation: related("0195f0b2-0000-7000-8000-00000000a011", "STOCK"),
            },
          ],
        }),
      ),
    );
    open(`/allocations/${A3.id}`);
    const history = await screen.findByRole("table", { name: "배정 이력" });
    expect(screen.getByText("전환됨")).toBeInTheDocument();
    expect(screen.getByText("전환 수량", { selector: "dt" }).nextElementSibling).toHaveTextContent(
      "4",
    );
    expect(screen.getByText("소유", { selector: "dt" }).nextElementSibling).toHaveTextContent("—");
    const rows = within(history).getAllByRole("row").slice(1);
    // 발주 예정에서 받아 왔고(←), 검수로 보유 배정이 되어 나갔다(→).
    expect(rows[0]).toHaveTextContent("전환 ←");
    expect(rows[1]).toHaveTextContent("전환 →");
  });

  it("수량은 소진된 수량보다 적게 줄이지 못하고, 바꾸면 version·사유·중복 요청 키를 보낸다", async () => {
    loginWith("STOCK_OPERATE");
    capture("patch", "*/api/v1/allocation/:id", () =>
      ok({ ...A1_DETAIL, quantity: 4, version: 1 }),
    );
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 수량 바꾸기/ }));
    const dialog = await screen.findByRole("dialog");
    const quantity = within(dialog).getByRole("textbox", { name: "배정 수량" });
    await ui.clear(quantity);
    await ui.type(quantity, "1");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      within(dialog).getByText("소진된 수량(2)보다 적게 줄일 수 없습니다"),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await ui.clear(quantity);
    await ui.type(quantity, "4");
    await ui.type(within(dialog).getByLabelText("사유"), "일부 취소");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/v1/allocation/${A1.id}`);
    expect(sent[0]!.body).toEqual({ quantity: 4, reason: "일부 취소", version: 0 });
    expect(sent[0]!.key).toBeTruthy();
    expect(await screen.findByText("배정을 바꿨습니다")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("일부를 옮긴 뒤 수량·비고를 열면 줄어든 수량으로 채우고, 비고만 고치면 수량은 보내지 않는다", async () => {
    loginWith("STOCK_OPERATE");
    let detail: object = A1_DETAIL;
    server.use(http.get(`*/api/v1/allocation/${A1.id}`, () => ok(detail)));
    capture("post", "*/api/v1/allocation/:id/move", () => {
      detail = { ...A1_DETAIL, quantity: 3, remainingQuantity: 1, version: 1 };
      return ok(
        {
          from: detail,
          to: { ...A1, id: A2_ID, target: { type: "PROJECT", project: P2 }, quantity: 2 },
        },
        201,
      );
    });
    capture("patch", "*/api/v1/allocation/:id", () => ok({ ...detail, note: "메모", version: 2 }));
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 옮기기/ }));
    let dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "옮길 프로젝트" }));
    await ui.click(await screen.findByRole("option", { name: /부산 센터/ }));
    await ui.type(within(dialog).getByLabelText("옮길 수량"), "2");
    await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
    expect(await screen.findByText(/부산 센터에 2개를 옮겼습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(
        screen.getByText("배정 수량", { selector: "dt" }).nextElementSibling,
      ).toHaveTextContent("3"),
    );

    // 고친 것이 없으니 Esc로 닫힌다.
    await ui.click(screen.getByRole("button", { name: /배정 수량 바꾸기/ }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "배정 수량" })).toHaveValue("3");
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: /배정 수량 바꾸기/ }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "배정 수량" })).toHaveValue("3");
    await ui.type(within(dialog).getByLabelText("비고"), "메모");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ note: "메모", version: 1 });
  });

  it("수량·비고를 연 채 다시 읽어 와도 연 때 값·version을 써서 다른 사람의 변경을 되돌리지 않는다", async () => {
    loginWith("STOCK_OPERATE");
    let detail: object = A1_DETAIL;
    server.use(http.get(`*/api/v1/allocation/${A1.id}`, () => ok(detail)));
    // 서버는 옛 version을 받으면 충돌로 막는다.
    capture("patch", "*/api/v1/allocation/:id", () => fail("VERSION_CONFLICT"));
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 수량 바꾸기/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "배정 수량" })).toHaveValue("5");

    // 다른 사람이 수량을 3으로 줄였고, 창으로 돌아와 배정을 다시 받아 온다.
    detail = { ...A1_DETAIL, quantity: 3, remainingQuantity: 1, version: 1 };
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() =>
      expect(
        screen.getByText("배정 수량", { selector: "dt" }).nextElementSibling,
      ).toHaveTextContent("3"),
    );
    focusManager.setFocused(undefined);

    expect(within(dialog).getByRole("textbox", { name: "배정 수량" })).toHaveValue("5");
    await ui.type(within(dialog).getByLabelText("비고"), "메모");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ note: "메모", version: 0 });
    expect(
      await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }),
    ).toBeInTheDocument();
  });

  it("다른 프로젝트로 옮기면 옮긴 배정으로 가는 링크를 보인다. 같은 프로젝트는 막는다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation/:id/move", () =>
      ok(
        {
          from: { ...A1, quantity: 3, remainingQuantity: 1, version: 1 },
          to: { ...A1, id: A2_ID, target: { type: "PROJECT", project: P2 }, quantity: 2 },
        },
        201,
      ),
    );
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 옮기기/ }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "옮길 프로젝트" }));
    await ui.click(await screen.findByRole("option", { name: /서울 데이터센터/ }));
    await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
    expect(within(dialog).getByText("지금 배정된 프로젝트입니다")).toBeInTheDocument();
    expect(
      urls.find((u) => u.pathname === "/api/v1/project")!.searchParams.get("includeStock"),
    ).toBe("false");

    await ui.click(within(dialog).getByRole("combobox", { name: "옮길 프로젝트" }));
    await ui.click(await screen.findByRole("option", { name: /부산 센터/ }));
    await ui.type(within(dialog).getByLabelText("옮길 수량"), "2");
    await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/v1/allocation/${A1.id}/move`);
    expect(sent[0]!.body).toEqual({ projectId: P2.id, quantity: 2, version: 0 });
    expect(await screen.findByText(/부산 센터에 2개를 옮겼습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "옮긴 배정 보기" })).toHaveAttribute(
      "href",
      `/allocations/${A2_ID}`,
    );
  });

  it("해제는 version을 보내고, 다른 사람이 먼저 고쳤으면 다시 불러오기를 보인다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation/:id/release", () =>
      HttpResponse.json(
        {
          status: 409,
          code: "VERSION_CONFLICT",
          message: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
          data: null,
        },
        { status: 409 },
      ),
    );
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 해제/ }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/남은 3개를 풉니다. 배정 가능 수량으로 돌아갑니다/),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "해제" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 0 });
    expect(
      await within(dialog).findByText("다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요"),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "최신 내용 다시 보기" })).toBeInTheDocument();
  });

  it.each([
    { button: /배정 수량 바꾸기/, confirm: "저장", path: "", method: "patch" as const },
    { button: /배정 옮기기/, confirm: "옮기기", path: "/move", method: "post" as const },
    { button: /배정 해제/, confirm: "해제", path: "/release", method: "post" as const },
  ])(
    "$confirm: 보내는 중에는 닫을 수 없고, 응답을 못 받으면 닫을 때 배정을 다시 읽는다. 연 동안에는 읽지 않는다",
    async ({ button, confirm, path, method }) => {
      loginWith("STOCK_OPERATE");
      let detail: object = A1_DETAIL;
      let reply = () => {};
      const held = new Promise<void>((resolve) => (reply = resolve));
      server.use(http.get(`*/api/v1/allocation/${A1.id}`, () => ok(detail)));
      capture(method, `*/api/v1/allocation/:id${path}`, async () => {
        detail = { ...A1_DETAIL, note: "반영된 배정", version: 1 };
        await held;
        return HttpResponse.error();
      });
      open(`/allocations/${A1.id}`);
      const ui = userEvent.setup();
      await ui.click(await screen.findByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog");
      if (confirm === "저장") await ui.type(within(dialog).getByLabelText("비고"), "메모");
      if (confirm === "옮기기") {
        await ui.click(within(dialog).getByRole("combobox", { name: "옮길 프로젝트" }));
        await ui.click(await screen.findByRole("option", { name: /부산 센터/ }));
      }
      await ui.click(within(dialog).getByRole("button", { name: confirm }));
      // 값을 넣는 대화상자는 "취소", 사유만 받는 해제는 "취소"가 헷갈려 "닫기"다.
      const close = within(dialog).getByRole("button", {
        name: confirm === "해제" ? "닫기" : "취소",
      });
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(close).toBeDisabled();
      reply();
      expect(
        await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 배정 상세에서 반영됐는지/),
      ).toBeInTheDocument();
      // 배정은 처리 이력에 남지 않는다. 이력이 보이는 배정 상세를 새 탭으로 연다.
      expect(
        within(dialog).getByRole("link", { name: "배정 상세 새 탭으로 열기" }),
      ).toHaveAttribute("href", `/allocations/${A1.id}`);
      expect(
        within(dialog).queryByRole("link", { name: /처리 이력 새 탭/ }),
      ).not.toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByText("반영된 배정")).not.toBeInTheDocument();
      await ui.click(close);
      expect(await screen.findByText("반영된 배정")).toBeInTheDocument();
    },
  );

  describe("응답을 잃은 옮기기·해제", () => {
    /**
     * 서버가 요청을 처리하고 첫 응답만 잃는다. 같은 키로 같은 내용이 또 오면 처음 응답을 돌려주고, 내용이 다르면
     * REQUEST_KEY_REUSED로 막는다(API 명세서 1.5).
     */
    function loseFirstReply(path: string, apply: (quantity: number) => object) {
      const remembered = new Map<string, { body: string; data: object }>();
      let detail = { ...A1_DETAIL };
      server.use(http.get(`*/api/v1/allocation/${A1.id}`, () => ok(detail)));
      capture("post", `*/api/v1/allocation/:id${path}`, () => {
        const { key, body } = sent.at(-1)!;
        const content = JSON.stringify(body);
        const first = remembered.get(key!);
        if (first) return first.body === content ? ok(first.data) : fail("REQUEST_KEY_REUSED");
        const { quantity = 0, version } = body as { quantity?: number; version: number };
        if (version !== detail.version) return fail("VERSION_CONFLICT");
        detail = { ...detail, ...apply(quantity), version: detail.version + 11 };
        const data = {
          from: detail,
          to: { ...A1, id: A2_ID, target: { type: "PROJECT", project: P2 }, quantity },
        };
        remembered.set(key!, { body: content, data });
        return remembered.size === 1 ? HttpResponse.error() : ok(data);
      });
    }
    const moveOut = (quantity: number) => ({
      quantity: A1.quantity - quantity,
      remainingQuantity: A1.remainingQuantity - quantity,
    });
    async function fillMove(ui: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
      await ui.click(within(dialog).getByRole("combobox", { name: "옮길 프로젝트" }));
      await ui.click(await screen.findByRole("option", { name: /부산 센터/ }));
      await ui.type(within(dialog).getByLabelText("옮길 수량"), "1");
    }
    const detailValue = (name: string) =>
      screen.getByText(name, { selector: "dt" }).nextElementSibling;

    it.each([
      { button: /배정 옮기기/, confirm: "옮기기", path: "/move", apply: moveOut },
      {
        button: /배정 해제/,
        confirm: "해제",
        path: "/release",
        apply: () => ({ status: "RELEASED", remainingQuantity: 0 }),
      },
    ])(
      "$confirm: 연 채 다시 읽어 와도 같은 버튼이 같은 요청을 보내 처음 결과를 받는다",
      async ({ button, confirm, path, apply }) => {
        loginWith("STOCK_OPERATE");
        loseFirstReply(path, apply);
        open(`/allocations/${A1.id}`);
        const ui = userEvent.setup();
        await ui.click(await screen.findByRole("button", { name: button }));
        const dialog = await screen.findByRole("dialog");
        if (confirm === "옮기기") await fillMove(ui, dialog);
        await ui.click(within(dialog).getByRole("button", { name: confirm }));
        await within(dialog).findByText(/처리됐는지 알 수 없습니다/);

        // 다른 창에서 확인하고 돌아와 배정을 다시 받아 온다.
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        await waitFor(() =>
          expect(detailValue("남은 수량")).toHaveTextContent(confirm === "옮기기" ? "2" : "0"),
        );
        focusManager.setFocused(undefined);
        expect(within(dialog).getByText(/남은 3/)).toBeInTheDocument();

        await ui.click(within(dialog).getByRole("button", { name: confirm }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(sent).toHaveLength(2);
        expect(sent[1]).toEqual(sent[0]);
      },
    );

    it("닫고 다시 열어 옮기면 새 키와 지금 version·남은 수량으로 보낸다", async () => {
      loginWith("STOCK_OPERATE");
      loseFirstReply("/move", moveOut);
      open(`/allocations/${A1.id}`);
      const ui = userEvent.setup();
      await ui.click(await screen.findByRole("button", { name: /배정 옮기기/ }));
      let dialog = await screen.findByRole("dialog");
      await fillMove(ui, dialog);
      await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
      await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
      await ui.click(within(dialog).getByRole("button", { name: "취소" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(detailValue("남은 수량")).toHaveTextContent("2"));

      await ui.click(screen.getByRole("button", { name: /배정 옮기기/ }));
      dialog = await screen.findByRole("dialog");
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
      expect(within(dialog).getByLabelText("옮길 수량")).toHaveValue("");
      expect(within(dialog).getByText("비우면 남은 2 전부를 옮깁니다")).toBeInTheDocument();
      await fillMove(ui, dialog);
      await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
      expect(await screen.findByText(/부산 센터에 1개를 옮겼습니다/)).toBeInTheDocument();
      expect(sent.map((s) => (s.body as { version: number }).version)).toEqual([0, 11]);
      expect(sent[1]!.key).not.toBe(sent[0]!.key);
    });
  });
});

describe("S-51 배정하기", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/allocations/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("소유별 배정 가능 수량을 보이고, 하나뿐인 소유를 골라 수량으로 배정한 뒤 상세로 간다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation", () => ok({ ...A1_DETAIL, id: A2_ID }, 201));
    const router = open(`/allocations/new?projectId=${P1.id}`);
    const ui = userEvent.setup();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.click(screen.getByRole("combobox", { name: "제품" }));
    await ui.click(await screen.findByRole("option", { name: /UPS 3kVA/ }));
    const owners = await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    expect(within(owners).getByLabelText("자사 고르기")).toBeChecked();
    expect(within(owners).getByLabelText("타사(한빛전자) 고르기")).toBeDisabled();

    const quantity = screen.getByRole("textbox", { name: "수량" });
    await ui.type(quantity, "4");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(screen.getByText("배정 가능 수량(3)보다 많습니다")).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await ui.clear(quantity);
    await ui.type(quantity, "3");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      projectId: P1.id,
      productId: UPS.id,
      ownerType: "OWN",
      quantity: 3,
    });
    expect(sent[0]!.key).toBeTruthy();
    // 저장했으니 묻지 않고 옮기고, 무엇을 배정했는지와 이어서 할 일을 보인다.
    await waitFor(() => expect(router.state.location.pathname).toBe(`/allocations/${A2_ID}`));
    const done = await screen.findByRole("status");
    expect(within(done).getByText("01230850 5개를 배정했습니다")).toBeInTheDocument();
    expect(
      within(done)
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]),
    ).toEqual([
      ["같은 프로젝트에 더 배정", `/allocations/new?projectId=${P1.id}`],
      ["프로젝트 배정 현황", `/projects/${P1.id}`],
      ["출고하기", `/stock/issue?projectId=${P1.id}`],
    ]);
    // 같은 프로젝트에 이어 배정하면 프로젝트를 채워 연다.
    await ui.click(within(done).getByRole("link", { name: "같은 프로젝트에 더 배정" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
  });

  it("차입 상환 배정을 마치면 같은 차입에 더 배정하거나 대차 문서로 간다", async () => {
    loginWith("STOCK_OPERATE");
    const LOAN_ID = "0195f0b2-0000-7000-8000-0000000000d7";
    server.use(
      http.get("*/api/v1/allocation/:id", () =>
        ok({
          ...A1_DETAIL,
          target: { type: "LOAN_REPAY", loanDocument: { id: LOAN_ID, loanNo: "LN-1" } },
        }),
      ),
    );
    const router = createMemoryRouter(routes, {
      initialEntries: [
        {
          pathname: `/allocations/${A1.id}`,
          state: { done: { message: "01230850 2개를 배정했습니다" } },
        },
      ],
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const done = await screen.findByRole("status");
    expect(
      within(done)
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]),
    ).toEqual([
      ["같은 차입에 더 배정", `/allocations/new?loanDocumentId=${LOAN_ID}`],
      ["대차 문서 보기", `/stock/loans/${LOAN_ID}`],
    ]);
  });

  it("주소로 바로 연 배정 상세에는 다음 할 일이 없다", async () => {
    open(`/allocations/${A1.id}`);
    await screen.findByRole("table", { name: "배정 이력" });
    expect(screen.queryByText("같은 프로젝트에 더 배정")).not.toBeInTheDocument();
  });

  it("프로젝트로 찾은 배정 현황에서 열었으면 보던 현황으로 돌아간다", async () => {
    loginWith("STOCK_OPERATE");
    open(`/allocations?projectId=${P1.id}`);
    await userEvent.setup().click(await screen.findByRole("link", { name: "배정하기" }));
    expect(await screen.findByRole("link", { name: "← 배정 현황" })).toHaveAttribute(
      "href",
      `/allocations?projectId=${P1.id}`,
    );
  });

  it("주소로 미리 채운 값만 있으면 그냥 떠나고, 넣던 값이 있으면 먼저 묻는다", async () => {
    loginWith("STOCK_OPERATE");
    const router = open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    // 프로젝트에서 시작했으니 그 프로젝트로 돌아간다.
    await ui.click(screen.getByRole("link", { name: "← 프로젝트 상세" }));
    expect(router.state.location.pathname).toBe(`/projects/${P1.id}`);

    await act(() => router.navigate(-1));
    await ui.type(await screen.findByRole("textbox", { name: "수량" }), "2");
    await ui.click(screen.getByRole("link", { name: "← 프로젝트 상세" }));
    expect(
      await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/allocations/new");
  });

  it("빠진 칸이 있으면 그 칸으로 가고, 서버가 짚은 칸은 화면의 이름으로 보인다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation", () =>
      HttpResponse.json(
        {
          status: 400,
          code: "VALIDATION_FAILED",
          message: "입력 내용을 확인해 주세요",
          data: {
            errors: [{ field: "ownerPartnerId", code: "Invalid", message: "없는 업체입니다" }],
          },
        },
        { status: 400 },
      ),
    );
    open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    const quantity = screen.getByRole("textbox", { name: "수량" });
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await waitFor(() => expect(quantity).toHaveFocus());

    await ui.type(quantity, "2");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(await screen.findByText("소유 업체: 없는 업체입니다")).toBeInTheDocument();
  });

  it("그 사이 배정 가능 수량이 줄었으면 지금 수량을 알리고 다시 불러온다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation", () =>
      fail("ALLOCATION_EXCEEDS_AVAILABLE", { availableQuantity: 1, requested: 3 }),
    );
    open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    const owners = await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    expect(within(owners).getByLabelText("자사 고르기")).toBeChecked();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.type(screen.getByRole("textbox", { name: "수량" }), "3");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(
      await screen.findByText("배정 가능 수량을 넘습니다 (지금 배정 가능 1)"),
    ).toBeInTheDocument();
    await waitFor(() => expect(availableCalls).toBe(2));
  });

  it("응답을 못 받은 배정이 반영돼 가능 수량이 없어지면 고르라고 하지 않고 배정 현황을 보게 한다", async () => {
    loginWith("STOCK_OPERATE");
    let left = 3;
    server.use(
      http.get("*/api/v1/allocation/available", () =>
        ok({
          productId: UPS.id,
          availableQuantity: left,
          owners: [
            {
              ownerType: "OWN",
              stockQuantity: 8,
              allocatedQuantity: 8 - left,
              availableQuantity: left,
            },
          ],
          plannedCandidates: [{ ...PLANNED_CANDIDATES[0], plannedAllocated: 10 }],
        }),
      ),
    );
    capture("post", "*/api/v1/allocation", () => {
      left = 0;
      return HttpResponse.error();
    });
    open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    const owners = await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.type(screen.getByRole("textbox", { name: "수량" }), "3");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await screen.findByText(/처리됐는지 알 수 없습니다\. 배정 현황에서 반영됐는지/);
    // 배정은 처리 이력에 남지 않는다. 보낸 프로젝트·제품으로 필터한 배정 현황을 새 탭으로 연다.
    expect(screen.getByRole("link", { name: "배정 현황 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/allocations?projectId=${P1.id}&productId=${UPS.id}`,
    );
    expect(screen.queryByRole("link", { name: /처리 이력 새 탭/ })).not.toBeInTheDocument();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(within(owners).getByLabelText("자사 고르기")).toBeDisabled());
    focusManager.setFocused(undefined);
    expect(
      screen.getByText("배정 가능 수량이 없습니다. 배정 현황에서 이미 배정됐는지 확인해 주세요"),
    ).toBeInTheDocument();
    expect(screen.queryByText("소유를 골라 주세요")).not.toBeInTheDocument();

    await ui.click(screen.getByRole("radio", { name: "발주 예정으로" }));
    expect(
      screen.getByText(
        "예정 배정 가능 수량이 없습니다. 배정 현황에서 이미 배정됐는지 확인해 주세요",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("발주 품목을 골라 주세요")).not.toBeInTheDocument();
  });

  it("시리얼 제품은 장비 한 대를 골라 배정한다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation", () => ok({ ...A1_DETAIL, id: A2_ID }, 201));
    open(`/allocations/new?projectId=${P1.id}`);
    const ui = userEvent.setup();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.click(screen.getByRole("combobox", { name: "제품" }));
    await ui.click(await screen.findByRole("option", { name: /랙 PDU/ }));
    await ui.click(await screen.findByRole("radio", { name: "장비로" }));
    expect(
      await screen.findByText("120대 중 1대를 보입니다. 시리얼을 3자 이상 넣어 찾아 주세요"),
    ).toBeInTheDocument();
    await ui.type(screen.getByRole("combobox", { name: "장비" }), "SN-0");
    await waitFor(() => expect(equipmentUrls.at(-1)?.searchParams.get("serialNo")).toBe("SN-0"));
    expect(equipmentUrls.at(-1)?.searchParams.get("productId")).toBe(RACK.id);
    expect(equipmentUrls.at(-1)?.searchParams.get("ownerType")).toBeNull();
    await ui.click(await screen.findByRole("option", { name: "SN-001 (A-01 · 자사)" }));
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      projectId: P1.id,
      productId: RACK.id,
      equipmentId: "0195f0b2-0000-7000-8000-00000000e001",
    });
  });

  it("장비 칸은 스캔한 시리얼을 서버에 물어 고르고, 안 들어간 시리얼은 까닭을 남기며 그 누름으로 보내지 않는다", async () => {
    loginWith("STOCK_OPERATE");
    server.use(http.get("*/api/v1/product/:id", () => ok(RACK)));
    capture("post", "*/api/v1/allocation", () => ok({ ...A1_DETAIL, id: A2_ID }, 201));
    open(`/allocations/new?projectId=${P1.id}&productId=${RACK.id}`);
    const ui = userEvent.setup({ delay: null });
    await ui.click(await screen.findByRole("radio", { name: "장비로" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    const box = screen.getByRole("combobox", { name: "장비" });
    const submit = screen.getByRole("button", { name: "배정" });
    await ui.type(box, "sn-001{Enter}");
    await waitFor(() => expect(box).toHaveValue("SN-001 (A-01 · 자사)"));
    const lookup = equipmentUrls.find((u) => u.searchParams.get("size") === "200");
    expect(lookup?.searchParams.get("serialNo")).toBe("sn-001");
    expect(lookup?.searchParams.get("productId")).toBe(RACK.id);

    // 이어서 다른 시리얼을 치고 바로 보내기를 누르면 앞 장비로 나가지 않는다.
    await ui.keyboard("SN-999");
    await ui.click(submit);
    expect(submit).toHaveAttribute("aria-disabled", "true");
    expect(
      await screen.findByText("SN-999은(는) 배정할 수 있는 장비 중에 없습니다"),
    ).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(sent).toHaveLength(0);
    await waitFor(() => expect(submit).not.toHaveAttribute("aria-disabled"), { timeout: 3000 });
    await ui.click(submit);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ equipmentId: "0195f0b2-0000-7000-8000-00000000e001" });
  });

  it("배정할 재고도 발주 품목도 없는 제품에서 배정을 누르면 까닭을 알림으로 보인다", async () => {
    loginWith("STOCK_OPERATE");
    server.use(
      http.get("*/api/v1/allocation/available", () =>
        ok({ productId: UPS.id, availableQuantity: 0, owners: [], plannedCandidates: [] }),
      ),
    );
    open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    await screen.findByText("자사 창고 정상 재고가 없습니다.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/^배정 가능 수량이 없습니다/);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "수량" })).toHaveFocus());

    await ui.click(screen.getByRole("radio", { name: "발주 예정으로" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/^예정 배정 가능 수량이 없습니다/);
  });
});

describe("S-51 차입 상환 배정 (원장 규칙 13.5)", () => {
  const LOAN = {
    id: "0195f0b2-0000-7000-8000-0000000000e1",
    loanNo: "LN-20261210-000001",
    direction: "IN",
    partner: PARTNER,
    settlementMethod: "IN_KIND",
    status: "OPEN",
    lines: [],
  };
  const ORIGINAL = {
    ...LOAN,
    id: "0195f0b2-0000-7000-8000-0000000000e2",
    loanNo: "LN-20261210-000002",
    settlementMethod: "RETURN_ORIGINAL",
  };
  function loans() {
    server.use(
      http.get("*/api/v1/loan", ({ request }) => {
        urls.push(new URL(request.url));
        return page([LOAN, ORIGINAL]);
      }),
      http.get("*/api/v1/loan/:id", () => ok(LOAN)),
    );
  }

  it("주소의 차입 문서로 열고 자사 소유만 골라 loanDocumentId로 배정한다", async () => {
    loginWith("STOCK_OPERATE");
    loans();
    capture("post", "*/api/v1/allocation", () => ok({ ...A1_DETAIL, id: A2_ID }, 201));
    open(`/allocations/new?loanDocumentId=${LOAN.id}`);
    const ui = userEvent.setup();
    expect(await screen.findByRole("radio", { name: "차입 상환" })).toBeChecked();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "차입 문서" })).toHaveValue(
        "차입 LN-20261210-000001 · 한빛전자 · 현물",
      ),
    );
    await ui.click(screen.getByRole("combobox", { name: "제품" }));
    await ui.click(await screen.findByRole("option", { name: /UPS 3kVA/ }));
    const owners = await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    expect(within(owners).getByLabelText("자사 고르기")).toBeChecked();
    expect(within(owners).queryByLabelText("타사(한빛전자) 고르기")).not.toBeInTheDocument();
    expect(screen.getByText(/배정 가능 수량 합계/)).toHaveTextContent(
      "배정 가능 수량 합계: 3 (자사 소유)",
    );
    await ui.type(screen.getByRole("textbox", { name: "수량" }), "2");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      loanDocumentId: LOAN.id,
      productId: UPS.id,
      ownerType: "OWN",
      quantity: 2,
    });
  });

  it("현물 상환 차입만 고를 수 있다", async () => {
    loginWith("STOCK_OPERATE");
    loans();
    open("/allocations/new");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("radio", { name: "차입 상환" }));
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(screen.getByText("차입 문서를 골라 주세요")).toBeInTheDocument();
    await ui.click(screen.getByRole("combobox", { name: "차입 문서" }));
    expect(await screen.findByRole("option", { name: /LN-20261210-000002/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const search = urls.find((u) => u.pathname === "/api/v1/loan")!.searchParams;
    expect(search.get("direction")).toBe("IN");
    expect(search.getAll("status")).toEqual(["OPEN"]);
  });

  it("다른 대상으로 옮기기에서 차입 상환으로 옮긴다", async () => {
    loginWith("STOCK_OPERATE");
    loans();
    capture("post", "*/api/v1/allocation/:id/move", () =>
      ok(
        {
          from: { ...A1, status: "RELEASED", remainingQuantity: 0, version: 1 },
          to: {
            ...A1,
            id: A2_ID,
            target: { type: "LOAN_REPAY", loanDocument: { id: LOAN.id, loanNo: LOAN.loanNo } },
          },
        },
        201,
      ),
    );
    open(`/allocations/${A1.id}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: /배정 옮기기/ }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("radio", { name: "차입 상환" }));
    // 대상만 바꿔 골라도 넣은 내용이라 Esc로 닫히지 않는다.
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(dialog).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("combobox", { name: "옮길 차입 문서" }));
    await ui.click(await screen.findByRole("option", { name: /LN-20261210-000001/ }));
    await ui.click(within(dialog).getByRole("button", { name: "옮기기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ loanDocumentId: LOAN.id, version: 0 });
    expect(
      await screen.findByText(/차입 상환 LN-20261210-000001에 5개를 옮겼습니다/),
    ).toBeInTheDocument();
  });
});

describe("S-51 발주 예정 배정 (#88)", () => {
  it("예정 배정할 수 있는 발주 품목을 보이고, 하나뿐인 품목을 골라 잔량 − 예정 배정까지 배정한다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation/planned", () => ok({ ...A3, id: A2_ID }, 201));
    const router = open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.click(await screen.findByRole("radio", { name: "발주 예정으로" }));
    const lines = screen.getByRole("table", { name: "예정 배정할 수 있는 발주 품목" });
    expect(within(lines).getByLabelText("PO-7 · 1번 고르기")).toBeChecked();
    expect(within(lines).getByLabelText("PO-7 · 2번 고르기")).toBeDisabled();
    expect(screen.queryByRole("table", { name: "소유별 배정 가능 수량" })).not.toBeInTheDocument();

    const quantity = screen.getByRole("textbox", { name: "수량" });
    await ui.type(quantity, "7");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(screen.getByText("예정 배정 가능 수량(6)보다 많습니다")).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await ui.clear(quantity);
    await ui.type(quantity, "6");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: "/api/v1/allocation/planned",
      body: { projectId: P1.id, sourceTradeLineId: PO_LINE, quantity: 6 },
    });
    expect(sent[0]!.key).toBeTruthy();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/allocations/${A2_ID}`));
  });

  it("그 사이 발주 잔량이 줄었으면 지금 예정 배정할 수 있는 수량을 알린다", async () => {
    loginWith("STOCK_OPERATE");
    capture("post", "*/api/v1/allocation/planned", () =>
      fail("ALLOCATION_EXCEEDS_REMAINING", { plannableQuantity: 2, requested: 6 }),
    );
    open(`/allocations/new?projectId=${P1.id}&productId=${UPS.id}`);
    const ui = userEvent.setup();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    await ui.click(await screen.findByRole("radio", { name: "발주 예정으로" }));
    await ui.type(screen.getByRole("textbox", { name: "수량" }), "6");
    await ui.click(screen.getByRole("button", { name: "배정" }));
    expect(
      await screen.findByText("예정 배정이 발주 잔량을 넘습니다 (지금 예정 배정 가능 2)"),
    ).toBeInTheDocument();
    await waitFor(() => expect(availableCalls).toBe(2));
  });
});

describe("S-31 프로젝트 상세의 배정", () => {
  it("제품마다 활성 배정의 남은 합과 단계별 수를 보이고, 펼치면 배정 하나하나로 간다", async () => {
    loginWith("STOCK_OPERATE");
    const router = open(`/projects/${P1.id}`);
    const table = await screen.findByRole("table", { name: "제품별 배정" });
    // 펼친 안쪽은 머리 줄 아래 따로 줄이 있다.
    const row = (itemCode: string) => within(table).getByText(itemCode).closest("tr");
    await within(table).findByText("01230850");
    expect(row("01230850")).toHaveTextContent("01230850UPS 3kVA3보유 3");
    expect(row("02000001")).toHaveTextContent("02000001랙 PDU4예정 4");
    const query = allocationUrls()[0]!.searchParams;
    expect(query.get("projectId")).toBe(P1.id);
    expect(query.getAll("status")).toEqual(["ACTIVE"]);
    expect(screen.getByRole("link", { name: "서울 데이터센터 배정하기" })).toHaveAttribute(
      "href",
      `/allocations/new?projectId=${P1.id}`,
    );
    expect(screen.getByRole("link", { name: "서울 데이터센터 배정 현황" })).toHaveAttribute(
      "href",
      `/allocations?projectId=${P1.id}&status=ACTIVE`,
    );

    const ui = userEvent.setup();
    const expand = within(table).getByRole("button", { name: "01230850 배정 1건" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await ui.click(expand);
    const inner = await screen.findByRole("table", { name: "01230850 배정" });
    expect(
      within(inner).getByRole("button", { name: "01230850 보유 재고 배정 3개 옮기기" }),
    ).toBeInTheDocument();
    expect(
      within(inner).getByRole("button", { name: "01230850 보유 재고 배정 3개 해제" }),
    ).toBeInTheDocument();
    await ui.click(within(inner).getByRole("link", { name: "보유 재고" }));
    expect(router.state.location.pathname).toBe(`/allocations/${A1.id}`);
  });

  it("예정 배정은 발주 문서 품목으로 가는 길을 보이고, 권한이 없으면 옮기기·해제가 없다", async () => {
    open(`/projects/${P1.id}`);
    const table = await screen.findByRole("table", { name: "제품별 배정" });
    await userEvent
      .setup()
      .click(await within(table).findByRole("button", { name: "02000001 배정 1건" }));
    const inner = await screen.findByRole("table", { name: "02000001 배정" });
    expect(within(inner).getByRole("link", { name: /PO-7/ })).toHaveAttribute(
      "href",
      `/trade-documents/${PO_DOC}`,
    );
    expect(within(inner).queryByRole("button", { name: /옮기기|해제/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /배정하기/ })).not.toBeInTheDocument();
  });

  it("끝난 것 포함을 고르면 주소에 담고 모든 상태를 불러 상태 칩을 보인다", async () => {
    const router = open(`/projects/${P1.id}`);
    await screen.findByRole("table", { name: "제품별 배정" });
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "끝난 것 포함" }));
    expect(router.state.location.search).toBe("?allocations=all");
    await waitFor(() =>
      expect(allocationUrls().at(-1)!.searchParams.getAll("status").length).toBeGreaterThan(1),
    );
    expect(screen.getByRole("link", { name: "서울 데이터센터 배정 현황" })).toHaveAttribute(
      "href",
      expect.stringContaining("status=CONSUMED"),
    );
    await ui.click(
      within(screen.getByRole("table", { name: "제품별 배정" })).getByRole("button", {
        name: "01230850 배정 1건",
      }),
    );
    const inner = await screen.findByRole("table", { name: "01230850 배정" });
    expect(
      within(inner)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toContain("상태");
  });
});
