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

const P1 = "0195f0b2-0000-7000-8000-0000000000e1";
const P2 = "0195f0b2-0000-7000-8000-0000000000e2";
const C1 = "0195f0b2-0000-7000-8000-0000000000f1";
const C2 = "0195f0b2-0000-7000-8000-0000000000f2";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const MANAGER = { ...ME, permissions: ["PARTNER_MANAGE"] };

const KIM = {
  id: C1,
  name: "김담당",
  department: "구매팀",
  position: "과장",
  phone: "010-1111-2222",
  email: "kim@vertiv.co.kr",
  isPrimary: true,
  version: 0,
};
const LEE = { id: C2, name: "이담당", phone: "010-3333-4444", isPrimary: false, version: 1 };

function partner(id: string, partnerName: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    partnerName,
    businessRegNo: "1234567890",
    address: "서울시 강남구",
    phone: "02-123-4567",
    roles: ["CUSTOMER"],
    isActive: true,
    primaryContact: KIM,
    contacts: [KIM, LEE],
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 3,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: "서버 문구", data }, { status });

let me: Record<string, unknown> = ME;
let partners = [
  partner(P1, "한빛전자"),
  partner(P2, "대한상사", { roles: [], businessRegNo: undefined }),
];
let listUrls: URL[] = [];
let lastBody: unknown;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/partner", ({ request }) => {
    listUrls.push(new URL(request.url));
    // 목록에는 담당자 전부가 오지 않는다(주 담당자만).
    const items = partners.map((p) => ({ ...p, contacts: undefined }));
    return ok({ items, page: 1, size: 50, totalCount: items.length });
  }),
  // 거래처 상세의 연결된 프로젝트·문서(B7). 이 테스트에서는 비어 있다.
  http.get("*/api/v1/project", () => ok({ items: [], page: 1, size: 10, totalCount: 0 })),
  http.get("*/api/v1/project/trade-document", () =>
    ok({ items: [], page: 1, size: 10, totalCount: 0 }),
  ),
  http.get("*/api/v1/partner/:id", ({ params }) => {
    const found = partners.find((p) => p.id === params.id);
    return found ? ok(found) : fail(404, "NOT_FOUND");
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  partners = [
    partner(P1, "한빛전자"),
    partner(P2, "대한상사", { roles: [], businessRegNo: undefined }),
  ];
  listUrls = [];
  lastBody = undefined;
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

const lastListUrl = () => listUrls[listUrls.length - 1]!;

/** 요청 본문을 받아 두고 정해진 응답을 준다. */
function capture(method: "post" | "patch" | "delete", path: string, respond: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      lastBody = await request.json();
      return respond();
    }),
  );
}

describe("S-26 거래처 목록", () => {
  it("권한이 없어도 메뉴와 목록을 보지만 등록 버튼은 없다", async () => {
    open("/partners");
    const table = await screen.findByRole("table", { name: "거래처 목록" });
    expect(await within(table).findByRole("link", { name: "한빛전자" })).toBeInTheDocument();
    const row = within(table).getByRole("link", { name: "한빛전자" }).closest("tr")!;
    expect(within(row).getByText("123-45-67890")).toBeInTheDocument();
    expect(within(row).getByText("고객사")).toBeInTheDocument();
    expect(within(row).getByText("김담당 · 010-1111-2222")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "거래처" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "거래처 등록" })).not.toBeInTheDocument();
  });

  it("PARTNER_MANAGE가 있으면 등록 화면으로 간다", async () => {
    me = MANAGER;
    const router = open("/partners");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "거래처 등록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/partners/new"));
    expect(await screen.findByRole("form", { name: "거래처 등록" })).toBeInTheDocument();
  });

  it("검색어·구분(여러 개)·상태·정렬을 주소와 요청에 담는다", async () => {
    const router = open("/partners");
    await screen.findByRole("table", { name: "거래처 목록" });
    expect(lastListUrl().searchParams.get("page")).toBe("1");
    const ui = userEvent.setup();

    await ui.type(screen.getByLabelText("거래처명·사업자등록번호"), "123-45");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("keyword")).toBe("123-45"));

    await ui.click(screen.getByRole("combobox", { name: "구분" }));
    await ui.click(await screen.findByRole("option", { name: "고객사" }));
    await ui.click(screen.getByRole("option", { name: "공급사" }));
    await waitFor(() =>
      expect(lastListUrl().searchParams.getAll("role")).toEqual(["CUSTOMER", "SUPPLIER"]),
    );
    await ui.keyboard("{Escape}");

    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "사용 중지" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("isActive")).toBe("false"));

    await ui.click(screen.getByRole("button", { name: "사업자등록번호" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("businessRegNo,asc"));

    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("keyword")).toBe("123-45");
    expect(params.getAll("role")).toEqual(["CUSTOMER", "SUPPLIER"]);
  });

  it("주소의 조건으로 목록을 연다 (새로고침·링크)", async () => {
    open("/partners?role=SUPPLIER&isActive=true&page=2");
    await screen.findByRole("table", { name: "거래처 목록" });
    await waitFor(() => expect(listUrls.length).toBeGreaterThan(0));
    const params = lastListUrl().searchParams;
    expect(params.getAll("role")).toEqual(["SUPPLIER"]);
    expect(params.get("isActive")).toBe("true");
    expect(params.get("page")).toBe("2");
  });
});

describe("S-27 거래처 등록", () => {
  it("PARTNER_MANAGE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/partners/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("번호·이메일 형식을 먼저 검사하고, 구분·담당자와 함께 등록한 뒤 상세로 간다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/partner", () => ok(partner(P1, "한빛전자"), 201));
    const router = open("/partners/new");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "거래처 등록" });

    await ui.type(within(form).getByLabelText("거래처명"), "한빛전자");
    await ui.type(within(form).getByLabelText("사업자등록번호"), "123-45-6789");
    await ui.click(within(form).getByRole("checkbox", { name: "고객사" }));
    await ui.click(within(form).getByRole("button", { name: "등록" }));
    expect(await screen.findByText(/숫자 10자리로 넣어 주세요/)).toBeInTheDocument();
    await ui.type(within(form).getByLabelText("사업자등록번호"), "0");

    // 담당자 둘. 두 번째를 주 담당자로 저장하면 첫 번째의 표시가 떨어진다.
    await ui.click(within(form).getByRole("button", { name: "담당자 추가" }));
    let dialog = await screen.findByRole("form", { name: "담당자 추가" });
    await ui.type(within(dialog).getByLabelText("이름"), "김담당");
    await ui.type(within(dialog).getByLabelText("이메일"), "kim@vertiv");
    await ui.click(within(dialog).getByRole("switch", { name: "주 담당자" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByText(/이메일 형식/)).toBeInTheDocument();
    await ui.type(within(dialog).getByLabelText("이메일"), ".co.kr");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "담당자 추가" })).not.toBeInTheDocument(),
    );

    await ui.click(within(form).getByRole("button", { name: "담당자 추가" }));
    dialog = await screen.findByRole("form", { name: "담당자 추가" });
    expect(within(dialog).getByLabelText("이름")).toHaveValue("");
    await ui.type(within(dialog).getByLabelText("이름"), "이담당");
    await ui.click(within(dialog).getByRole("switch", { name: "주 담당자" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "담당자 추가" })).not.toBeInTheDocument(),
    );
    const contacts = within(form).getByRole("table", { name: "담당자" });
    expect(within(contacts).getAllByText("주 담당자")).toHaveLength(1);
    expect(within(contacts).getByText("이담당").closest("tr")).toHaveTextContent("주 담당자");

    await ui.click(within(form).getByRole("button", { name: "등록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/partners/${P1}`));
    expect(lastBody).toEqual({
      partnerName: "한빛전자",
      businessRegNo: "123-45-67890",
      roles: ["CUSTOMER"],
      contacts: [
        { name: "김담당", email: "kim@vertiv.co.kr", isPrimary: false },
        { name: "이담당", isPrimary: true },
      ],
    });
  });

  it("사업자등록번호가 겹치면 기존 거래처 링크를 보여 준다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/partner", () =>
      fail(400, "PARTNER_BIZ_NO_DUPLICATE", { details: { id: P2, partnerName: "대한상사" } }),
    );
    open("/partners/new");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "거래처 등록" });
    await ui.type(within(form).getByLabelText("거래처명"), "한빛");
    await ui.type(within(form).getByLabelText("사업자등록번호"), "1234567890");
    await ui.click(within(form).getByRole("button", { name: "등록" }));
    expect(await screen.findByText(/이미 등록된 사업자등록번호입니다/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "대한상사" })).toHaveAttribute(
      "href",
      `/partners/${P2}`,
    );
  });
});

describe("S-27 거래처 상세", () => {
  it("권한이 없으면 보기만 한다: 칸이 잠기고 저장·담당자 관리·사용 중지·삭제가 없다", async () => {
    open(`/partners/${P1}`);
    const form = await screen.findByRole("form", { name: "거래처 정보" });
    expect(within(form).getByLabelText("거래처명")).toBeDisabled();
    expect(within(form).getByLabelText("사업자등록번호")).toHaveValue("123-45-67890");
    expect(within(form).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    const contacts = screen.getByRole("table", { name: "담당자" });
    expect(within(contacts).getByText("김담당")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "담당자 추가" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "김담당 수정" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "한빛전자 사용 중지" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "한빛전자 삭제" })).not.toBeInTheDocument();
  });

  it("없거나 삭제된 거래처는 안내한다", async () => {
    open("/partners/0195f0b2-0000-7000-8000-0000000000ff");
    expect(await screen.findByText("없거나 삭제된 거래처입니다.")).toBeInTheDocument();
  });

  it("바꾼 칸과 구분 전체만 version과 함께 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/partner/:id", () => ok(partner(P1, "한빛전자(주)")));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "거래처 정보" });
    await ui.type(within(form).getByLabelText("거래처명"), "(주)");
    await ui.clear(within(form).getByLabelText("주소"));
    await ui.click(within(form).getByRole("checkbox", { name: "공급사" }));
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({
        version: 3,
        partnerName: "한빛전자(주)",
        address: "",
        roles: ["CUSTOMER", "SUPPLIER"],
      }),
    );
  });

  it("다른 사람이 먼저 고쳤으면 최신 내용 다시 보기를 준다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/partner/:id", () => fail(409, "VERSION_CONFLICT"));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "거래처 정보" });
    await ui.type(within(form).getByLabelText("비고"), "메모");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("button", { name: "최신 내용 다시 보기" })).toBeInTheDocument();
  });

  it("사용 중지는 isActive만 version과 함께 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/partner/:id", () =>
      ok(partner(P1, "한빛전자", { isActive: false })),
    );
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "한빛전자 사용 중지" }));
    const dialog = await screen.findByRole("dialog");
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(lastBody).toEqual({ version: 3, isActive: false }));
  });

  it("이력이 있어 지울 수 없으면 서버 안내를 보여 준다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/partner/:id", () => fail(400, "PARTNER_HAS_HISTORY"));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "한빛전자 삭제" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "삭제" }));
    expect(
      await screen.findByText("이력이 있는 거래처는 삭제할 수 없습니다. 사용 중지해 주세요"),
    ).toBeInTheDocument();
    expect(lastBody).toEqual({ version: 3 });
  });

  it("지우면 목록으로 간다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/partner/:id", () => ok(null));
    const router = open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "한빛전자 삭제" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/partners"));
  });

  it("담당자를 추가한다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/partner/:id/contact", () => ok(LEE, 201));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "담당자 추가" }));
    const dialog = await screen.findByRole("form", { name: "담당자 추가" });
    await ui.type(within(dialog).getByLabelText("이름"), "박담당");
    await ui.type(within(dialog).getByLabelText("부서"), "영업팀");
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({ name: "박담당", department: "영업팀", isPrimary: false }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "담당자 추가" })).not.toBeInTheDocument(),
    );
  });

  it("담당자 칸에 넣은 것이 있으면 Esc로 닫지 않는다", async () => {
    me = MANAGER;
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    // 넣은 것이 없으면 Esc로 닫힌다.
    await ui.click(await screen.findByRole("button", { name: "담당자 추가" }));
    await screen.findByRole("form", { name: "담당자 추가" });
    await ui.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "담당자 추가" })).not.toBeInTheDocument(),
    );

    await ui.click(screen.getByRole("button", { name: "담당자 추가" }));
    const dialog = await screen.findByRole("form", { name: "담당자 추가" });
    await ui.type(within(dialog).getByLabelText("이름"), "박담당");
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("form", { name: "담당자 추가" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("이름")).toHaveValue("박담당");
  });

  it("담당자를 고치면 바꾼 칸만 보내고, 주 담당자로 바꿀 수 있다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/partner/contact/:id", () => ok({ ...LEE, isPrimary: true }));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "이담당 수정" }));
    const dialog = await screen.findByRole("form", { name: "담당자 수정" });
    expect(within(dialog).getByLabelText("전화")).toHaveValue("010-3333-4444");
    await ui.clear(within(dialog).getByLabelText("전화"));
    await ui.click(within(dialog).getByRole("switch", { name: "주 담당자" }));
    await ui.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toEqual({ version: 1, phone: "", isPrimary: true }));
  });

  it("담당자를 지운다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/partner/contact/:id", () => ok(null));
    open(`/partners/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "김담당 삭제" }));
    await ui.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(lastBody).toEqual({ version: 0 }));
  });
});
