import { Button, Dialog } from "@mui/material";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { layoutHandlers } from "../../test-handlers";
import { AppLayout } from "./AppLayout";
import { useLeaveGuard } from "./leave";
import { onlyMatch, searchKinds, type SearchRow } from "./searchKinds";

// 위 막대의 어디서든 검색. 화면 틀(AppLayout)에 시험용 화면을 넣어 본다.

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });

const PATHS = {
  project: "*/api/v1/project",
  document: "*/api/v1/project/trade-document",
  equipment: "*/api/v1/equipment",
  loan: "*/api/v1/loan",
  transaction: "*/api/v1/inventory/stock-transaction",
  count: "*/api/v1/inventory/stock-count",
  product: "*/api/v1/product",
  partner: "*/api/v1/partner",
};
type Kind = keyof typeof PATHS;

const DOCUMENTS = [
  {
    id: "document-10",
    documentNo: "PO-10",
    tradeType: "PURCHASE",
    status: "CONFIRMED",
    partner: { partnerName: "버티브" },
    project: { projectCode: "P-2026-000001", projectName: "서울 센터" },
  },
  {
    id: "document-1",
    documentNo: "po-1",
    tradeType: "SALES",
    status: "DRAFT",
    partner: { partnerName: "한빛" },
    project: { projectCode: "P-2026-000002", projectName: "부산 센터" },
  },
];
const EQUIPMENT = {
  id: "equipment-1",
  serialNo: "SN-100",
  status: "IN_STOCK",
  product: { itemCode: "0123", productName: "UPS" },
  currentLocation: { locationName: "1층 선반" },
};
const PROJECT = {
  id: "project-1",
  projectCode: "P-2026-000001",
  projectName: "서울 센터",
  status: "ACTIVE",
  customer: { partnerName: "한빛" },
};

/** 목록마다의 답. 글자 하나를 받아 항목을 주고, 주지 않은 목록은 비어 있다. */
let answers: Partial<Record<Kind, (text: string) => unknown[] | Promise<unknown[]>>>;
let totals: Partial<Record<Kind, number>>;
/** 온 검색 요청("목록 글자"). */
let asked: string[];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () =>
    ok({ id: "user-1", loginId: "kim", name: "김창고", permissions: [] }),
  ),
  ...(Object.keys(PATHS) as Kind[]).map((kind) =>
    http.get(PATHS[kind], async ({ request }) => {
      const params = new URL(request.url).searchParams;
      const text =
        ["keyword", "documentNo", "serialNo", "loanNo", "transactionNo", "countNo"]
          .map((key) => params.get(key))
          .find((value) => value !== null) ?? "";
      asked.push(`${kind} ${text}`);
      expect(params.get("size")).toBe("50");
      const items = (await answers[kind]?.(text)) ?? [];
      return ok({ items, page: 1, size: 50, totalCount: totals[kind] ?? items.length });
    }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  answers = {};
  totals = {};
  asked = [];
});
afterEach(() => {
  server.resetHandlers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

function Form() {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  useLeaveGuard(text !== "");
  return (
    <>
      <input aria-label="메모" value={text} onChange={(e) => setText(e.target.value)} />
      <Button onClick={() => setOpen(true)}>대화상자 열기</Button>
      <Dialog open={open} onClose={() => setOpen(false)} aria-label="시험 대화상자">
        <Button>확인</Button>
      </Dialog>
    </>
  );
}

async function open() {
  const router = createMemoryRouter(
    [
      {
        element: <AppLayout />,
        children: [
          { path: "/form", element: <Form /> },
          { path: "*", element: <h1>다른 화면</h1> },
        ],
      },
    ],
    { initialEntries: ["/form"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const ui = userEvent.setup();
  await screen.findByRole("textbox", { name: "메모" });
  return { ui, at: () => router.state.location.pathname + router.state.location.search };
}

const box = () => screen.getByRole("combobox", { name: "어디서든 검색" });
/** 글쇠 사이의 시간을 정한다. 스캐너는 촘촘하고 사람은 띄엄띄엄하다. */
function typeEvery(ms: number) {
  let now = 1;
  const times = new WeakMap<Event, number>();
  vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(function (this: Event) {
    if (!times.has(this)) times.set(this, (now += ms));
    return times.get(this)!;
  });
}
const options = async () =>
  within(await screen.findByRole("listbox", { name: "검색 결과" }))
    .getAllByRole("option")
    .map((o) => o.textContent);
/** 늦게 온 답이 화면에 닿을 만큼 기다린다. */
const settle = () => delay(400);

describe("어디서든 검색", () => {
  it("두 글자부터 찾고, 종류로 묶어 똑같은 것을 앞에 보인다", async () => {
    const { ui, at } = await open();
    answers = { project: () => [PROJECT], document: () => DOCUMENTS };
    await ui.type(box(), " P");
    await settle();
    expect(asked).toEqual([]);

    await ui.type(box(), "O-1 ");
    expect(await options()).toEqual([
      "po-1매출서 · 한빛 · P-2026-000002 부산 센터 · 작성 중",
      "PO-10발주서 · 버티브 · P-2026-000001 서울 센터 · 확정",
      "P-2026-000001 서울 센터한빛 · 진행 중",
    ]);
    // 치는 동안의 글자로는 묻지 않고, 매긴 번호로만 찾는 목록은 이 글자로 묻지 않는다.
    expect(asked.toSorted()).toEqual([
      "document PO-1",
      "equipment PO-1",
      "partner PO-1",
      "product PO-1",
      "project PO-1",
    ]);

    await ui.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(at()).toBe("/trade-documents/document-10"));
    expect(box()).toHaveValue("");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("똑같은 것이 다른 것들 뒤에 있어도 맨 앞에 보이고 Enter로 열린다", async () => {
    const { ui, at } = await open();
    const serials = ["1SN-100", "2SN-100", "3SN-100", "SN-100"];
    answers = {
      equipment: () => serials.map((serialNo) => ({ ...EQUIPMENT, id: serialNo, serialNo })),
    };
    await ui.type(box(), "SN-100");
    const shown = await options();
    // 세 줄과 "모두 보기"만 보인다.
    expect(shown).toHaveLength(4);
    expect(shown[0]).toMatch(/^SN-100/);
    expect(shown[3]).toBe("장비에서 4건 모두 보기");
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("/equipment/SN-100"));
  });

  it("없는 시리얼을 스캔하면 비슷한 것을 열지 않고, 이어서 스캔한 것이 앞 글자를 대신한다", async () => {
    const { ui, at } = await open();
    typeEvery(1);
    const other = { ...EQUIPMENT, id: "equipment-2", serialNo: "SN-1001" };
    answers = {
      equipment: (text) => (text === "SN-200" ? [] : text === "SN-100" ? [EQUIPMENT] : [other]),
    };
    await ui.type(box(), "N-1001{Enter}");
    expect(await options()).toEqual([expect.stringMatching(/^SN-1001/)]);
    await settle();
    expect(at()).toBe("/form");
    // 열리지 않아 같은 것을 다시 스캔해도 비슷한 것을 열지 않는다.
    await ui.keyboard("N-1001{Enter}");
    await settle();
    expect(box()).toHaveValue("N-1001");
    expect(at()).toBe("/form");

    await ui.keyboard("SN-200{Enter}");
    expect(box()).toHaveValue("SN-200");
    expect(await screen.findByText("맞는 것이 없습니다")).toBeInTheDocument();
    await ui.keyboard("SN-100{Enter}");
    await waitFor(() => expect(at()).toBe("/equipment/equipment-1"));
  });

  it("더 있으면 같은 조건의 목록으로 간다", async () => {
    const { ui, at } = await open();
    answers = { document: () => DOCUMENTS };
    totals = { document: 1234 };
    await ui.type(box(), "PO&1");
    await ui.click(await screen.findByRole("option", { name: "거래 문서에서 1,234건 모두 보기" }));
    await waitFor(() => expect(at()).toBe("/trade-documents?documentNo=PO%261"));
  });

  it("번호로 시작하는 글자는 그 번호의 목록과 사람이 글자를 넣는 목록에만 묻는다", () => {
    const labels = (text: string) => searchKinds(text).map((k) => k.label);
    const typed = ["프로젝트", "거래 문서", "장비", "제품", "거래처"];
    expect(labels("서울 센터")).toEqual(typed);
    expect(labels("st-20261031-000001").filter((l) => !typed.includes(l))).toEqual(["처리 이력"]);
    expect(labels("LN-2026").filter((l) => !typed.includes(l))).toEqual(["대차"]);
    expect(labels("SC-").filter((l) => !typed.includes(l))).toEqual(["재고 실사"]);
    expect(labels("P-2026-000001")).toEqual(typed);
    expect(labels("000001").filter((l) => !typed.includes(l))).toEqual([
      "대차",
      "처리 이력",
      "재고 실사",
    ]);
    // 시리얼은 서버가 3자부터 받는다.
    expect(labels("AB")).toEqual(typed.filter((l) => l !== "장비"));
    expect(labels("A")).toEqual([]);
  });

  it("똑같은 것이 받은 줄 밖에 더 있을 수 있는지 안다", () => {
    const sure = (label: string, text: string, items: object[], totalCount: number) =>
      searchKinds(text)
        .find((k) => k.label === label)!
        .group(text, { items, totalCount }).sure;
    const numbers = (...all: string[]) => all.map((documentNo, i) => ({ id: `${i}`, documentNo }));
    // 다 받았거나, 겹칠 수 없는 번호거나, 번호순으로 받은 것에서 다른 번호가 뒤따르면 더는 없다.
    expect(sure("프로젝트", "서울", [{ id: "1", projectName: "서울" }], 1)).toBe(true);
    expect(sure("프로젝트", "서울", [{ id: "1", projectName: "서울" }], 4)).toBe(false);
    expect(sure("프로젝트", "P-2026-000001", [{ id: "1", projectCode: "P-2026-000001" }], 4)).toBe(
      true,
    );
    expect(sure("거래 문서", "PO-1", numbers("PO-1", "PO-10", "PO-11"), 9)).toBe(true);
    expect(sure("거래 문서", "PO-1", numbers("PO-1", "PO-1", "PO-1"), 9)).toBe(false);
    expect(sure("거래 문서", "PO-1", numbers("APO-1", "BPO-1", "CPO-1"), 9)).toBe(false);
  });

  it("스캐너가 결과보다 먼저 보낸 Enter는 그 글자의 결과가 오면 연다", async () => {
    const { ui, at } = await open();
    answers = {
      equipment: async () => {
        await delay(100);
        return [{ ...EQUIPMENT, id: "equipment-2", serialNo: "SN-1000" }, EQUIPMENT];
      },
    };
    await ui.type(box(), "sn-100{Enter}");
    expect(at()).toBe("/form");
    await waitFor(() => expect(at()).toBe("/equipment/equipment-1"));
    expect(box()).toHaveValue("");
    expect(asked.filter((a) => a.startsWith("equipment"))).toEqual(["equipment sn-100"]);
  });

  it("Enter 뒤에 글자를 고치면 앞 글자의 결과를 열지 않는다", async () => {
    const { ui, at } = await open();
    answers = {
      equipment: async (text) => {
        await delay(100);
        return text === "SN-100" ? [EQUIPMENT] : [];
      },
    };
    // 사람이 친 글자는 Enter 뒤에도 이어서 친다.
    typeEvery(150);
    await ui.type(box(), "SN-100{Enter}9");
    expect(box()).toHaveValue("SN-1009");
    expect(await screen.findByText("맞는 것이 없습니다")).toBeInTheDocument();
    expect(at()).toBe("/form");
  });

  it("먼저 누른 Enter는 여럿이면 목록만 보이고, 다시 누르면 맨 앞 것을 연다", async () => {
    const { ui, at } = await open();
    // 같은 시리얼의 다른 제품. 하나를 마음대로 고르지 않는다.
    answers = {
      equipment: () => [EQUIPMENT, { ...EQUIPMENT, id: "equipment-2", status: "DELIVERED" }],
    };
    await ui.type(box(), "SN-100{Enter}");
    expect(await options()).toHaveLength(2);
    await settle();
    expect(at()).toBe("/form");
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("/equipment/equipment-1"));
  });

  it("똑같은 것이 하나뿐일 때만 열고, 똑같지 않으면 하나뿐이어도 열지 않는다", () => {
    const row: SearchRow = { key: "a", kind: "장비", to: "/a", title: "a", exact: false };
    const group = (rows: SearchRow[], total = rows.length) => ({
      kind: "장비",
      rows,
      total,
      exactCount: rows.filter((r) => r.exact).length,
      sure: total <= rows.length,
    });
    expect(onlyMatch([group([row])])).toBeUndefined();
    const exact = { ...row, exact: true };
    expect(onlyMatch([group([exact, row])])).toBe(exact);
    // 받은 줄 밖에 똑같은 것이 더 있을 수 있다.
    expect(onlyMatch([group([exact, row], 9)])).toBeUndefined();
    expect(onlyMatch([{ ...group([exact, row], 9), sure: true }])).toBe(exact);
    expect(onlyMatch([group([exact]), group([exact])])).toBeUndefined();
  });

  it("한 목록이 실패해도 나머지를 보이고, 모두 실패하면 Enter로 다시 찾는다", async () => {
    const { ui } = await open();
    const fail = (path: string) =>
      http.get(path, () =>
        HttpResponse.json(
          { status: 500, code: "INTERNAL_ERROR", message: "서버 오류가 발생했습니다", data: null },
          { status: 500 },
        ),
      );
    answers = { project: () => [PROJECT] };
    server.use(fail(PATHS.equipment), fail(PATHS.partner));
    await ui.type(box(), "서울 센터");
    expect(await options()).toHaveLength(1);
    expect(screen.getByText("장비·거래처 목록은 검색하지 못했습니다")).toBeInTheDocument();

    server.use(...Object.values(PATHS).map(fail));
    await ui.clear(box());
    await ui.type(box(), "부산 센터");
    expect(
      await screen.findByText("검색하지 못했습니다. Enter를 누르면 다시 찾습니다"),
    ).toBeInTheDocument();
    server.resetHandlers();
    await ui.keyboard("{Enter}");
    expect(await options()).toHaveLength(1);
  });

  it("한글을 조합하는 Enter로는 열지 않는다", async () => {
    const { ui, at } = await open();
    answers = { project: () => [PROJECT] };
    await ui.type(box(), "서울");
    await options();
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    await settle();
    expect(at()).toBe("/form");
    expect(box()).toHaveValue("서울");
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("/projects/project-1"));
  });

  it("Esc는 결과를 닫고, 한 번 더 누르면 글자를 지운다", async () => {
    const { ui } = await open();
    answers = { project: () => [PROJECT] };
    await ui.type(box(), "서울");
    await options();
    await ui.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box()).toHaveValue("서울");
    await ui.keyboard("{Escape}");
    expect(box()).toHaveValue("");
  });

  it("Ctrl+K로 칸에 가고, 대화상자가 떠 있으면 아무것도 하지 않는다", async () => {
    const { ui } = await open();
    expect(fireEvent.keyDown(document.body, { key: "k", code: "KeyK", ctrlKey: true })).toBe(false);
    expect(box()).toHaveFocus();

    await ui.click(screen.getByRole("button", { name: "대화상자 열기" }));
    const inside = await screen.findByRole("button", { name: "확인" });
    inside.focus();
    expect(fireEvent.keyDown(inside, { key: "k", code: "KeyK", ctrlKey: true })).toBe(true);
    expect(inside).toHaveFocus();
  });

  it("넣던 값이 있으면 떠날지 묻고, 남으면 그 화면 그대로다", async () => {
    const { ui, at } = await open();
    answers = { project: () => [PROJECT] };
    await ui.type(screen.getByRole("textbox", { name: "메모" }), "넣던 값");
    await ui.type(box(), "서울");
    await ui.click(await screen.findByRole("option", { name: /서울 센터/ }));
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
    await ui.click(within(dialog).getByRole("button", { name: "계속 입력" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(at()).toBe("/form");
    expect(screen.getByRole("textbox", { name: "메모" })).toHaveValue("넣던 값");

    await ui.type(box(), "서울");
    expect(await options()).toHaveLength(1);
  });

  it("좁은 화면에서는 아이콘이나 Ctrl+K가 대화상자로 연다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { ui, at } = await open();
    answers = { project: () => [PROJECT] };
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    await ui.keyboard("{Control>}k{/Control}");
    let dialog = await screen.findByRole("dialog", { name: "어디서든 검색" });
    expect(box()).toHaveFocus();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "어디서든 검색" }));
    dialog = await screen.findByRole("dialog", { name: "어디서든 검색" });
    await ui.type(box(), "서울");
    await options();
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(at()).toBe("/projects/project-1"));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});
