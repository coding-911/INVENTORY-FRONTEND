import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { EXPORTED_NAME, exportHandler, mockDownload } from "../../test-export";
import { routes } from "../../router";
import { today } from "../common/work";
import { PartnerLinks } from "./PartnerLinks";

const PJ = "0195f0b2-0000-7000-8000-0000000000b1";
const STOCK = "0195f0b2-0000-7000-8000-0000000000b2";
const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const DOC2 = "0195f0b2-0000-7000-8000-0000000000d2";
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
const LOAN = "0195f0b2-0000-7000-8000-0000000000a1";
/** 거래 전환용 문서를 만들 차입. 2번 품목은 다 정산했다. */
const BORROWED = {
  id: LOAN,
  loanNo: "LN-20261210-000001",
  direction: "IN",
  partner: SUPPLIER,
  project: { id: PJ, projectCode: "P-2026-000001", projectName: "서울 데이터센터" },
  settlementMethod: "CONVERT",
  status: "OPEN",
  lines: [
    { id: L1, lineNo: 1, product: UPS, quantity: 5, movedQuantity: 5, settledQuantity: 2 },
    { id: L2, lineNo: 2, product: PDU, quantity: 1, movedQuantity: 1, settledQuantity: 1 },
  ],
  version: 1,
};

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
const fail = (status: number, code: string, message = serverMessage(code), data: unknown = null) =>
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
  http.get("*/api/v1/loan/:id", () => ok(BORROWED)),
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
  http.get("*/api/v1/partner/:id", ({ params }) =>
    ok([CUSTOMER, SUPPLIER].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/product", () => page([UPS, PDU])),
  // 목록 고르기 칸이 주소의 id로 이름을 읽는다. 모르는 id는 UPS로 답한다.
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok(params.id === PDU.id ? PDU : { ...UPS, id: params.id }),
  ),
  // S-31의 배정 칸(배정 화면 테스트는 allocation.test.tsx).
  http.get("*/api/v1/allocation", ({ request }) => {
    urls.push(new URL(request.url));
    return page([]);
  }),
  // S-31·S-34의 금액 칸(금액 테스트는 cost 폴더).
  http.get("*/api/v1/cost/*", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    return url.pathname.endsWith("/currency")
      ? ok([])
      : ok({ items: [], page: 1, size: 20, totalCount: 0, totalKrw: "0" });
  }),
);

/** 바꾸는 요청을 받아 둔다. respond가 없으면 지금 문서·프로젝트로 답한다. */
function capture(
  method: "post" | "patch" | "delete",
  path: string,
  respond?: () => Response | Promise<Response>,
) {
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
  focusManager.setFocused(undefined);
  server.resetHandlers();
  me = ME;
  currentProject = project();
  currentDocument = document();
  urls = [];
  sent = [];
  // 앞 테스트에서 보던 목록 조건이 "← 목록"에 남지 않게 한다.
  sessionStorage.clear();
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

/** 다른 창에 갔다가 돌아온 것처럼 화면을 다시 읽게 한다. */
function comeBack() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}

const headers = (table: HTMLElement) =>
  within(table)
    .getAllByRole("columnheader")
    .map((cell) => cell.textContent);

/** 화면 머리의 "더 보기"를 열고 그 항목을 누른다. */
async function openMenuItem(ui: ReturnType<typeof userEvent.setup>, item: string) {
  await ui.click(await screen.findByRole("button", { name: "더 보기" }));
  await ui.click(await screen.findByRole("menuitem", { name: item }));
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

  it("스탁 프로젝트 칩과 상태 칩에 뜻이 있다", async () => {
    open("/projects");
    const table = await screen.findByRole("table", { name: "프로젝트 목록" });
    const stock = await within(table).findByText("스탁", { selector: ".MuiChip-label" });
    expect(stock.closest(".MuiChip-root")).toHaveAccessibleDescription(/남는 재고/);
    expect(
      within(table).getAllByText("진행 중")[0]!.closest(".MuiChip-root"),
    ).toHaveAccessibleDescription(/.+/);
  });

  it("줄을 누르면 상세로 간다", async () => {
    const ui = userEvent.setup();
    const router = open("/projects");
    await ui.click(await screen.findByText("P-2026-000001"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PJ}`));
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
    await ui.type(within(form).getByLabelText(/^프로젝트명/), "부산 센터");
    await pick(ui, form, "고객사", /한빛전자/);
    await ui.click(screen.getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PJ}`));
    expect(screen.getByText("서울 데이터센터 프로젝트를 만들었습니다")).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({ projectName: "부산 센터", customerId: CUSTOMER.id });
  });

  it("만들기의 응답을 못 받으면 먼저 확인하게 하고, 닫으면 목록을 다시 읽는다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project", () => {
      currentProject = project({ projectName: "부산 센터" });
      return HttpResponse.error();
    });
    const ui = userEvent.setup();
    open("/projects");
    await ui.click(await screen.findByRole("button", { name: "프로젝트 만들기" }));
    const form = screen.getByRole("form", { name: "프로젝트 만들기" });
    await ui.type(within(form).getByLabelText(/^프로젝트명/), "부산 센터");
    await ui.click(screen.getByRole("button", { name: "만들기" }));
    expect(
      await within(form).findByText(
        "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "부산 센터" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "취소" }));
    expect(await screen.findByRole("link", { name: "부산 센터" })).toBeInTheDocument();
  });

  it("서버가 준 칸별 오류는 칸 옆에만 보이고, 칸이 없는 오류는 안내에 나열한다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project", () =>
      fail(400, "VALIDATION_FAILED", serverMessage("VALIDATION_FAILED"), {
        errors: [
          { field: "projectName", message: "쓸 수 없는 이름입니다" },
          { field: "projectCode", message: "코드를 만들지 못했습니다" },
        ],
      }),
    );
    const ui = userEvent.setup();
    open("/projects");
    await ui.click(await screen.findByRole("button", { name: "프로젝트 만들기" }));
    const form = screen.getByRole("form", { name: "프로젝트 만들기" });
    // 이름 칸의 Enter로는 보내지 않는다.
    await ui.type(within(form).getByLabelText(/^프로젝트명/), "부산 센터{Enter}");
    expect(sent).toHaveLength(0);
    await ui.click(screen.getByRole("button", { name: "만들기" }));
    expect(await within(form).findByText(/^입력 내용을 확인해 주세요/)).toBeInTheDocument();
    expect(within(form).getAllByText(/쓸 수 없는 이름입니다/)).toHaveLength(1);
    expect(within(form).getByText("입력 칸: 코드를 만들지 못했습니다")).toBeInTheDocument();
  });
});

describe("S-27 거래처로 프로젝트 찾기", () => {
  it("거래처 조건을 주소에서 서버로 보내고, 접힌 칸을 펼쳐 이름을 보인다. 바꾸고 뺄 수 있다", async () => {
    const ui = userEvent.setup();
    const router = open(`/projects?partnerId=${SUPPLIER.id}`);
    expect(await screen.findByRole("button", { name: "조건 더 보기 (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const partner = screen.getByRole("combobox", { name: "연결된 거래처" });
    await waitFor(() => expect(partner).toHaveValue("버티브코리아"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBe(SUPPLIER.id));
    await pick(ui, screen.getByRole("search"), "연결된 거래처", /한빛전자/);
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBe(CUSTOMER.id));
    expect(new URLSearchParams(router.state.location.search).get("partnerId")).toBe(CUSTOMER.id);
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBeNull());
  });

  it("고객사를 고르면 주소에 담아 서버로 보낸다", async () => {
    const ui = userEvent.setup();
    const router = open("/projects");
    await screen.findByText("서울 데이터센터");
    // 접힌 칸은 처음에 닫혀 있다.
    expect(screen.getByRole("button", { name: "조건 더 보기 (0)" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByRole("combobox", { name: "연결된 거래처" })).not.toBeInTheDocument();
    await pick(ui, screen.getByRole("search"), "고객사", /한빛전자/);
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("customerId")).toBe(CUSTOMER.id));
    expect(new URLSearchParams(router.state.location.search).get("customerId")).toBe(CUSTOMER.id);
    expect(screen.getByRole("combobox", { name: "고객사" })).toHaveValue("한빛전자");
  });

  it("연결된 프로젝트·거래 문서를 못 읽으면 빈 표 대신 오류와 다시 시도를 보이고, 읽은 뒤에만 없다고 한다", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let down = true;
    const respond = async () => {
      await held;
      return down ? fail(500, "INTERNAL_ERROR") : page([]);
    };
    server.use(
      http.get("*/api/v1/project", respond),
      http.get("*/api/v1/project/trade-document", respond),
    );
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const ui = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PartnerLinks partnerId={SUPPLIER.id} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("progressbar", { name: "연결된 프로젝트 불러오는 중" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "거래 문서 불러오는 중" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    answer();
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "다시 시도" })).toHaveLength(2),
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/없습니다/)).not.toBeInTheDocument();

    down = false;
    for (const retry of screen.getAllByRole("button", { name: "다시 시도" })) await ui.click(retry);
    expect(await screen.findByText("이 거래처와 연결된 프로젝트가 없습니다.")).toBeInTheDocument();
    expect(await screen.findByText("이 거래처의 거래 문서가 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("거래 문서 표의 긴 프로젝트 이름은 200 칸으로 줄이고 전체는 마우스를 올려 본다", async () => {
    const long = {
      id: "p-long",
      projectCode: "P-2026-0012",
      projectName: "u5-verify2 프로젝트B 828886",
    };
    server.use(
      http.get("*/api/v1/project", () => page([])),
      http.get("*/api/v1/project/trade-document", () =>
        page([
          {
            id: "d-1",
            documentNo: "SO-1",
            status: "CONFIRMED",
            tradeType: "SALES",
            project: long,
            documentDate: "2026-12-01",
          },
        ]),
      ),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter>
          <PartnerLinks partnerId={SUPPLIER.id} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const table = await screen.findByRole("table", { name: "이 거래처의 거래 문서" });
    const cell = within(table).getByRole("cell", {
      name: "P-2026-0012 u5-verify2 프로젝트B 828886",
    });
    expect(cell).toHaveAttribute("title", "P-2026-0012 u5-verify2 프로젝트B 828886");
    expect(cell).toHaveStyle({ maxWidth: "200px", textOverflow: "ellipsis" });
    expect(within(table).getByRole("cell", { name: "2026-12-01" })).toBeInTheDocument();
  });
});

describe("S-31 프로젝트 상세", () => {
  it("거래 문서가 더 있으면 이 프로젝트로 필터한 거래 문서 목록으로 보낸다", async () => {
    currentProject = project({ documentCount: 1234 });
    open(`/projects/${PJ}`);
    expect(
      await screen.findByRole("link", { name: "거래 문서 1,234건 모두 보기" }),
    ).toHaveAttribute("href", `/trade-documents?projectId=${PJ}`);
  });

  it("거래 문서가 모두 보이면 모두 보기를 두지 않는다", async () => {
    currentProject = project({ documentCount: 1 });
    open(`/projects/${PJ}`);
    expect(await screen.findByRole("link", { name: /PO-1/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /모두 보기/ })).not.toBeInTheDocument();
  });

  it("권한이 없으면 보기만 하고 문서 목록을 본다", async () => {
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    expect(await screen.findByRole("heading", { name: "서울 데이터센터" })).toBeInTheDocument();
    const documents = screen.getByRole("table", { name: "거래 문서" });
    expect(headers(documents)).toEqual(["문서번호", "상태", "구분", "거래처", "문서일", "처리"]);
    expect(within(documents).getAllByRole("row")[1]).toHaveTextContent(
      "PO-1확정발주서버티브코리아2026-12-01—",
    );
    expect(screen.queryByRole("button", { name: /정보 수정/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "상태 바꾸기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /거래 문서 만들기/ })).not.toBeInTheDocument();
    // 정보는 아래 칸에서 본다.
    const info = screen.getByRole("region", { name: "정보" });
    expect(within(info).getByRole("link", { name: "한빛전자" })).toHaveAttribute(
      "href",
      `/partners/${CUSTOMER.id}`,
    );
    expect(within(info).getByText("1차")).toBeInTheDocument();
    // 더 보기에는 보는 것만 있고 삭제가 없다.
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("menuitem", { name: "매입·매출 비교" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "납품 현황" })).toHaveAttribute(
      "href",
      `/deliveries?projectId=${PJ}`,
    );
    expect(screen.queryByRole("menuitem", { name: "삭제" })).not.toBeInTheDocument();
  });

  it("DOCUMENT_MANAGE: 주 동작은 거래 문서 만들기, 보조는 상태 바꾸기, 삭제는 더 보기 맨 아래에 있다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    expect(
      await screen.findByRole("link", { name: "서울 데이터센터 거래 문서 만들기" }),
    ).toHaveAttribute("href", `/trade-documents/new?projectId=${PJ}`);
    expect(screen.getByRole("button", { name: "상태 바꾸기" })).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items).toEqual(["매입·매출 비교", "납품 현황", "대차", "삭제"]);
  });

  it("AUDIT_VIEW면 더 보기에서 이 프로젝트의 변경 이력을 연다", async () => {
    me = { ...ME, permissions: ["AUDIT_VIEW"] };
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("menuitem", { name: "변경 이력" })).toHaveAttribute(
      "href",
      `/admin/changes?projectId=${PJ}`,
    );
  });

  it("진행표·거래 문서·배정·정보 순으로 보인다", async () => {
    open(`/projects/${PJ}`);
    await screen.findByRole("heading", { name: "서울 데이터센터" });
    const order = screen
      .getAllByRole("region")
      .map((r) => r.getAttribute("aria-label"))
      .filter((label) => ["진행", "거래 문서", "배정", "정보"].includes(label ?? ""));
    expect(order).toEqual(["진행", "거래 문서", "배정", "정보"]);
  });

  it("정보 수정은 대화상자에서 바꾼 칸만 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id");
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    const form = within(dialog).getByRole("form", { name: "프로젝트 정보" });
    await ui.clear(within(form).getByLabelText("메모"));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 2, note: "" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("서울 데이터센터 프로젝트를 저장했습니다")).toBeInTheDocument();
  });

  // 서버는 고객사 null을 "안 바꿈"으로 본다. 비운 채 저장해 성공 알림만 뜨고 그대로 남지 않게, 보내기 전에 칸 오류로 막는다.
  it("정보 수정에서 있던 고객사를 비우면 보내지 않고 칸에 비울 수 없다고 알린다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id");
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    const customer = within(dialog).getByRole("combobox", { name: "고객사" });
    expect(customer).toBeRequired();
    await ui.clear(customer);
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(
      await within(dialog).findByText("고객사는 비울 수 없습니다. 다른 고객사를 고르세요"),
    ).toBeInTheDocument();
    expect(customer).toHaveAttribute("aria-invalid", "true");
    expect(sent).toHaveLength(0);
    expect(screen.queryByText(/프로젝트를 저장했습니다/)).not.toBeInTheDocument();
  });

  it("고객사가 없던 프로젝트는 정보 수정에서 고객사를 비워 둔 채 저장한다", async () => {
    me = MANAGER;
    currentProject = project({ customer: undefined });
    capture("patch", "*/api/v1/project/:id");
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    expect(within(dialog).getByRole("combobox", { name: "고객사" })).not.toBeRequired();
    await ui.clear(within(dialog).getByLabelText("메모"));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 2, note: "" });
  });

  it("정보 수정은 연 채 다시 읽어 와도 넣던 값과 연 때의 version을 보내 충돌로 알고, 최신 내용 다시 보기는 닫고 다시 읽는다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () => fail(409, "VERSION_CONFLICT"));
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    await ui.type(within(dialog).getByLabelText("메모"), " 공사");

    // 다른 사람이 이름을 고쳤고, 화면에 돌아와 다시 받아 온다.
    currentProject = project({ projectName: "대전 데이터센터", version: 3 });
    comeBack();
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { hidden: true, name: "정보" })).getByText(
          "대전 데이터센터",
        ),
      ).toBeInTheDocument(),
    );
    expect(within(dialog).getByLabelText("메모")).toHaveValue("1차 공사");
    expect(within(dialog).getByLabelText(/^프로젝트명/)).toHaveValue("서울 데이터센터");

    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    const reload = await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" });
    expect(sent[0]!.body).toEqual({ version: 2, note: "1차 공사" });
    await ui.click(reload);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 다시 열면 새 내용으로 채운다.
    await ui.click(screen.getByRole("button", { name: "대전 데이터센터 정보 수정" }));
    const again = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    expect(within(again).getByLabelText(/^프로젝트명/)).toHaveValue("대전 데이터센터");
    expect(within(again).getByLabelText("메모")).toHaveValue("1차");
    expect(within(again).getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("정보 수정의 응답을 못 받으면 실패라고 하지 않고 먼저 확인하게 한다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () => HttpResponse.error());
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    const dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    await ui.type(within(dialog).getByLabelText("메모"), " 수정");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요",
    );
  });

  it("정보를 고치다 취소를 누르면 버릴지 묻고, 넣은 것이 없으면 바로 닫는다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "서울 데이터센터 정보 수정" }));
    let dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "서울 데이터센터 정보 수정" }));
    dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    await ui.type(within(dialog).getByLabelText("메모"), " 수정");
    await ui.keyboard("{Escape}");
    // 넣은 것이 있으면 Esc로 닫지 않는다.
    expect(dialog).toBeInTheDocument();
  });

  it("상태 바꾸기는 대화상자에서 고르고, 바꾸지 않으면 보낼 수 없다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () =>
      ok(project({ status: "COMPLETED", version: 3 })),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "상태 바꾸기" }));
    const dialog = await screen.findByRole("dialog", { name: "서울 데이터센터 상태 바꾸기" });
    expect(within(dialog).getByRole("button", { name: "상태 바꾸기" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "취소" })).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    expect(
      within(dialog).getByText("모든 문서가 완료·취소됐을 때 완료할 수 있습니다."),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    expect(
      await screen.findByText("서울 데이터센터 프로젝트의 상태를 바꿨습니다"),
    ).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({ version: 2, status: "COMPLETED" });
  });

  it("상태를 바꾼 뒤 다시 읽기 전에 정보를 저장해도 새 version을 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () =>
      ok(project({ status: "COMPLETED", version: 3 + sent.length - 1 })),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await screen.findByRole("heading", { name: "서울 데이터센터" });
    // 상태를 바꾼 뒤의 다시 읽기는 답이 오지 않는다.
    server.use(http.get("*/api/v1/project/:id", () => new Promise<never>(() => undefined)));
    await ui.click(screen.getByRole("button", { name: "상태 바꾸기" }));
    let dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    expect(
      await screen.findByText("서울 데이터센터 프로젝트의 상태를 바꿨습니다"),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await ui.click(screen.getByRole("button", { name: "서울 데이터센터 정보 수정" }));
    dialog = await screen.findByRole("dialog", { name: "프로젝트 정보 수정" });
    await ui.type(within(dialog).getByLabelText(/^프로젝트명/), " 2차");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ version: 3, projectName: "서울 데이터센터 2차" });
  });

  it("상태를 바꾸지 못하면 서버가 준 이유를 보여 준다 (INV-66)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () =>
      fail(400, "PROJECT_STATUS_BLOCKED", "작성 중이거나 확정된 문서가 있어 완료할 수 없습니다"),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "상태 바꾸기" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    expect(
      await within(dialog).findByText("작성 중이거나 확정된 문서가 있어 완료할 수 없습니다"),
    ).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({ version: 2, status: "COMPLETED" });
  });

  it("상태 바꾸기는 연 때의 version을 보내고, 충돌하면 최신 내용 다시 보기로 닫고 다시 열면 새 version으로 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () => {
      if (sent.length > 1) return ok(currentProject);
      return fail(409, "VERSION_CONFLICT");
    });
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "상태 바꾸기" }));
    let dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    // 연 사이 다른 사람이 이름을 고쳤다.
    currentProject = project({ projectName: "대전 데이터센터", version: 3 });
    comeBack();
    await waitFor(() =>
      expect(screen.getByRole("heading", { hidden: true, name: "대전 데이터센터" })).toBeTruthy(),
    );
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(sent[0]!.body).toEqual({ version: 2, status: "COMPLETED" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "상태 바꾸기" }));
    dialog = await screen.findByRole("dialog", { name: "대전 데이터센터 상태 바꾸기" });
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ version: 3, status: "COMPLETED" });
  });

  it("상태 바꾸기의 응답을 못 받으면 실패라고 하지 않고 먼저 확인하게 한다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/:id", () => HttpResponse.error());
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await ui.click(await screen.findByRole("button", { name: "상태 바꾸기" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "완료" }));
    await ui.click(within(dialog).getByRole("button", { name: "상태 바꾸기" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요",
    );
  });

  it("삭제의 응답을 못 받으면 대화상자를 닫을 때 다시 읽어 없는 프로젝트로 보인다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/project/:id", () => {
      server.use(http.get("*/api/v1/project/:id", () => fail(404, "NOT_FOUND")));
      return HttpResponse.error();
    });
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await openMenuItem(ui, "삭제");
    const dialog = await screen.findByRole("dialog", { name: "서울 데이터센터 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("없거나 삭제된 프로젝트입니다.")).toBeInTheDocument();
  });

  it("삭제가 충돌하면 최신 내용을 다시 받고, 다시 열면 새 version으로 지운다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/project/:id", () => {
      if (sent.length > 1) return ok(null);
      currentProject = project({ projectName: "대전 데이터센터", version: 3 });
      return fail(409, "VERSION_CONFLICT");
    });
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await openMenuItem(ui, "삭제");
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "삭제" }));
    await ui.click(await screen.findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await screen.findByRole("heading", { name: "대전 데이터센터" });
    await openMenuItem(ui, "삭제");
    const dialog = await screen.findByRole("dialog", { name: "대전 데이터센터 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ version: 3 });
  });

  it("삭제는 연 채 다시 읽어 와도 연 때의 version을 보내고, 다시 열면 앞의 오류가 남지 않는다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/project/:id", () => fail(409, "VERSION_CONFLICT"));
    const ui = userEvent.setup();
    open(`/projects/${PJ}`);
    await openMenuItem(ui, "삭제");
    let dialog = await screen.findByRole("dialog");
    currentProject = project({ note: "2차", version: 3 });
    comeBack();
    await waitFor(() => expect(screen.getByText("2차")).toBeInTheDocument());
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({ version: 2 });
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await openMenuItem(ui, "삭제");
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ version: 3 });
  });

  it("스탁 프로젝트는 상태 바꾸기·삭제가 없고, 스탁이라는 뜻을 보인다 (INV-65)", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/projects/${STOCK}`);
    expect(await screen.findByRole("heading", { name: "스탁" })).toBeInTheDocument();
    expect(
      screen.getByText("남는 재고를 모아 두는 프로젝트입니다. 쓸 곳이 정해지면 배정을 옮기세요."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "스탁 정보 수정" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "상태 바꾸기" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("menuitem", { name: "매입·매출 비교" });
    expect(screen.queryByRole("menuitem", { name: "삭제" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "납품 현황" })).not.toBeInTheDocument();
  });
});

describe("S-32 거래 문서 목록", () => {
  it("RL9 단가 빠진 문서만은 금액 보기 권한이 있을 때만 보이고 보낸다", async () => {
    const user = userEvent.setup();
    me = { ...ME, permissions: ["COST_VIEW"] };
    open("/trade-documents");
    await screen.findByRole("table", { name: "거래 문서 목록" });
    await user.click(screen.getByLabelText("단가 빠진 문서만"));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("priceMissing")).toBe("true"));
  });

  it("RL9 금액 보기 권한이 없으면 주소에 있어도 단가 빠진 문서만을 보내지 않는다", async () => {
    me = { ...ME, permissions: [] };
    open("/trade-documents?priceMissing=true");
    await screen.findByRole("table", { name: "거래 문서 목록" });
    expect(screen.queryByLabelText("단가 빠진 문서만")).not.toBeInTheDocument();
    expect(urls.every((u) => !u.searchParams.has("priceMissing"))).toBe(true);
  });

  it("진행표 숫자에서 오면 프로젝트·제품 조건을 고르기 칸에 이름으로 보이고 그 조건으로 부른다", async () => {
    open(
      `/trade-documents?projectId=${PJ}&productId=p-1&tradeType=SALES&status=CONFIRMED&status=COMPLETED`,
    );
    await screen.findByRole("table", { name: "거래 문서 목록" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    // 제품은 접힌 칸에 있고, 걸려 있으니 펼쳐져 있다.
    expect(screen.getByRole("button", { name: "조건 더 보기 (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("0123 UPS"),
    );
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("productId")).toBe("p-1"));
    expect(urls.at(-1)!.searchParams.getAll("status")).toEqual(["CONFIRMED", "COMPLETED"]);
  });

  it("목록의 상태 칩에 뜻이 있고, 줄을 누르면 상세로 간다", async () => {
    const ui = userEvent.setup();
    const router = open("/trade-documents");
    const table = await screen.findByRole("table", { name: "거래 문서 목록" });
    const row = (await within(table).findByText("PO-1")).closest("tr")!;
    const chip = row.querySelector(".MuiChip-root")!;
    expect(chip).toHaveAccessibleDescription(/.+/);
    // 마우스로 칩을 눌러도 줄을 누른 것이라 상세로 간다(뜻은 올리면 보인다).
    await ui.click(chip);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/trade-documents\/.+/));
  });

  it("문서를 보고 프로젝트 조건을 뺄 수 있다", async () => {
    const ui = userEvent.setup();
    open(`/trade-documents?projectId=${PJ}`);
    const table = await screen.findByRole("table", { name: "거래 문서 목록" });
    expect(await within(table).findByText("PO-1")).toBeInTheDocument();
    expect(urls.at(-1)!.searchParams.get("projectId")).toBe(PJ);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "프로젝트" })).toHaveValue(
        "P-2026-000001 서울 데이터센터",
      ),
    );
    expect(screen.queryByRole("link", { name: "거래 문서 만들기" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("projectId")).toBeNull());
    // 삭제된 문서는 목록에서 들어간다 (B9).
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: "삭제된 문서" })).toHaveAttribute(
      "href",
      "/deleted-documents",
    );
  });

  it("조건을 지우면 문서번호 칸도 비우고, 줄을 누르면 상세로 간다", async () => {
    const ui = userEvent.setup();
    const router = open("/trade-documents?documentNo=PO-1");
    const keyword = await screen.findByRole("textbox", { name: "문서번호" });
    expect(keyword).toHaveValue("PO-1");
    await ui.click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(keyword).toHaveValue("");
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("documentNo")).toBeNull());
    await ui.click(await screen.findByText("2026-12-01"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/trade-documents/${DOC}`));
  });

  it("처리 열은 품목 수량 중 처리한 수량과 잔량 마감한 수량을 보인다", async () => {
    server.use(
      http.get("*/api/v1/project/trade-document", () =>
        page([
          {
            ...currentDocument,
            lines: undefined,
            progress: { quantity: 5, fulfilledQuantity: 2, closedQuantity: 1 },
          },
        ]),
      ),
    );
    open("/trade-documents");
    const table = await screen.findByRole("table", { name: "거래 문서 목록" });
    expect(await within(table).findByText("2/5 · 마감 1")).toBeInTheDocument();
  });

  it("거래처를 고르면 주소에 담아 서버로 보낸다", async () => {
    const ui = userEvent.setup();
    const router = open("/trade-documents");
    await screen.findByRole("table", { name: "거래 문서 목록" });
    await pick(ui, screen.getByRole("search"), "거래처", /버티브코리아/);
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("partnerId")).toBe(SUPPLIER.id));
    expect(new URLSearchParams(router.state.location.search).get("partnerId")).toBe(SUPPLIER.id);
  });

  it("구분은 여러 개를 함께 고른다", async () => {
    const ui = userEvent.setup();
    const router = open("/trade-documents");
    await screen.findByRole("table", { name: "거래 문서 목록" });
    await ui.click(screen.getByRole("combobox", { name: "구분" }));
    await ui.click(screen.getByRole("option", { name: "발주서" }));
    await ui.click(screen.getByRole("option", { name: "선발주" }));
    await waitFor(() =>
      expect(urls.at(-1)!.searchParams.getAll("tradeType")).toEqual(["PURCHASE", "PRE_ORDER"]),
    );
    expect(router.state.location.search).toBe("?tradeType=PURCHASE&tradeType=PRE_ORDER");
  });

  it("TB11 지금 조건에 맞는 문서의 품목을 내보낸다", async () => {
    const exported: URL[] = [];
    server.use(exportHandler("/api/v1/project/trade-document/line/export", exported));
    const download = mockDownload();
    open("/trade-documents?tradeType=PURCHASE&documentNo=PO-1");
    await screen.findByRole("table", { name: "거래 문서 목록" });
    await userEvent.setup().click(screen.getByRole("button", { name: "품목 내보내기(CSV)" }));
    await waitFor(() => expect(download.names).toEqual([EXPORTED_NAME]));
    const params = exported[0]!.searchParams;
    expect(params.getAll("tradeType")).toEqual(["PURCHASE"]);
    expect(params.get("documentNo")).toBe("PO-1");
    expect(params.has("page")).toBe(false);
  });
});

describe("S-33 거래 문서 만들기·수정", () => {
  it("DOCUMENT_MANAGE가 없으면 들어갈 수 없다", async () => {
    open("/trade-documents/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("프로젝트를 미리 고르고, 발주서는 공급사를 먼저 보여 주고, 품목과 함께 만든다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project/trade-document", () =>
      ok(document({ status: "DRAFT" }), 201),
    );
    const ui = userEvent.setup();
    const router = open(`/trade-documents/new?projectId=${PJ}`);
    const form = await screen.findByRole("form", { name: "거래 문서 만들기" });
    expect(within(form).getByRole("combobox", { name: "프로젝트" })).toHaveValue(
      "P-2026-000001 서울 데이터센터",
    );
    // 프로젝트에서 왔으니 뒤로 가기는 그 프로젝트 상세다.
    expect(screen.getByRole("link", { name: "← 프로젝트 상세" })).toHaveAttribute(
      "href",
      `/projects/${PJ}`,
    );
    // 발주서는 거래처를 미리 넣지 않는다.
    expect(within(form).getByRole("combobox", { name: "거래처" })).toHaveValue("");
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
    await ui.clear(within(newLine).getByLabelText(/^수량/));
    await ui.type(within(newLine).getByLabelText(/^수량/), "3");
    await ui.click(within(form).getByRole("button", { name: "만들기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/trade-documents/${DOC}`));
    expect(screen.getByText("발주서 PO-1 문서를 만들었습니다")).toBeInTheDocument();
    expect(sent[0]!.body).toMatchObject({
      tradeType: "PURCHASE",
      projectId: PJ,
      partnerId: SUPPLIER.id,
      documentNo: "PO-9",
      lines: [{ productId: UPS.id, quantity: 3, route: "WAREHOUSE" }],
    });
  });

  it("대차에서 오면 구분·업체·프로젝트와 정산하지 않은 품목을 채우고, 만든 뒤 대차 정산으로 잇는다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project/trade-document", () =>
      ok(document({ status: "DRAFT" }), 201),
    );
    const ui = userEvent.setup();
    const router = open(`/trade-documents/new?loanId=${LOAN}`);
    const form = await screen.findByRole("form", { name: "거래 문서 만들기" });
    expect(within(form).getByRole("combobox", { name: "거래처" })).toHaveValue("버티브코리아");
    expect(within(form).getByRole("combobox", { name: "프로젝트" })).toHaveValue(
      "P-2026-000001 서울 데이터센터",
    );
    expect(screen.getByRole("link", { name: "← 대차 정산" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}/settle`,
    );
    await ui.click(within(form).getByRole("button", { name: "만들기" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/trade-documents/${DOC}`));
    expect(router.state.location.search).toBe(`?loanId=${LOAN}`);
    expect(sent[0]!.body).toMatchObject({
      tradeType: "PURCHASE",
      projectId: PJ,
      partnerId: SUPPLIER.id,
      lines: [{ productId: UPS.id, quantity: 3, route: "WAREHOUSE" }],
    });
  });

  it("대차 전환용으로 만든 문서는 확정하면 대차 정산으로 돌아가는 길을 보인다", async () => {
    currentDocument = document({ status: "CONFIRMED" });
    open(`/trade-documents/${DOC}?loanId=${LOAN}`);
    expect(await screen.findByRole("link", { name: "대차 정산으로 돌아가기" })).toHaveAttribute(
      "href",
      `/stock/loans/${LOAN}/settle?tradeDocumentId=${DOC}`,
    );
  });

  it("매출서는 프로젝트 고객사를 거래처로 미리 넣는다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/trade-documents/new?projectId=${PJ}`);
    const form = await screen.findByRole("form", { name: "거래 문서 만들기" });
    await ui.click(within(form).getByRole("combobox", { name: "구분" }));
    await ui.click(screen.getByRole("option", { name: "매출서" }));
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: "거래처" })).toHaveValue("한빛전자"),
    );
  });

  it("빠진 칸을 한 번에 모두 알리고, 화면에서 가장 위의 칸으로 간다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open("/trade-documents/new");
    const form = await screen.findByRole("form", { name: "거래 문서 만들기" });
    await ui.clear(within(form).getByLabelText(/^수량/));
    await ui.type(within(form).getByLabelText(/^수량/), "0");
    await ui.click(within(form).getByRole("button", { name: "만들기" }));
    expect(await within(form).findByText("프로젝트를 골라 주세요")).toBeInTheDocument();
    expect(within(form).getByText("거래처를 골라 주세요")).toBeInTheDocument();
    expect(within(form).getByText("제품을 골라 주세요")).toBeInTheDocument();
    expect(within(form).getByText("1 이상의 수량을 넣어 주세요")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(form).getByRole("combobox", { name: "프로젝트" })).toHaveFocus(),
    );
  });

  it("서버가 짚은 품목 칸은 그 칸 옆에, 붙일 칸이 없는 오류는 품목 이름과 함께 안내에 보인다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "VALIDATION_FAILED", "입력 오류", {
        errors: [
          { field: "partnerId", message: "사용 중지된 거래처입니다" },
          { field: "lines[1].quantity", message: "수량이 많습니다" },
          { field: "lines[1].openingFulfilledQuantity", message: "마감된 달입니다" },
        ],
      }),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const second = within(form).getByRole("group", { name: "2번 품목" });
    await ui.type(within(second).getByLabelText(/^수량/), "0");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(second).findByText("수량이 많습니다")).toBeInTheDocument();
    expect(within(form).getAllByText(/사용 중지된 거래처입니다/)).toHaveLength(1);
    expect(within(form).getByText("2번 품목: 마감된 달입니다")).toBeInTheDocument();
  });

  it("프로젝트 없이 열면 뒤로 가기는 거래 문서 목록이다", async () => {
    me = MANAGER;
    open("/trade-documents/new");
    await screen.findByRole("form", { name: "거래 문서 만들기" });
    expect(screen.getByRole("link", { name: "← 거래 문서 목록" })).toHaveAttribute(
      "href",
      "/trade-documents",
    );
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

    await ui.clear(within(first).getByLabelText(/^수량/));
    await ui.type(within(first).getByLabelText(/^수량/), "3");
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
    await ui.clear(within(first).getByLabelText(/^수량/));
    await ui.type(within(first).getByLabelText(/^수량/), "12");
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
    expect(within(form).queryByRole("button", { name: "품목 추가" })).not.toBeInTheDocument();
    await ui.type(within(form).getByLabelText("메모"), "끝");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 5, note: "끝" });
  });

  it("서버가 수량 줄이기를 막으면 품목 번호와 처리된 수량·예정 배정을 보여 준다 (#88)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "TRADE_LINE_REDUCE_BLOCKED", serverMessage("TRADE_LINE_REDUCE_BLOCKED"), {
        details: { lineNo: 2, processedQuantity: 5, plannedQuantity: 3 },
      }),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const second = within(form).getByRole("group", { name: "2번 품목" });
    await ui.clear(within(second).getByLabelText(/^수량/));
    await ui.type(within(second).getByLabelText(/^수량/), "1");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText(
        "처리·배정된 수량보다 적게 줄일 수 없습니다 (2번 품목, 처리된 수량 5, 예정 배정 3)",
      ),
    ).toBeInTheDocument();
  });

  it("예정 배정이 걸린 품목을 빼면 서버 문구를 품목 오류로 보여 준다 (#88)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "VALIDATION_FAILED", "입력 오류", {
        errors: [
          {
            field: "lines",
            code: "HAS_PLANNED",
            message: "예정 배정이 걸린 품목은 뺄 수 없습니다. 배정을 먼저 풀어 주세요",
          },
        ],
      }),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    const second = within(form).getByRole("group", { name: "2번 품목" });
    await ui.clear(within(second).getByLabelText(/^수량/));
    await ui.type(within(second).getByLabelText(/^수량/), "1");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText(
        "품목: 예정 배정이 걸린 품목은 뺄 수 없습니다. 배정을 먼저 풀어 주세요",
      ),
    ).toBeInTheDocument();
  });

  it("문서번호가 겹치면 기존 문서로 가는 길을 보여 준다 (INV-31)", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      fail(400, "DOCUMENT_NO_DUPLICATE", serverMessage("DOCUMENT_NO_DUPLICATE"), {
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

  it("고치는 중에 문서를 다시 받아 와도 연 때의 version을 보내고, 충돌하면 최신 내용으로 되돌린다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/project/trade-document/:id", () =>
      sent.length === 1
        ? fail(409, "VERSION_CONFLICT", "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요")
        : ok(currentDocument),
    );
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}/edit`);
    const form = await screen.findByRole("form", { name: "거래 문서 수정" });
    await ui.type(within(form).getByLabelText("메모"), "급함");
    // 다른 사람이 먼저 고쳤고, 창으로 돌아와 문서를 다시 받아 온다.
    currentDocument = document({ version: 6, note: "다른 사람 메모" });
    let fetched = 0;
    server.use(
      http.get("*/api/v1/project/trade-document/:id", () => {
        fetched += 1;
        return ok(currentDocument);
      }),
    );
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(fetched).toBe(1));
    focusManager.setFocused(undefined);

    await ui.click(within(form).getByRole("button", { name: "저장" }));
    const reload = await screen.findByRole("button", { name: "최신 내용 다시 보기" });
    expect(within(form).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    await ui.click(reload);
    await waitFor(() => expect(within(form).getByLabelText("메모")).toHaveValue("다른 사람 메모"));
    await ui.type(within(form).getByLabelText("메모"), " 확인");
    await ui.click(within(form).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]!.body).toEqual({ version: 5, note: "급함" });
    expect(sent[1]!.body).toEqual({ version: 6, note: "다른 사람 메모 확인" });
  });
});

describe("S-34 거래 문서 상세", () => {
  it("권한이 없으면 품목·잔량만 본다", async () => {
    open(`/trade-documents/${DOC}`);
    const lines = await screen.findByRole("table", { name: "품목" });
    expect(within(lines).getByText("0123 UPS")).toBeInTheDocument();
    expect(within(lines).getByText("6")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /수정$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /변경 이력$/ })).not.toBeInTheDocument();
  });

  it("AUDIT_VIEW는 더 보기에서 이 문서의 변경 이력(S-94)으로 간다", async () => {
    me = { ...ME, permissions: ["AUDIT_VIEW"] };
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await ui.click(await screen.findByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("menuitem", { name: "변경 이력" })).toHaveAttribute(
      "href",
      `/admin/changes?targetId=${DOC}`,
    );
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
    expect(await screen.findByText("발주서 PO-1 문서를 확정했습니다")).toBeInTheDocument();
  });

  it("확정 응답을 못 받으면 처리 이력 대신 이 문서를 새 탭으로 열어 확인하게 한다", async () => {
    me = MANAGER;
    currentDocument = document({ status: "DRAFT", lines: [line(L2, 1, PDU)] });
    capture("post", "*/api/v1/project/trade-document/:id/confirm", () => HttpResponse.error());
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await ui.click(await screen.findByRole("button", { name: "발주서 PO-1 확정" }));
    const dialog = screen.getByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "확정" }));
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 거래 문서에서 반영됐는지/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "거래 문서 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(within(dialog).queryByRole("link", { name: /처리 이력 새 탭/ })).not.toBeInTheDocument();
  });

  it("처리가 있는 확정 문서는 더 보기에 삭제가 없다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "발주서 PO-1 수정" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "발주서 PO-1 확정" })).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("menuitem", { name: "매입·매출 비교" });
    expect(screen.queryByRole("menuitem", { name: "삭제" })).not.toBeInTheDocument();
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

  it("처리 없는 확정 문서를 사유·중복 요청 키와 함께 취소한다. 사유가 없으면 보내지 않는다", async () => {
    me = MANAGER;
    currentDocument = document({ lines: [line(L2, 1, PDU)] });
    capture("post", "*/api/v1/project/trade-document/:id/cancel");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await openMenuItem(ui, "문서 취소");
    const dialog = await screen.findByRole("dialog", { name: "발주서 PO-1 취소" });
    await ui.click(within(dialog).getByRole("button", { name: "문서 취소" }));
    expect(within(dialog).getByText("사유를 넣어 주세요")).toBeInTheDocument();
    await ui.type(within(dialog).getByRole("textbox", { name: "사유" }), "고객 취소");
    await ui.click(within(dialog).getByRole("button", { name: "문서 취소" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ reason: "고객 취소", version: 5 });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText("발주서 PO-1 문서를 취소했습니다")).toBeInTheDocument();
  });

  it("처리가 있으면 문서 취소가 없고, 잔량 마감은 CLOSING만 한다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await screen.findByRole("link", { name: "발주서 PO-1 수정" });
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("menuitem", { name: "매입·매출 비교" });
    expect(screen.queryByRole("menuitem", { name: "문서 취소" })).not.toBeInTheDocument();
    await ui.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: /잔량 마감$/ })).not.toBeInTheDocument();
    // 버튼 대신 누가 하는지 품목 위에 적는다(U4-13).
    expect(screen.getByText(/잔량 마감은 마감 권한자가 합니다/)).toBeInTheDocument();
  });

  it("CLOSING은 잔량이 있는 품목을 사유와 함께 마감한다", async () => {
    me = { ...ME, permissions: ["CLOSING"] };
    currentDocument = document({
      lines: [
        line(L1, 1, UPS, { fulfilledQuantity: 4, remainingQuantity: 6 }),
        line(L2, 2, PDU, { closedQuantity: 10, remainingQuantity: 0, closedReason: "단종" }),
      ],
    });
    const released = {
      id: "0195f0b2-0000-7000-8000-00000000a0a1",
      project: {
        id: "0195f0b2-0000-7000-8000-0000000000d9",
        projectCode: "P-9",
        projectName: "부산",
      },
      product: { id: UPS.id, itemCode: "0123", productName: "UPS" },
      quantity: 2,
    };
    capture("post", "*/api/v1/project/trade-document/:id/line/:lineId/close", () => {
      // 마감하면 잔량이 0이 되고 문서가 완료되어 마감 버튼이 사라진다.
      currentDocument = document({
        status: "COMPLETED",
        lines: [
          line(L1, 1, UPS, {
            fulfilledQuantity: 4,
            closedQuantity: 6,
            remainingQuantity: 0,
            closedReason: "더 받지 않음",
          }),
          line(L2, 2, PDU, { closedQuantity: 10, remainingQuantity: 0, closedReason: "단종" }),
        ],
      });
      return ok({ ...currentDocument, releasedAllocations: [released] });
    });
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    const lines = await screen.findByRole("table", { name: "품목" });
    expect(within(lines).getByText("단종")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "발주서 PO-1 2번 품목 잔량 마감" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/잔량 마감은 마감 권한자가 합니다/)).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "발주서 PO-1 1번 품목 잔량 마감" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/잔량 6개를 마감합니다/)).toBeInTheDocument();
    await ui.type(within(dialog).getByRole("textbox", { name: "사유" }), "더 받지 않음");
    await ui.click(within(dialog).getByRole("button", { name: "마감" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/v1/project/trade-document/${DOC}/line/${L1}/close`);
    expect(sent[0]!.body).toEqual({ reason: "더 받지 않음", version: 5 });
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);

    // 걸려 있던 예정 배정이 풀렸으면 알려 준다 (#88)
    const result = await screen.findByRole("dialog", { name: "풀린 예정 배정" });
    expect(within(result).getByRole("link", { name: "P-9 부산" })).toHaveAttribute(
      "href",
      `/allocations/${released.id}`,
    );
    expect(within(result).getByRole("cell", { name: "2" })).toBeInTheDocument();
  });

  it("발주서를 프로젝트 고객사로 매출 복사하고 새 문서로 간다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/project/trade-document/:id/copy-to-sales", () =>
      ok(document({ id: DOC2, tradeType: "SALES", status: "DRAFT" }), 201),
    );
    const ui = userEvent.setup();
    const router = open(`/trade-documents/${DOC}`);
    await openMenuItem(ui, "매출서로 복사");
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(within(dialog).getByRole("combobox", { name: "거래처" })).toHaveValue("한빛전자"),
    );
    await ui.type(within(dialog).getByRole("textbox", { name: "문서번호" }), "SO-9");
    await ui.click(within(dialog).getByRole("button", { name: "복사" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/trade-documents/${DOC2}`));
    expect(screen.getByText("발주서 PO-1 문서를 매출서로 복사했습니다")).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({
      partnerId: CUSTOMER.id,
      documentNo: "SO-9",
      documentDate: today(),
    });
  });

  const ACTIONS: {
    button: string;
    /** 더 보기 메뉴에 있으면 그 항목 이름 */
    menu?: string;
    confirm: string;
    path: string;
    method?: "post" | "delete";
    reason?: boolean;
    extra?: Record<string, unknown>;
  }[] = [
    { button: "확정", confirm: "확정", path: "/confirm", extra: { status: "DRAFT" } },
    { button: "취소", menu: "문서 취소", confirm: "문서 취소", path: "/cancel", reason: true },
    { button: "삭제", menu: "삭제", confirm: "삭제", path: "", method: "delete" },
    { button: "매출서로 복사", menu: "매출서로 복사", confirm: "복사", path: "/copy-to-sales" },
    {
      button: "되살리기",
      confirm: "되살리기",
      path: "/restore",
      extra: { deletedAt: "2026-12-02" },
    },
    {
      button: "1번 품목 잔량 마감",
      confirm: "마감",
      path: "/line/:lineId/close",
      reason: true,
    },
  ];

  // 매출서로 복사는 version을 보내지 않는다.
  it.each(ACTIONS.filter((a) => a.button !== "매출서로 복사"))(
    "$button: 연 동안 다른 사람이 고친 것을 다시 읽어 와도 연 때의 version을 보내 충돌로 알고, 다시 열면 새 version을 보낸다",
    async ({ button, menu, confirm, path, method = "post", reason = false, extra = {} }) => {
      me = { ...ME, permissions: ["DOCUMENT_MANAGE", "CLOSING"] };
      currentDocument = document({ lines: [line(L2, 1, PDU)], ...extra });
      capture(method, `*/api/v1/project/trade-document/:id${path}`, () =>
        fail(409, "VERSION_CONFLICT"),
      );
      const ui = userEvent.setup();
      open(`/trade-documents/${DOC}`);
      const send = async (whileOpen = () => Promise.resolve()) => {
        if (menu) await openMenuItem(ui, menu);
        else await ui.click(await screen.findByRole("button", { name: `발주서 PO-1 ${button}` }));
        const dialog = await screen.findByRole("dialog");
        await whileOpen();
        if (reason) await ui.type(within(dialog).getByRole("textbox", { name: "사유" }), "사유");
        await ui.click(within(dialog).getByRole("button", { name: confirm }));
        return within(dialog).findByRole("button", { name: "최신 내용 다시 보기" });
      };
      const reload = await send(async () => {
        currentDocument = { ...currentDocument, note: "다른 사람 메모", version: 6 };
        comeBack();
        await screen.findByText("다른 사람 메모");
      });
      expect(sent[0]!.body).toMatchObject({ version: 5 });
      await ui.click(reload);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await send();
      expect(sent[1]!.body).toMatchObject({ version: 6 });
    },
  );

  it.each(ACTIONS)(
    "$button: 보내는 중에는 닫을 수 없고, 응답을 못 받으면 닫을 때 문서를 다시 읽는다. 연 동안에는 읽지 않는다",
    async ({ button, menu, confirm, path, method = "post", reason = false, extra = {} }) => {
      me = { ...ME, permissions: ["DOCUMENT_MANAGE", "CLOSING"] };
      currentDocument = document({ lines: [line(L2, 1, PDU)], ...extra });
      let reply = () => {};
      const held = new Promise<void>((resolve) => (reply = resolve));
      capture(method, `*/api/v1/project/trade-document/:id${path}`, async () => {
        currentDocument = { ...currentDocument, note: "반영된 문서", version: 6 };
        await held;
        return HttpResponse.error();
      });
      const ui = userEvent.setup();
      open(`/trade-documents/${DOC}`);
      if (menu) await openMenuItem(ui, menu);
      else await ui.click(await screen.findByRole("button", { name: `발주서 PO-1 ${button}` }));
      const dialog = await screen.findByRole("dialog");
      if (reason) await ui.type(within(dialog).getByRole("textbox", { name: "사유" }), "사유");
      if (confirm === "복사") {
        await waitFor(() =>
          expect(within(dialog).getByRole("combobox", { name: "거래처" })).toHaveValue("한빛전자"),
        );
      }
      await ui.click(within(dialog).getByRole("button", { name: confirm }));
      await waitFor(() => expect(sent).toHaveLength(1));
      const close = within(dialog).getByRole("button", {
        name: confirm === "복사" ? "취소" : "닫기",
      });
      expect(close).toBeDisabled();
      reply();
      expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 100));
      expect(screen.queryByText("반영된 문서")).not.toBeInTheDocument();
      await ui.click(close);
      expect(await screen.findByText("반영된 문서")).toBeInTheDocument();
    },
  );

  it("매출서로 복사에서 문서일만 바꿔도 Esc로 닫지 않는다", async () => {
    me = MANAGER;
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await openMenuItem(ui, "매출서로 복사");
    const dialog = await screen.findByRole("dialog");
    const date = within(dialog).getByLabelText("문서일");
    await ui.clear(date);
    await ui.type(date, "2020-01-02");
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(date).toHaveValue("2020-01-02");
  });

  it("매출서에는 매출서로 복사가 없고, 복사 원본을 보여 준다", async () => {
    me = MANAGER;
    currentDocument = document({
      tradeType: "SALES",
      partner: CUSTOMER,
      documentNo: "SO-1",
      copiedFromDocument: {
        id: DOC2,
        documentNo: "PO-7",
        tradeType: "PURCHASE",
        status: "CONFIRMED",
      },
    });
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "발주서 PO-7" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC2}`,
    );
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("menuitem", { name: "매입·매출 비교" });
    expect(screen.queryByRole("menuitem", { name: "매출서로 복사" })).not.toBeInTheDocument();
  });

  it("모든 품목을 마감해 복사할 수량이 없으면 매출서로 복사가 없다", async () => {
    me = MANAGER;
    currentDocument = document({
      status: "COMPLETED",
      lines: [line(L1, 1, UPS, { closedQuantity: 10, remainingQuantity: 0 })],
    });
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "발주서 PO-1 수정" })).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("menuitem", { name: "매입·매출 비교" });
    expect(screen.queryByRole("menuitem", { name: "매출서로 복사" })).not.toBeInTheDocument();
  });

  it("삭제된 문서를 되살린다", async () => {
    me = MANAGER;
    currentDocument = document({
      deletedAt: "2026-12-02T01:00:00Z",
      deletedBy: { id: ME.id, name: "김관리" },
    });
    capture("post", "*/api/v1/project/trade-document/:id/restore");
    const ui = userEvent.setup();
    open(`/trade-documents/${DOC}`);
    await ui.click(await screen.findByRole("button", { name: "발주서 PO-1 되살리기" }));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "되살리기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 5 });
  });
});

describe("S-35 매입·매출 비교", () => {
  const PO_LINE = {
    id: L1,
    lineNo: 1,
    document: { id: DOC, documentNo: "PO-1", tradeType: "PURCHASE", status: "CONFIRMED" },
    quantity: 6,
  };
  const COMPARISON = {
    items: [
      {
        product: UPS,
        purchaseQuantity: 6,
        salesQuantity: 0,
        unsoldQuantity: 6,
        shortQuantity: 0,
        result: "PURCHASE_ONLY",
        purchaseLines: [PO_LINE],
        salesLines: [],
      },
      {
        product: PDU,
        purchaseQuantity: 10,
        salesQuantity: 10,
        unsoldQuantity: 0,
        shortQuantity: 0,
        result: "MATCH",
        purchaseLines: [],
        salesLines: [],
      },
    ],
  };
  const withSales = () =>
    project({
      documents: [
        ...(project().documents as object[]),
        {
          id: DOC2,
          tradeType: "SALES",
          partner: CUSTOMER,
          documentNo: "SO-1",
          documentDate: "2026-12-02",
          status: "DRAFT",
        },
      ],
    });

  function comparisonHandler() {
    server.use(
      http.get("*/api/v1/project/trade-document", ({ request }) => {
        const types = new URL(request.url).searchParams.getAll("tradeType");
        const documents = currentProject.documents as { tradeType: string }[];
        return page(documents.filter((d) => types.includes(d.tradeType)));
      }),
      http.get("*/api/v1/project/:id/purchase-sales-comparison", ({ request }) => {
        urls.push(new URL(request.url));
        return ok(COMPARISON);
      }),
    );
  }

  it("권한이 없으면 비교만 보고, 다른 것만 보기를 주소에 담아 보낸다", async () => {
    comparisonHandler();
    const ui = userEvent.setup();
    open(`/projects/${PJ}/comparison`);
    const table = await screen.findByRole("table", { name: "매입·매출 비교" });
    expect(await within(table).findByText("미판매 6")).toBeInTheDocument();
    expect(within(table).getByText("매입에만")).toBeInTheDocument();
    expect(within(table).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "고른 품목 반대쪽으로 복사" }),
    ).not.toBeInTheDocument();
    await ui.click(screen.getByRole("checkbox", { name: "다른 것만" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("diffOnly")).toBe("true"));
  });

  it("한쪽에만 있는 품목을 골라 반대쪽 문서의 version과 함께 복사한다", async () => {
    me = MANAGER;
    currentProject = withSales();
    comparisonHandler();
    capture("post", "*/api/v1/project/:id/purchase-sales-comparison/copy-line", () =>
      ok(COMPARISON),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}/comparison`);
    await ui.click(
      await screen.findByRole("checkbox", { name: "0123 UPS 발주서 PO-1 1번 고르기" }),
    );
    await ui.click(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" }));
    const dialog = screen.getByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "복사할 문서" }));
    await ui.click(await screen.findByRole("option", { name: /매출서 SO-1/ }));
    const button = within(dialog).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      sourceLineIds: [L1],
      targetDocumentId: DOC2,
      targetVersion: 5,
    });
  });

  it("서버가 막은 품목을 제품 이름과 함께 보여 준다", async () => {
    me = MANAGER;
    currentProject = withSales();
    comparisonHandler();
    capture("post", "*/api/v1/project/:id/purchase-sales-comparison/copy-line", () =>
      fail(400, "VALIDATION_FAILED", "입력 오류", {
        errors: [
          { field: "sourceLineIds[0]", code: "NO_QUANTITY", message: "복사할 수량이 없습니다" },
        ],
      }),
    );
    const ui = userEvent.setup();
    open(`/projects/${PJ}/comparison`);
    await ui.click(
      await screen.findByRole("checkbox", { name: "0123 UPS 발주서 PO-1 1번 고르기" }),
    );
    await ui.click(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" }));
    const dialog = screen.getByRole("dialog");
    await ui.click(within(dialog).getByRole("combobox", { name: "복사할 문서" }));
    await ui.click(await screen.findByRole("option", { name: /매출서 SO-1/ }));
    const button = within(dialog).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    expect(await within(dialog).findByText(/0123 UPS: 복사할 수량이 없습니다/)).toBeInTheDocument();
  });
});

describe("S-96 삭제된 문서", () => {
  const deleted = () =>
    document({ deletedAt: "2026-12-02T01:00:00Z", deletedBy: { id: ME.id, name: "김관리" } });

  it("지운 문서를 최근 것부터 보고, 권한이 없으면 되살리기가 없다", async () => {
    currentDocument = deleted();
    open("/deleted-documents");
    const table = await screen.findByRole("table", { name: "삭제된 거래 문서" });
    expect(await within(table).findByText("김관리")).toBeInTheDocument();
    expect(headers(table)).toEqual([
      "문서번호",
      "구분",
      "거래처",
      "프로젝트",
      "문서일",
      "삭제한 사람",
      "삭제한 때",
    ]);
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
      /^PO-1발주서버티브코리아.*서울 데이터센터2026-12-01김관리2026-12-02/,
    );
    const url = urls.at(-1)!;
    expect(url.searchParams.get("deleted")).toBe("true");
    expect(url.searchParams.get("sort")).toBe("deletedAt,desc");
    expect(screen.queryByRole("button", { name: /되살리기$/ })).not.toBeInTheDocument();
  });

  it("문서번호로 찾는다", async () => {
    const ui = userEvent.setup();
    open("/deleted-documents");
    await screen.findByRole("table", { name: "삭제된 거래 문서" });
    await ui.type(screen.getByRole("textbox", { name: "문서번호" }), "PO-1");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get("documentNo")).toBe("PO-1"));
    expect(urls.at(-1)!.searchParams.get("deleted")).toBe("true");
  });

  it("DOCUMENT_MANAGE는 되살린다", async () => {
    me = MANAGER;
    currentDocument = deleted();
    capture("post", "*/api/v1/project/trade-document/:id/restore");
    const ui = userEvent.setup();
    const router = open("/deleted-documents");
    await ui.click(await screen.findByRole("button", { name: "발주서 PO-1 되살리기" }));
    // 창은 목록 줄 안에서 열리지만 창의 제목을 눌러도 줄을 누른 것이 아니다.
    await ui.click(screen.getByRole("heading", { name: "발주서 PO-1 되살리기" }));
    expect(router.state.location.pathname).toBe("/deleted-documents");
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "되살리기" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/v1/project/trade-document/${DOC}/restore`);
    expect(sent[0]!.body).toEqual({ version: 5 });
    expect(await screen.findByText("발주서 PO-1 문서를 되살렸습니다")).toBeInTheDocument();
  });
});

describe("S-31·S-34의 금액·배정 칸과 처리 버튼", () => {
  const called = (path: string) => urls.filter((u) => u.pathname.includes(path));

  it("COST_VIEW가 없으면 S-31에 부대비용 칸이 없고 부대비용을 부르지 않는다", async () => {
    me = MANAGER;
    open(`/projects/${PJ}`);
    expect(await screen.findByRole("table", { name: "거래 문서" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "부대비용" })).not.toBeInTheDocument();
    expect(called("extra-cost")).toHaveLength(0);
  });

  it("COST_VIEW가 없으면 S-31에 금액·마진 칸이 없고 마진을 부르지 않는다", async () => {
    me = MANAGER;
    open(`/projects/${PJ}`);
    expect(await screen.findByRole("table", { name: "거래 문서" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "금액·마진" })).not.toBeInTheDocument();
    expect(called("/margin")).toHaveLength(0);
  });

  it("스탁 프로젝트는 마진을 보지 않는다", async () => {
    me = { ...ME, permissions: ["COST_VIEW"] };
    open(`/projects/${STOCK}`);
    expect(await screen.findByRole("region", { name: "부대비용" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "금액·마진" })).not.toBeInTheDocument();
    expect(called("/margin")).toHaveLength(0);
  });

  it("스탁 프로젝트는 배정을 부르지 않는다", async () => {
    open(`/projects/${STOCK}`);
    expect(await screen.findByRole("heading", { name: "스탁" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "활성 배정" })).not.toBeInTheDocument();
    expect(called("/allocation")).toHaveLength(0);
  });

  it("COST_VIEW가 없으면 S-34에 단가 칸이 없고 단가를 부르지 않는다", async () => {
    me = MANAGER;
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("table", { name: "품목" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "단가" })).not.toBeInTheDocument();
    expect(called("/line-price")).toHaveLength(0);
  });

  it("STOCK_OPERATE는 발주서에서 그 문서의 입고로 간다", async () => {
    me = { ...ME, permissions: ["STOCK_OPERATE"] };
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "발주서 PO-1 입고" })).toHaveAttribute(
      "href",
      `/stock/receipt?documentId=${DOC}`,
    );
  });

  it("STOCK_OPERATE는 매출서에서 그 문서의 출고로 간다", async () => {
    me = { ...ME, permissions: ["STOCK_OPERATE"] };
    currentDocument = document({ tradeType: "SALES", partner: CUSTOMER, documentNo: "SO-1" });
    open(`/trade-documents/${DOC}`);
    expect(await screen.findByRole("link", { name: "매출서 SO-1 출고" })).toHaveAttribute(
      "href",
      `/stock/issue?documentId=${DOC}`,
    );
  });
});
