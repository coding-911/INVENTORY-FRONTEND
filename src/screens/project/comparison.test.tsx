import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-35 매입·매출 비교의 복사 대화상자. 복사 자체는 project.test.tsx에서 본다.

const PROJECT = "0195f0b2-0000-7000-8000-0000000000b1";
const PURCHASE = "0195f0b2-0000-7000-8000-0000000000d1";
const SALES = "0195f0b2-0000-7000-8000-0000000000d2";
const SALES2 = "0195f0b2-0000-7000-8000-0000000000d3";
const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김관리",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: ["DOCUMENT_MANAGE"],
  mustChangePassword: false,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

/** 내 정보를 뺀 모든 조회가 502를 받는다(서버를 다시 켜는 중). */
let down = false;

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000f1",
  itemCode: "0123",
  productName: "UPS",
};
const PO_LINE = {
  id: "0195f0b2-0000-7000-8000-0000000000c1",
  lineNo: 1,
  document: { id: PURCHASE, documentNo: "PO-1", tradeType: "PURCHASE" },
  quantity: 6,
};
/** 발주에만 있는 품목. */
const ONLY_PURCHASE = {
  product: UPS,
  purchaseQuantity: 6,
  salesQuantity: 0,
  unsoldQuantity: 6,
  shortQuantity: 0,
  result: "PURCHASE_ONLY",
  purchaseLines: [PO_LINE],
  salesLines: [] as object[],
};
const PDU_LINE = { ...PO_LINE, id: "0195f0b2-0000-7000-8000-0000000000c3", lineNo: 2 };
const ONLY_PDU = {
  ...ONLY_PURCHASE,
  product: {
    id: "0195f0b2-0000-7000-8000-0000000000f2",
    itemCode: "0456",
    productName: "PDU",
  },
  purchaseLines: [PDU_LINE],
};
/** 매출서에도 복사된 뒤. */
const COPIED = {
  ...ONLY_PURCHASE,
  salesQuantity: 6,
  unsoldQuantity: 0,
  result: "MATCH",
  salesLines: [
    {
      ...PO_LINE,
      id: "0195f0b2-0000-7000-8000-0000000000c2",
      document: { id: SALES, documentNo: "SO-1", tradeType: "SALES" },
    },
  ],
};
let item = ONLY_PURCHASE;

const DOCUMENTS = [
  { id: PURCHASE, tradeType: "PURCHASE", documentNo: "PO-1", status: "CONFIRMED" },
  { id: SALES, tradeType: "SALES", documentNo: "SO-1", status: "DRAFT" },
  { id: SALES2, tradeType: "SALES", documentNo: "SO-2", status: "DRAFT" },
];
let searches: URLSearchParams[] = [];

const server = setupServer(
  http.get("*/api/v1/user/me", () => ok(ME)),
  http.get("*/api/v1/*", () =>
    down ? new HttpResponse("Bad Gateway", { status: 502 }) : undefined,
  ),
  ...layoutHandlers,
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    const search = new URL(request.url).searchParams;
    searches.push(search);
    const items = DOCUMENTS.filter(
      (d) =>
        search.getAll("tradeType").includes(d.tradeType) &&
        search.getAll("status").includes(d.status) &&
        d.documentNo.includes(search.get("documentNo") ?? ""),
    );
    return ok({ items, page: 1, size: 20, totalCount: items.length });
  }),
  http.get("*/api/v1/project/trade-document/:id", ({ params }) =>
    ok({ ...DOCUMENTS.find((d) => d.id === params.id), version: 5 }),
  ),
  http.get("*/api/v1/project/:id/purchase-sales-comparison", () => ok({ items: [item] })),
  http.get("*/api/v1/project/:id", () =>
    ok({
      id: PROJECT,
      projectCode: "P-2026-000001",
      projectName: "서울 데이터센터",
      status: "ACTIVE",
      documents: DOCUMENTS,
      version: 2,
    }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  down = false;
  item = ONLY_PURCHASE;
  searches = [];
  focusManager.setFocused(undefined);
});
afterAll(() => server.close());

describe("S-35 매입·매출 비교", () => {
  it("다시 읽다 실패해도 고른 품목을 두고 한 줄로 알린다", async () => {
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            initialEntries: [`/projects/${PROJECT}/comparison`],
          })}
        />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const picked = await screen.findByRole("checkbox", { name: "0123 UPS 발주서 PO-1 1번 고르기" });
    // 진행표와 세는 문서가 다른 까닭을 알린다(Q2).
    expect(
      screen.getByText(/작성 중 문서는 넣어 셉니다\(프로젝트 진행표는 확정·완료 문서만 셉니다\)/),
    ).toBeInTheDocument();
    await ui.click(picked);
    down = true;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await screen.findByText(/^최신 내용을 불러오지 못했습니다/);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getAllByText(/^최신 내용을 불러오지 못했습니다/)).toHaveLength(1);
    expect(picked).toBeInTheDocument();
    expect(picked).toBeChecked();
  });
});

describe("S-35 비교할 문서 고르기", () => {
  it("이 프로젝트의 문서를 문서번호로 찾아 주소에 담고, 비우면 전체로 돌아간다", async () => {
    const router = createMemoryRouter(routes, {
      initialEntries: [`/projects/${PROJECT}/comparison`],
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const field = await screen.findByRole("combobox", { name: "매출서" });
    await ui.type(field, "SO-2");
    await waitFor(() => expect(searches.some((s) => s.get("documentNo") === "SO-2")).toBe(true));
    const search = searches.find((s) => s.get("documentNo") === "SO-2")!;
    expect(search.get("projectId")).toBe(PROJECT);
    expect(search.getAll("tradeType")).toEqual(["SALES"]);
    expect(search.getAll("status")).toEqual(["DRAFT", "CONFIRMED", "COMPLETED"]);
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    await ui.click(screen.getByRole("option", { name: /매출서 SO-2/ }));
    await waitFor(() => expect(router.state.location.search).toContain(SALES2));
    await ui.clear(screen.getByRole("combobox", { name: "매출서" }));
    await waitFor(() => expect(router.state.location.search).not.toContain(SALES2));
  });

  it("주소의 문서는 최근 문서에 없어도 이름이 보인다", async () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            initialEntries: [`/projects/${PROJECT}/comparison?salesDocumentId=${SALES}`],
          })}
        />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "매출서" })).toHaveValue("매출서 SO-1"),
    );
  });
});

describe("S-35 반대쪽으로 복사 대화상자", () => {
  it("문서를 고른 뒤에는 Esc로 닫히지 않고, 닫고 다시 열면 고르지 않은 상태다", async () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            initialEntries: [`/projects/${PROJECT}/comparison`],
          })}
        />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const openCopy = async () => {
      await ui.click(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" }));
      return screen.findByRole("dialog");
    };
    await ui.click(
      await screen.findByRole("checkbox", { name: "0123 UPS 발주서 PO-1 1번 고르기" }),
    );
    let dialog = await openCopy();
    await ui.click(within(dialog).getByRole("combobox", { name: "복사할 문서" }));
    await ui.click(await screen.findByRole("option", { name: /매출서 SO-1/ }));
    await waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());

    await ui.keyboard("{Escape}");
    // 닫히는 대화상자도 사라지는 효과(195ms) 동안은 남아 있다.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openCopy();
    expect(within(dialog).getByRole("combobox", { name: "복사할 문서" })).toHaveValue("");
    await ui.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  const COMPARISON = "*/api/v1/project/:id/purchase-sales-comparison";
  const COPY_LINE = `${COMPARISON}/copy-line`;
  const LINE = { name: "0123 UPS 발주서 PO-1 1번 고르기" };
  async function choose(ui: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, doc: RegExp) {
    await ui.click(within(dialog).getByRole("combobox", { name: "복사할 문서" }));
    await ui.click(await screen.findByRole("option", { name: doc }));
    await waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());
  }
  /** 품목과 매출서 SO-1을 골라 복사를 누른다. */
  async function copy(search = "", queryClient = createQueryClient()) {
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            initialEntries: [`/projects/${PROJECT}/comparison${search}`],
          })}
        />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("checkbox", LINE));
    await ui.click(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" }));
    const dialog = await screen.findByRole("dialog");
    await choose(ui, dialog, /매출서 SO-1/);
    const button = within(dialog).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    return { ui, dialog };
  }

  it("문서를 고르지 않고 복사를 누르면 보내지 않고, 칸에 까닭을 보이며 그 칸으로 간다", async () => {
    let sent = 0;
    server.use(http.post(COPY_LINE, () => ok({ items: [(sent++, item)] })));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider
          router={createMemoryRouter(routes, {
            initialEntries: [`/projects/${PROJECT}/comparison`],
          })}
        />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("checkbox", LINE));
    await ui.click(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByRole("combobox", { name: "복사할 문서" });
    expect(field).toBeRequired();
    await ui.click(within(dialog).getByRole("button", { name: "복사" }));
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAccessibleDescription("복사할 문서를 골라 주세요");
    expect(sent).toBe(0);

    await choose(ui, dialog, /매출서 SO-1/);
    expect(within(dialog).queryByText("복사할 문서를 골라 주세요")).not.toBeInTheDocument();
    const button = within(dialog).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    await waitFor(() => expect(sent).toBe(1));
  });

  it("보내는 중에는 닫거나 문서를 바꿀 수 없고, 응답을 못 받으면 닫을 때 비교를 다시 읽어 복사된 품목이 고른 것에서 빠진다", async () => {
    let reply = () => {};
    const held = new Promise<void>((resolve) => (reply = resolve));
    server.use(
      http.post(COPY_LINE, async () => {
        item = COPIED;
        await held;
        return HttpResponse.error();
      }),
    );
    const { ui, dialog } = await copy();
    const close = within(dialog).getByRole("button", { name: "취소" });
    await waitFor(() => expect(close).toBeDisabled());
    expect(within(dialog).getByRole("combobox", { name: "복사할 문서" })).toBeDisabled();
    reply();
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    // 문서를 바꿔 오류 안내가 사라져도 앞 요청이 반영됐을 수 있다.
    await choose(ui, dialog, /매출서 SO-2/);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText("일치")).not.toBeInTheDocument();

    await ui.click(close);
    expect(await screen.findByText("일치")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("checkbox", LINE)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" })).toBeDisabled();
  });

  it("다른 것만 볼 때도 응답을 못 받은 복사가 반영됐으면, 이어서 고른 품목만 다른 문서로 복사한다", async () => {
    const sourceLineIds: unknown[] = [];
    server.use(
      http.get(COMPARISON, ({ request }) => {
        const diffOnly = new URL(request.url).searchParams.get("diffOnly") === "true";
        return ok({ items: [item, ONLY_PDU].filter((i) => !diffOnly || i.result !== "MATCH") });
      }),
      http.post(COPY_LINE, async ({ request }) => {
        sourceLineIds.push(((await request.json()) as { sourceLineIds: string[] }).sourceLineIds);
        if (sourceLineIds.length > 1) return ok({ items: [] });
        item = COPIED;
        return HttpResponse.error();
      }),
    );
    const { ui, dialog } = await copy("?diffOnly=true");
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    const button = await screen.findByRole("button", { name: "고른 품목 반대쪽으로 복사" });
    await waitFor(() => expect(button).toBeDisabled());
    expect(screen.queryByRole("checkbox", LINE)).not.toBeInTheDocument();

    await ui.click(screen.getByRole("checkbox", { name: "0456 PDU 발주서 PO-1 2번 고르기" }));
    expect(button).toHaveTextContent("고른 1개를 매출서로 복사");
    await ui.click(button);
    const next = await screen.findByRole("dialog");
    await choose(ui, next, /매출서 SO-2/);
    const send = within(next).getByRole("button", { name: "복사" });
    await waitFor(() => expect(send).toBeEnabled());
    await ui.click(send);
    await waitFor(() => expect(sourceLineIds).toEqual([[PO_LINE.id], [PDU_LINE.id]]));
  });

  it("응답을 못 받은 복사를 닫은 뒤 비교를 못 읽으면, 다시 읽을 때까지 복사를 막고 까닭을 보인다", async () => {
    server.use(
      http.post(COPY_LINE, () => {
        item = COPIED;
        return HttpResponse.error();
      }),
    );
    const queryClient = createQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const { ui, dialog } = await copy("", queryClient);
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    down = true;
    await ui.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(await screen.findByText(/비교를 다시 읽어야 복사할 수 있습니다/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // 옛 비교라 고른 품목이 그대로 보이지만 다른 문서로 복사할 수 없다.
    expect(screen.getByRole("checkbox", LINE)).toBeChecked();
    expect(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" })).toBeDisabled();

    down = false;
    const notice = screen
      .getByText(/비교를 다시 읽어야 복사할 수 있습니다/)
      .closest("[role=alert]");
    await ui.click(within(notice as HTMLElement).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("일치")).toBeInTheDocument();
    expect(screen.queryByText(/비교를 다시 읽어야/)).not.toBeInTheDocument();
  });

  it.each(["닫고", "닫지 않고"])(
    "응답을 못 받은 뒤 대화상자를 %s 화면을 나갔다 와도, 비교를 다시 읽기 전에는 복사할 수 없다",
    async (how) => {
      server.use(
        http.post(COPY_LINE, () => {
          item = COPIED;
          return HttpResponse.error();
        }),
      );
      const queryClient = createQueryClient();
      queryClient.setDefaultOptions({ queries: { retry: false } });
      const { ui, dialog } = await copy("", queryClient);
      await within(dialog).findByText(/처리됐는지 알 수 없습니다/);
      down = true;
      if (how === "닫고") {
        await ui.click(within(dialog).getByRole("button", { name: "취소" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      }
      cleanup();

      render(
        <QueryClientProvider client={queryClient}>
          <RouterProvider
            router={createMemoryRouter(routes, {
              initialEntries: [`/projects/${PROJECT}/comparison`],
            })}
          />
        </QueryClientProvider>,
      );
      await ui.click(await screen.findByRole("checkbox", LINE));
      expect(await screen.findByText(/비교를 다시 읽어야 복사할 수 있습니다/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" })).toBeDisabled();
    },
  );

  it("연 동안 비교를 다시 읽어 와 고른 품목이 빠져도 같은 버튼은 같은 품목을 보낸다", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(COPY_LINE, async ({ request }) => {
        bodies.push(await request.json());
        item = COPIED;
        return HttpResponse.error();
      }),
    );
    const { ui, dialog } = await copy();
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByText("일치")).toBeInTheDocument();
    const button = within(dialog).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it("다른 사람이 먼저 고쳤으면 복사 대신 최신 내용 다시 보기를 두고, 고른 품목을 둔 채 닫아 새 version으로 보낸다", async () => {
    let version = 5;
    const versions: unknown[] = [];
    server.use(
      http.get("*/api/v1/project/trade-document/:id", () => ok({ id: SALES, version })),
      http.post(COPY_LINE, async ({ request }) => {
        versions.push(((await request.json()) as { targetVersion: number }).targetVersion);
        if (versions.length > 1) return ok({ items: [item] });
        version = 6;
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
    const { ui, dialog } = await copy();
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", LINE)).toBeChecked();

    // 닫은 뒤 비교를 새로 읽을 때까지 막혀 있다.
    const reopen = screen.getByRole("button", { name: "고른 품목 반대쪽으로 복사" });
    await waitFor(() => expect(reopen).toBeEnabled());
    await ui.click(reopen);
    const again = await screen.findByRole("dialog");
    await choose(ui, again, /매출서 SO-1/);
    const button = within(again).getByRole("button", { name: "복사" });
    await waitFor(() => expect(button).toBeEnabled());
    await ui.click(button);
    await waitFor(() => expect(versions).toEqual([5, 6]));
  });
});
