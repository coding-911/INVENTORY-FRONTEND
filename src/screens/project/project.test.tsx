import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const PJ = "0195f0b2-0000-7000-8000-0000000000b1";
const STOCK = "0195f0b2-0000-7000-8000-0000000000b2";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const CUSTOMER = { id: "0195f0b2-0000-7000-8000-0000000000e1", partnerName: "한빛전자" };
const SUPPLIER = { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" };
const UPS = { id: "0195f0b2-0000-7000-8000-0000000000f1", itemCode: "0123", productName: "UPS" };
const PDU = { id: "0195f0b2-0000-7000-8000-0000000000f2", itemCode: "0456", productName: "PDU" };

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const MANAGER = { ...ME, permissions: ["DOCUMENT_MANAGE"] };

function project(extra: Record<string, unknown> = {}) {
  return {
    id: PJ,
    projectCode: "P-2026-000001",
    projectName: "서울 데이터센터",
    customer: CUSTOMER,
    status: "ACTIVE",
    isStock: false,
    note: "1차",
    documents: [
      {
        id: DOC,
        tradeType: "PURCHASE",
        partner: SUPPLIER,
        documentNo: "PO-1",
        documentDate: "2026-12-01",
        status: "CONFIRMED",
      },
    ],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 2,
    ...extra,
  };
}

const STOCK_PROJECT = {
  ...project(),
  id: STOCK,
  projectCode: "STOCK",
  projectName: "스탁",
  customer: undefined,
  isStock: true,
  documents: [],
};

function line(id: string, lineNo: number, product: object, extra: Record<string, unknown> = {}) {
  return {
    id,
    lineNo,
    product,
    quantity: 10,
    openingFulfilledQuantity: 0,
    fulfilledQuantity: 0,
    closedQuantity: 0,
    remainingQuantity: 10,
    route: "WAREHOUSE",
    note: "",
    version: 0,
    ...extra,
  };
}

function document(extra: Record<string, unknown> = {}) {
  return {
    id: DOC,
    project: { id: PJ, projectCode: "P-2026-000001", projectName: "서울 데이터센터" },
    tradeType: "PURCHASE",
    partner: SUPPLIER,
    documentNo: "PO-1",
    documentDate: "2026-12-01",
    status: "CONFIRMED",
    note: "",
    lines: [line(L1, 1, UPS, { fulfilledQuantity: 4, remainingQuantity: 6 }), line(L2, 2, PDU)],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 5,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let currentProject: Record<string, unknown> = project();
let currentDocument: Record<string, unknown> = document();
let urls: URL[] = [];
let sent: { method: string; path: string; body: unknown; key: string | null }[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project", ({ request }) => {
    urls.push(new URL(request.url));
    return page([currentProject, STOCK_PROJECT]);
  }),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    urls.push(new URL(request.url));
    return page([{ ...currentDocument, lines: undefined }]);
  }),
  http.get("*/api/v1/project/trade-document/:id", () => ok(currentDocument)),
  http.get("*/api/v1/project/:id", ({ params }) =>
    params.id === STOCK ? ok(STOCK_PROJECT) : ok(currentProject),
  ),
  http.get("*/api/v1/partner", ({ request }) => {
    const role = new URL(request.url).searchParams.get("role");
    const all = [
      { ...CUSTOMER, roles: ["CUSTOMER"] },
      { ...SUPPLIER, roles: ["SUPPLIER"] },
    ];
    return page(role ? all.filter((p) => p.roles.includes(role)) : all);
  }),
  http.get("*/api/v1/product", () => page([UPS, PDU])),
);

/** 바꾸는 요청을 받아 둔다. respond가 없으면 지금 문서·프로젝트로 답한다. */
function capture(method: "post" | "patch" | "delete", path: string, respond?: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      sent.push({
        method,
        path: new URL(request.url).pathname,
        body: await request.json(),
        key: request.headers.get("Idempotency-Key"),
      });
      if (respond) return respond();
      return ok(path.includes("trade-document") ? currentDocument : currentProject);
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  currentProject = project();
  currentDocument = document();
  urls = [];
  sent = [];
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

describe("S-30 프로젝트 목록", () => {
  it("권한이 없어도 목록을 보지만 만들기 버튼은 없다", async () => {
    open("/projects");
    const table = await screen.findByRole("table", { name: "프로젝트 목록" });
    expect(await within(table).findByText("서울 데이터센터")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "스탁" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "프로젝트 만들기" })).not.toBeInTheDocument();
  });

  it("검색 조건을 주소에 담아 서버에 보낸다", async () => {
    const ui = userEvent.setup();
    open("/projects");
    await screen.findByText("서울 데이터센터");
    await ui.click(screen.getByRole("switch", { name: "스탁 프로젝트 보기" }));
    await ui.type(screen.getByLabelText("프로젝트명·코드"), "서울");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => {
      const url = urls.at(-1)!;
      expect(url.searchParams.get("keyword")).toBe("서울");
      expect(url.searchParams.get("includeStock")).toBe("false");
    });
  });

  it("DOCUMENT_MANAGE는 프로젝트를 만들고 상세로 간다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project", () => ok(project(), 201));
    const ui = userEvent.setup();
    const router = open("/projects");
    await ui.click(await screen.findByRole("button", { name: "프로젝트 만들기" }));
    const form = screen.getByRole("form", { name: "프로젝트 만들기" });
    await ui.type(within(form).getByLabelText("프로젝트명"), "부산 센터");
    await pick(ui, form, "고객사", /한빛전자/);
    await ui.click(screen.getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PJ}`));
    expect(sent[0]!.body).toEqual({ projectName: "부산 센터", customerId: CUSTOMER.id });
  });
});

describe("S-31 프로젝트 상세", () => {
  it("권한이 없으면 보기만 하고 문서 목록을 본다", async () => {
    open(`/projects/${PJ}`);
    expect(await screen.findByRole("heading", { name: "서울 데이터센터" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "거래 문서" })).toHaveTextContent("PO-1");
    expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "서울 데이터센터 삭제" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /거래 문서 등록/ })).not.toBeInTheDocument();
  });

  it("바꾼 칸만 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id");
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    const form = await screen.findByRole("form", { name: "프로젝트 정보" });
    await ui.clear(within(form).getByLabelText("메모"));
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 2, note: "" });
  });

  it("상태를 바꾸지 못하면 서버가 준 이유를 보여 준다 (INV-66)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () =>
      fail(400, "PROJECT_STATUS_BLOCKED", "작성 중이거나 확정된 문서가 있어 완료할 수 없습니다"),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await screen.findByRole("heading", { name: "서울 데이터센터" });
    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    await ui.click(screen.getByRole("button", { name: "상태 바꾸기" }));
    expect(
      await screen.findByText("작성 중이거나 확정된 문서가 있어 완료할 수 없습니다"),
    ).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({ version: 2, status: "COMPLETED" });
  });

  it("스탁 프로젝트는 상태 바꾸기·삭제가 없다 (INV-65)", async () => {
    me = MANAGER;
    open(`/projects/${STOCK}`);
    expect(await screen.findByRole("heading", { name: "스탁" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "프로젝트 정보" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "상태 바꾸기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "스탁 삭제" })).not.toBeInTheDocument();
  });
});

describe("S-32 거래 문서 목록", () => {
  it("문서를 보고 프로젝트 조건을 뺄 수 있다", async () => {
    const ui = userEvent.setup();
    open(`/trade-documents?projectId=${PJ}`);
    const table = await screen.findByRole("table", { name: "거래 문서 목록" });
    expect(await within(table).findByText("PO-1")).toBeInTheDocument();
    expect(urls.at(-1)!.searchParams.get("projectId")).toBe(PJ);
    expect(screen.queryByRole("link", { name: "거래 문서 등록" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "조건 빼기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("projectId")).toBeNull());
  });
});

describe("S-33 거래 문서 등록·수정", () => {
  it("DOCUMENT_MANAGE가 없으면 들어갈 수 없다", async () => {
    open("/trade-documents/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("프로젝트를 미리 고르고, 발주서는 공급사를 먼저 보여 주고, 품목과 함께 등록한다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project/trade-document", () =>
      ok(document({ status: "DRAFT" }), 201),
    );
    const ui = userEvent.setup();
    const router = open(`/trade-documents/new?projectId=${PJ}`);
    const form = await screen.findByRole("form", { name: "거래 문서 등록" });
    expect(within(form).getByRole("combobox", { name: "프로젝트" })).toHaveValue(
      "P-2026-000001 서울 데이터센터",
    );
    await ui.click(within(form).getByRole("combobox", { name: "거래처" }));
    await waitFor(async () =>
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
        "버티브코리아",
        "한빛전자",
      ]),
    );
    expect(screen.getByText("다른 거래처")).toBeInTheDocument();
    await ui.click(screen.getByRole("option", { name: "버티브코리아" }));
    await ui.type(within(form).getByLabelText("문서번호"), "PO-9");
    const newLine = within(form).getByRole("group", { name: "새 품목" });
    await pick(ui, newLine, "제품", /UPS/);
    await ui.clear(within(newLine).getByLabelText("수량"));
    await ui.type(within(newLine).getByLabelText("수량"), "3");
    await ui.click(within(form).getByRole("button", { name: "등록" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/trade-documents/${DOC}`));
    expect(sent[0]!.body).toMatchObject({
      tradeType: "PURCHASE",
      projectId: PJ,
      partnerId: SUPPLIER.id,
      documentNo: "PO-9",
      lines: [{ productId: UPS.id, quantity: 3, route: "WAREHOUSE" }],
    });
  });

  it("확정 문서: 처리된 품목은 제품·빼기를 막고, 처리보다 적게 줄이면 보내지 않는다 (11.2)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    // RECORD_CORRECT가 없으면 거래처·프로젝트를 바꿀 수 없다.
    expect(within(form).getByRole("combobox", { name: "거래처" })).toBeDisabled();
    expect(within(form).getByRole("combobox", { name: "프로젝트" })).toBeDisabled();
    const first = within(form).getByRole("group", { name: "1번 품목" });
    expect(within(first).getByRole("combobox", { name: "제품" })).toBeDisabled();
    expect(within(first).getByRole("button", { name: "1번 품목 빼기" })).toBeDisabled();

    await ui.clear(within(first).getByLabelText("수량"));
    await ui.type(within(first).getByLabelText("수량"), "3");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await within(first).findByText("처리된 수량(4)보다 적을 수 없습니다"),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it("확정 문서: 수량을 늘리고 처리 없는 줄을 빼면 품목 전체를 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const first = within(form).getByRole("group", { name: "1번 품목" });
    await ui.clear(within(first).getByLabelText("수량"));
    await ui.type(within(first).getByLabelText("수량"), "12");
    await ui.click(within(form).getByRole("button", { name: "2번 품목 빼기" }));
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      version: 5,
      lines: [{ id: L1, productId: UPS.id, quantity: 12, route: "WAREHOUSE", note: "" }],
    });
  });

  it("RECORD_CORRECT가 있고 처리가 없으면 확정 문서의 거래처를 바꿀 수 있다", async () => {
    me = { ...MANAGER, permissions: ["DOCUMENT_MANAGE", "RECORD_CORRECT"] };
    currentDocument = document({ lines: [line(L2, 2, PDU)] });
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    expect(within(form).getByRole("combobox", { name: "거래처" })).toBeEnabled();
  });

  it("STOCK_ADJUST는 기준일 이전 처리 수량을 바꾼 줄에만 보낸다 (INV-55)", async () => {
    me = { ...MANAGER, permissions: ["DOCUMENT_MANAGE", "STOCK_ADJUST"] };
    capture("patch", "*/api/v1/project/trade-document/:id");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const second = within(form).getByRole("group", { name: "2번 품목" });
    await ui.clear(within(second).getByLabelText("기준일 이전 처리"));
    await ui.type(within(second).getByLabelText("기준일 이전 처리"), "2");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    const lines = (sent[0]!.body as { lines: Record<string, unknown>[] }).lines;
    expect(lines[0]).not.toHaveProperty("openingFulfilledQuantity");
    expect(lines[1]).toMatchObject({ id: L2, openingFulfilledQuantity: 2 });
  });

  it("완료 문서는 메모만 보낸다", async () => {
    me = MANAGER;
    currentDocument = document({ status: "COMPLETED" });
    capture("patch", "*/api/v1/project/trade-document/:id");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    expect(within(form).queryByRole("button", { name: "품목 더하기" })).not.toBeInTheDocument();
    await ui.type(within(form).getByLabelText("메모"), "끝");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 5, note: "끝" });
  });

  it("서버가 수량 줄이기를 막으면 품목 번호와 처리된 수량을 보여 준다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "TRADE_LINE_REDUCE_BLOCKED", "서버 문구", {
        details: { lineNo: 2, processedQuantity: 5 },
      }),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const second = within(form).getByRole("group", { name: "2번 품목" });
    await ui.clear(within(second).getByLabelText("수량"));
    await ui.type(within(second).getByLabelText("수량"), "1");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText("처리된 수량보다 적게 줄일 수 없습니다 (2번 품목, 처리된 수량 5)"),
    ).toBeInTheDocument();
  });

  it("문서번호가 겹치면 기존 문서로 가는 길을 보여 준다 (INV-31)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "DOCUMENT_NO_DUPLICATE", "서버 문구", {
        details: { id: L2, documentNo: "PO-2", status: "DRAFT", deleted: true },
      }),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    await ui.clear(within(form).getByLabelText("문서번호"));
    await ui.type(within(form).getByLabelText("문서번호"), "PO-2");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("link", { name: "PO-2 (삭제됨)" })).toHaveAttribute(
      "href",
      `/trade-documents/${L2}`,
    );
  });
});

describe("S-34 거래 문서 상세", () => {
  it("권한이 없으면 품목·잔량만 본다", async () => {
    open(`/trade-documents/${DOC}`);
    const lines = await screen.findByRole("table", { name: "품목" });
    expect(within(lines).getByText("0123 UPS")).toBeInTheDocument();
    expect(within(lines).getByText("6")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /수정$/ })).not.toBeInTheDocument();
  });

  it("작성 중 문서를 중복 요청 키와 함께 확정한다", async () => {
    me = MANAGER;
    currentDocument = document({ status: "DRAFT", lines: [line(L2, 1, PDU)] });
    capture("post", "*/api/v1/project/trade-document/:id/confirm");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await ui.click(await screen.findByRole("button", { name: "발주서 PO-1 확정" }));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "확정" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 5 });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("처리가 있는 확정 문서는 삭제 버튼이 없다", async () => {
    me = MANAGER;
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "발주서 PO-1 수정" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "발주서 PO-1 확정" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "발주서 PO-1 삭제" })).not.toBeInTheDocument();
  });

  it("삭제된 문서는 지운 사람을 보여 주고 고칠 수 없다", async () => {
    me = MANAGER;
    currentDocument = document({
      deletedAt: "2026-12-02T01:00:00Z",
      deletedBy: { id: ME.id, name: "김관리" },
    });
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByText(/김관리이\(가\) 지운 문서입니다/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "발주서 PO-1 수정" })).not.toBeInTheDocument();
  });
});
