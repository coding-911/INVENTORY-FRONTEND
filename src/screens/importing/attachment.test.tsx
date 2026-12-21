import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { File as NodeFile } from "node:buffer";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers, serverMessage } from "../../test-handlers";

const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const OTHER_DOC = "0195f0b2-0000-7000-8000-0000000000d2";
const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};

const DOCUMENT = {
  id: DOC,
  project: {
    id: "0195f0b2-0000-7000-8000-0000000000b1",
    projectCode: "P-2026-000001",
    projectName: "서울 데이터센터",
  },
  tradeType: "PURCHASE",
  partner: { id: "0195f0b2-0000-7000-8000-0000000000e2", partnerName: "버티브코리아" },
  documentNo: "PO-1",
  documentDate: "2026-12-01",
  status: "CONFIRMED",
  note: "",
  lines: [],
  createdAt: "2026-12-01T01:00:00Z",
  updatedAt: "2026-12-01T01:00:00Z",
  version: 5,
};

function attachment(n: number) {
  return {
    id: `0195f0b2-0000-7000-8000-${String(n).padStart(12, "0")}`,
    target: { type: "TRADE_DOCUMENT", id: DOC, label: "PO-1 · 버티브코리아 · 서울 데이터센터" },
    originalName: `견적서-${n}.pdf`,
    contentType: "application/pdf",
    sizeBytes: 2048,
    uploadedBy: { id: ME.id, name: "김문서" },
    uploadedAt: "2026-12-10T01:00:00Z",
    note: n === 1 ? "최종본" : undefined,
    canOpen,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data }, { status });

let me: Record<string, unknown> = ME;
let total = 1;
let canOpen = false;
let detached: string[] = [];
let contentStatus = 200;
let listUrls: URL[] = [];
let uploads: { fields: URLSearchParams; search: string; key: string | null; fileName: string }[] =
  [];
let respond: (() => Response | Promise<Response>) | undefined;

// 첨부 응답이 layoutHandlers의 기본(빈 목록)보다 먼저 맞도록 뒤에 둔다.
const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/project/trade-document/:id", () => ok(DOCUMENT)),
  http.get("*/api/v1/importing/attachment", ({ request }) => {
    const url = new URL(request.url);
    listUrls.push(url);
    const page = Number(url.searchParams.get("page") ?? 1);
    const size = Number(url.searchParams.get("size") ?? 50);
    const from = (page - 1) * size;
    const items = Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, i) =>
      attachment(from + i + 1),
    );
    return ok({ items, page, size, totalCount: total });
  }),
  http.post("*/api/v1/importing/attachment", async ({ request }) => {
    const form = await request.formData();
    const file = form.get("file") as File;
    uploads.push({
      // 대상·메모·확인한 경고는 본문 칸으로 온다. 주소에는 아무것도 없어야 한다.
      fields: new URLSearchParams(
        [...form.entries()].filter(([k]) => k !== "file") as [string, string][],
      ),
      search: new URL(request.url).search,
      key: request.headers.get("Idempotency-Key"),
      fileName: file.name,
    });
    if (respond) {
      const answer = respond;
      respond = undefined;
      return answer();
    }
    total += 1;
    return ok(attachment(total), 201);
  }),
  http.head("*/api/v1/importing/attachment/:id/content", () =>
    contentStatus === 200
      ? new HttpResponse(null, { status: 200 })
      : new HttpResponse(null, { status: contentStatus }),
  ),
  http.get("*/api/v1/importing/attachment/:id/content", () =>
    contentStatus === 404 ? fail(404, "NOT_FOUND") : fail(500, "INTERNAL_ERROR"),
  ),
  http.delete("*/api/v1/importing/attachment/:id", ({ params }) => {
    detached.push(String(params.id));
    total -= 1;
    return ok(null);
  }),
  ...layoutHandlers,
);

beforeAll(async () => {
  // jsdom의 File·FormData는 Node fetch(undici)가 multipart 본문으로 받지 않는다. 브라우저에서는 문제없다.
  // Node의 FormData는 전역 이름이 없어 Node Response가 만든 것에서 꺼낸다.
  const form = await new Response("a=1", {
    headers: { "content-type": "application/x-www-form-urlencoded" },
  }).formData();
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("FormData", form.constructor);
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  server.resetHandlers();
  me = ME;
  total = 1;
  canOpen = false;
  detached = [];
  contentStatus = 200;
  vi.restoreAllMocks();
  listUrls = [];
  uploads = [];
  respond = undefined;
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

function openScreen(id = DOC) {
  const router = createMemoryRouter(routes, { initialEntries: [`/trade-documents/${id}`] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const pdf = (name = "세금계산서.pdf") =>
  new File(["%PDF-1.7 test"], name, { type: "application/pdf" });

describe("S-34 증빙 첨부", () => {
  it("모두 첨부 이름·크기·올린 사람을 본다. DOCUMENT_MANAGE가 없으면 올리기가 없다", async () => {
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    const row = (await within(table).findByText("견적서-1.pdf")).closest("tr")!;
    expect(within(row).getByText("견적서-1.pdf")).toHaveAttribute("title", "견적서-1.pdf");
    expect(within(row).getByText("2.0 KB")).toBeInTheDocument();
    expect(within(row).getByText("김문서")).toBeInTheDocument();
    expect(within(row).getByText("최종본")).toBeInTheDocument();
    expect(listUrls[0]!.searchParams.get("targetType")).toBe("TRADE_DOCUMENT");
    expect(listUrls[0]!.searchParams.get("targetId")).toBe(DOC);
    expect(screen.queryByRole("button", { name: "파일 올리기" })).not.toBeInTheDocument();
    // COST_VIEW가 없으면(canOpen=false) 열기·내려받기가 없고, DOCUMENT_MANAGE가 없으면 삭제가 없다.
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(within(row).queryByLabelText("견적서-1.pdf 내려받기")).not.toBeInTheDocument();
    expect(
      within(row).queryByRole("button", { name: "견적서-1.pdf 삭제" }),
    ).not.toBeInTheDocument();
    // 열 수 없는 까닭을 표 위에 한 번 적는다(U4-17).
    expect(
      screen.getByText(
        "파일 열기·내려받기는 금액 보기 권한이 있거나 자기가 올린 파일이어야 합니다.",
      ),
    ).toBeInTheDocument();
  });

  it("COST_VIEW: 이름을 누르면 열 수 있는지 확인하고 새 창에서 연다. 내려받기는 원래 이름으로 받는다", async () => {
    canOpen = true;
    const win = { opener: {}, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(win as unknown as Window);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const ui = userEvent.setup();
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    const id = attachment(1).id;
    const link = await within(table).findByRole("link", { name: "견적서-1.pdf" });
    expect(link).toHaveAttribute("href", `/api/v1/importing/attachment/${id}/content`);
    expect(screen.queryByText(/금액 보기 권한이 있어야/)).not.toBeInTheDocument();

    await ui.click(link);
    expect(open).toHaveBeenCalledWith("", "_blank");
    await waitFor(() =>
      expect(win.location.href).toBe(`/api/v1/importing/attachment/${id}/content`),
    );
    expect(win.opener).toBeNull();

    await ui.click(within(table).getByLabelText("견적서-1.pdf 내려받기"));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const anchor = click.mock.contexts.at(-1) as HTMLAnchorElement;
    expect(anchor.getAttribute("href")).toBe(
      `/api/v1/importing/attachment/${id}/content?disposition=attachment`,
    );
    expect(anchor.download).toBe("견적서-1.pdf");
  });

  it("열 수 없으면(파일 없음·뗀 첨부) 새 창을 닫고 서버 문구를 보인다", async () => {
    canOpen = true;
    contentStatus = 500;
    const win = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(win as unknown as Window);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const ui = userEvent.setup();
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    await ui.click(await within(table).findByRole("link", { name: "견적서-1.pdf" }));
    expect(
      await screen.findByText(/파일을 열지 못했습니다. 서버 오류가 발생했습니다/),
    ).toBeInTheDocument();
    expect(win.close).toHaveBeenCalled();
    expect(win.location.href).toBe("");

    contentStatus = 404;
    await ui.click(within(table).getByLabelText("견적서-1.pdf 내려받기"));
    expect(
      await screen.findByText(/파일을 열지 못했습니다. 대상을 찾을 수 없습니다/),
    ).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
  });

  it('DOCUMENT_MANAGE: 삭제를 확인하면 첨부를 지우고 목록을 다시 읽는다. 마지막 것이면 "첨부 없음" 한 줄이 된다', async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    const ui = userEvent.setup();
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    await ui.click(await within(table).findByRole("button", { name: "견적서-1.pdf 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "첨부 삭제" });
    expect(within(dialog).getByText(/되돌릴 수 없고/)).toBeInTheDocument();
    const reads = listUrls.length;
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(detached).toEqual([attachment(1).id]);
    expect(listUrls.length).toBeGreaterThan(reads);
    const section = screen.getByRole("region", { name: "증빙 첨부" });
    expect(await within(section).findByText("첨부 없음")).toBeInTheDocument();
    expect(table).not.toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "파일 올리기" })).toBeInTheDocument();
    expect(screen.getByText("견적서-1.pdf 파일을 삭제했습니다")).toBeInTheDocument();
  });

  it("삭제의 응답을 못 받으면 처리 이력이 아닌 이 문서를 새 탭으로 열게 하고, 닫을 때 목록을 다시 읽는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    server.use(
      http.delete("*/api/v1/importing/attachment/:id", () => {
        total -= 1;
        return HttpResponse.error();
      }),
    );
    const ui = userEvent.setup();
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    await ui.click(await within(table).findByRole("button", { name: "견적서-1.pdf 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "첨부 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "거래 문서 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(within(dialog).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    // 닫히는 동안 대화상자 밖은 숨겨져 있어 글자로 찾는다.
    expect(await screen.findByText("첨부 없음")).toBeInTheDocument();
  });

  it('붙은 파일이 없으면 빈 표 대신 "첨부 없음" 한 줄과 올리기만 보인다', async () => {
    total = 0;
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    const ui = userEvent.setup();
    openScreen();
    const section = await screen.findByRole("region", { name: "증빙 첨부" });
    expect(await within(section).findByText("첨부 없음")).toBeInTheDocument();
    expect(within(section).queryByRole("table")).not.toBeInTheDocument();
    await ui.click(within(section).getByRole("button", { name: "파일 올리기" }));
    expect(await screen.findByRole("dialog", { name: "파일 올리기" })).toBeInTheDocument();
  });

  it("첨부가 많으면 20개씩 쪽을 나눠 본다", async () => {
    total = 25;
    const ui = userEvent.setup();
    openScreen();
    const table = await screen.findByRole("table", { name: "증빙 첨부" });
    expect(await within(table).findByText("견적서-20.pdf")).toBeInTheDocument();
    expect(listUrls.at(-1)!.searchParams.get("size")).toBe("20");
    await ui.click(screen.getByRole("button", { name: "2쪽" }));
    expect(await within(table).findByText("견적서-25.pdf")).toBeInTheDocument();
    expect(listUrls.at(-1)!.searchParams.get("page")).toBe("2");
  });

  it("DOCUMENT_MANAGE: 파일과 메모를 중복 요청 키와 함께 올리고 목록을 다시 읽는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    expect(within(dialog).getByRole("button", { name: "올리기" })).toBeDisabled();
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.type(within(dialog).getByRole("textbox", { name: "메모" }), "12월분");
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("세금계산서.pdf 파일을 올렸습니다")).toBeInTheDocument();

    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.fileName).toBe("세금계산서.pdf");
    expect(uploads[0]!.fields.get("targetType")).toBe("TRADE_DOCUMENT");
    expect(uploads[0]!.fields.get("targetId")).toBe(DOC);
    expect(uploads[0]!.fields.get("note")).toBe("12월분");
    expect(uploads[0]!.fields.get("confirmedWarnings")).toBeNull();
    expect(uploads[0]!.search).toBe("");
    expect(uploads[0]!.key).toBeTruthy();
    const table = screen.getByRole("table", { name: "증빙 첨부" });
    expect(await within(table).findByText("견적서-2.pdf")).toBeInTheDocument();
  });

  it("올리기의 응답을 못 받으면 처리 이력이 아닌 이 문서에서 확인하게 하고, 닫을 때 목록을 다시 읽는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = () => {
      total += 1;
      return HttpResponse.error();
    };
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    expect(
      await within(dialog).findByText(/처리됐는지 알 수 없습니다\. 거래 문서에서 반영됐는지/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "거래 문서 새 탭으로 열기" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(within(dialog).queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    const table = screen.getByRole("table", { name: "증빙 첨부", hidden: true });
    expect(within(table).queryByText("견적서-2.pdf")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await within(table).findByText("견적서-2.pdf")).toBeInTheDocument();
  });

  it("형식·크기·파일 이름 300자·메모 1000자를 미리 막는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    const ui = userEvent.setup({ applyAccept: false });
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), new File(["a"], "메모.txt"));
    expect(within(dialog).getByText("PDF·JPG·PNG 파일만 올릴 수 있습니다")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "올리기" })).toBeDisabled();

    const big = pdf("도면.pdf");
    Object.defineProperty(big, "size", { value: 20 * 1024 * 1024 + 1 });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), big);
    expect(within(dialog).getByText("파일은 20MB까지 올릴 수 있습니다")).toBeInTheDocument();

    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf(`${"가".repeat(297)}.pdf`));
    expect(within(dialog).getByText("파일 이름은 300자까지 쓸 수 있습니다")).toBeInTheDocument();

    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("textbox", { name: "메모" }));
    await ui.paste("메".repeat(1001));
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    expect(within(dialog).getByText("메모는 1000자까지 쓸 수 있습니다")).toBeInTheDocument();
    expect(uploads).toHaveLength(0);
  });

  /** 같은 내용의 파일이 다른 문서에 이미 붙어 있다. */
  const duplicated = () =>
    fail(400, "CONFIRMATION_REQUIRED", {
      details: {
        warnings: [
          {
            code: "FILE_DUPLICATE",
            message: "같은 내용의 파일이 이미 붙어 있습니다",
            attachments: [
              {
                id: "0195f0b2-0000-7000-8000-0000000000aa",
                originalName: "세금계산서-원본.pdf",
                target: { id: OTHER_DOC, label: "PO-2 · 버티브코리아 · 부산 센터" },
              },
            ],
          },
        ],
      },
    });

  it("같은 내용의 파일이 이미 붙어 있으면 그 문서를 보여 주고, 확인하면 따로 올린다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = duplicated;
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));

    expect(
      await within(dialog).findByText(/같은 내용의 파일이 이미 붙어 있습니다/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "PO-2 · 버티브코리아 · 부산 센터" }),
    ).toHaveAttribute("href", `/trade-documents/${OTHER_DOC}`);
    await ui.click(within(dialog).getByRole("button", { name: "그래도 올리기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(uploads).toHaveLength(2);
    expect(uploads[1]!.fields.get("confirmedWarnings")).toBe("FILE_DUPLICATE");
    expect(uploads[1]!.key).not.toBe(uploads[0]!.key);
  });

  it("확인하고 올린 응답을 못 받으면 같은 버튼이 확인을 붙인 같은 요청을 같은 키로 다시 보낸다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = duplicated;
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    const confirm = await within(dialog).findByRole("button", { name: "그래도 올리기" });
    respond = () => HttpResponse.error();
    await ui.click(confirm);
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(within(dialog).getByText(/같은 내용의 파일이 이미 붙어 있습니다/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "그래도 올리기" }));
    await waitFor(() => expect(uploads).toHaveLength(3));
    expect(uploads[2]!.key).toBe(uploads[1]!.key);
    expect([...uploads[2]!.fields]).toEqual([...uploads[1]!.fields]);
    expect(uploads[2]!.fields.get("confirmedWarnings")).toBe("FILE_DUPLICATE");
  });

  it("확인하고 올리는 중에 같은 파일이 붙은 문서를 눌러도 새 탭에서 열어, 늦게 온 오류를 이 대화상자에서 본다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = duplicated;
    const ui = userEvent.setup();
    const router = openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    respond = async () => {
      await held;
      return HttpResponse.error();
    };
    await ui.click(await within(dialog).findByRole("button", { name: "그래도 올리기" }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    const link = within(dialog).getByRole("link", { name: "PO-2 · 버티브코리아 · 부산 센터" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    await ui.click(link);
    reply();
    expect(await screen.findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/trade-documents/${DOC}`);
  });

  it("파일 올리기를 연 채 앞에서 본 문서로 돌아가면 대화상자가 남지 않는다(다른 문서에 올리지 않게)", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    server.use(
      http.get("*/api/v1/project/trade-document/:id", ({ params }) =>
        ok({ ...DOCUMENT, id: params.id, documentNo: params.id === DOC ? "PO-1" : "PO-2" }),
      ),
    );
    const ui = userEvent.setup();
    const router = openScreen(OTHER_DOC);
    await screen.findByRole("heading", { name: "발주서 PO-2" });
    await act(() => router.navigate(`/trade-documents/${DOC}`));
    await screen.findByRole("heading", { name: "발주서 PO-1" });
    await ui.click(screen.getByRole("button", { name: "파일 올리기" }));
    await ui.upload(within(await screen.findByRole("dialog")).getByLabelText("올릴 파일"), pdf());
    await act(() => router.navigate(-1));
    expect(await screen.findByRole("heading", { name: "발주서 PO-2" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("파일을 골랐으면 메모를 비워 두어도 Esc로 닫지 않는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.keyboard("{Escape}");
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByText(/^세금계산서.pdf/)).toBeInTheDocument();
  });

  it("중복 확인은 그 파일에만 쓰고, 파일을 바꾸면 처음부터 다시 확인한다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = duplicated;
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    await within(dialog).findByRole("button", { name: "그래도 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf("다른 파일.pdf"));
    expect(within(dialog).queryByText(/같은 내용의 파일/)).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    await waitFor(() => expect(uploads).toHaveLength(2));
    expect(uploads[1]!.fields.get("confirmedWarnings")).toBeNull();
  });

  it("올리는 중에는 닫거나 파일을 바꿀 수 없고, 응답을 못 받은 뒤 파일을 바꿨어도 닫을 때 목록을 다시 읽는다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    respond = async () => {
      total += 1;
      await held;
      return HttpResponse.error();
    };
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    const input = within(dialog).getByLabelText("올릴 파일");
    await ui.upload(input, pdf());
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    const close = within(dialog).getByRole("button", { name: "취소" });
    expect(close).toBeDisabled();
    expect(input).toBeDisabled();
    reply();
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await ui.upload(input, pdf("다른 파일.pdf"));
    expect(within(dialog).queryByText(/처리됐는지 알 수 없습니다/)).not.toBeInTheDocument();
    const table = screen.getByRole("table", { name: "증빙 첨부", hidden: true });
    expect(within(table).queryByText("견적서-2.pdf")).not.toBeInTheDocument();
    await ui.click(close);
    expect(await within(table).findByText("견적서-2.pdf")).toBeInTheDocument();
  });

  it("서버가 형식을 거절하면 그 문구를 보인다", async () => {
    me = { ...ME, permissions: ["DOCUMENT_MANAGE"] };
    respond = () => fail(400, "FILE_TYPE_NOT_ALLOWED");
    const ui = userEvent.setup();
    openScreen();
    await ui.click(await screen.findByRole("button", { name: "파일 올리기" }));
    const dialog = await screen.findByRole("dialog", { name: "파일 올리기" });
    await ui.upload(within(dialog).getByLabelText("올릴 파일"), pdf("가짜.pdf"));
    await ui.click(within(dialog).getByRole("button", { name: "올리기" }));
    expect(
      await within(dialog).findByText("PDF·JPG·PNG 파일만 올릴 수 있습니다"),
    ).toBeInTheDocument();
  });
});
