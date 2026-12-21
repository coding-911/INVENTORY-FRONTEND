import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { createQueryClient } from "../../queryClient";
import { StockLocationPicker } from "../inventory/StockLocationPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { useConfirm } from "./ConfirmDialog";
import { LineEntryTable } from "./LineEntryTable";
import { doneState, NextSteps, useJustDone } from "./NextSteps";
import { useIdempotencyKey, WorkError, type CheckPlace } from "./work";

// U3 처리 흐름의 공통 부품: 줄 입력 표, 재고 있는 위치 고르기, 코드 Enter 고르기, 다음 할 일, 지우기 전 묻기, 응답 잃음 안내.

const page = (items: unknown[]) =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { items, page: 1, size: 20, totalCount: items.length },
  });
const warehouse = { id: "w1", warehouseName: "본사 창고" };
const location = (locationCode: string) => ({
  id: locationCode,
  locationCode,
  locationName: "선반",
  locationType: "INTERNAL",
  warehouse,
  isActive: true,
});
const LOCATIONS = ["A-01", "A-010", "B-01", "C-01"].map(location);
const PRODUCTS = [
  { id: "p1", itemCode: "P-1", productName: "UPS", isActive: true },
  { id: "p10", itemCode: "P-10", productName: "UPS 큰 것", isActive: true },
];
const search = (request: Request) => new URL(request.url).searchParams.get("keyword") ?? "";
const stockQueries: URLSearchParams[] = [];

const server = setupServer(
  http.get("*/api/v1/warehouse/location", ({ request }) =>
    page(LOCATIONS.filter((l) => l.locationCode.includes(search(request)))),
  ),
  http.get("*/api/v1/product", ({ request }) =>
    page(PRODUCTS.filter((p) => p.itemCode.includes(search(request)))),
  ),
  // 위치 × 상태 × 소유 단위: B-01은 자사·타사 두 줄을 더한다.
  http.get("*/api/v1/inventory/stock", ({ request }) => {
    stockQueries.push(new URL(request.url).searchParams);
    const row = (code: string, quantity: number, ownerType = "OWN") => ({
      product: { id: "p1" },
      location: { id: code, locationCode: code, locationName: "선반", locationType: "INTERNAL" },
      warehouse,
      stockCondition: "AVAILABLE",
      ownerType,
      quantity,
    });
    return page([row("B-01", 7), row("B-01", 5, "THIRD_PARTY"), row("C-01", 3)]);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  stockQueries.length = 0;
  vi.unstubAllGlobals();
});
afterAll(() => server.close());

function withClient(ui: React.ReactNode) {
  return render(<QueryClientProvider client={createQueryClient()}>{ui}</QueryClientProvider>);
}

describe("줄 입력 표", () => {
  const lines = [
    {
      key: "1",
      name: "1번 품목",
      cells: { product: "UPS", quantity: <input aria-label="이번 수량" /> },
    },
    {
      key: "2",
      name: "2번 품목",
      cells: { product: "케이블" },
      detail: <span>시리얼 칸</span>,
    },
  ];
  const columns = [
    { key: "product", header: "제품" },
    { key: "quantity", header: "이번 수량", align: "right" as const },
  ];

  it("줄마다 이름 붙은 묶음이라 칸을 줄 안에서 찾고, 넓은 칸은 줄 아래에 펼친다", () => {
    render(
      <LineEntryTable
        label="출고할 품목"
        columns={columns}
        lines={lines}
        actions={<button>잔량 모두 채우기</button>}
      />,
    );
    const table = screen.getByRole("table", { name: "출고할 품목" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["제품", "이번 수량"]);
    const first = screen.getByRole("rowgroup", { name: "1번 품목" });
    expect(within(first).getByRole("textbox", { name: "이번 수량" })).toBeInTheDocument();
    const second = screen.getByRole("rowgroup", { name: "2번 품목" });
    expect(within(second).getByText("시리얼 칸")).toBeInTheDocument();
    // 빈 칸은 "—"
    expect(within(second).getByText("—")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "잔량 모두 채우기" })).toBeInTheDocument();
  });

  /** 놓인 자리 폭과 표 폭을 정한다(jsdom은 폭을 재지 않는다). 자리 폭 변화는 resize()로 알린다. */
  function sizes(size: { box: number; table: number }) {
    const isTable = (el: Element) => el.classList.contains("MuiTableContainer-root");
    vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) {
      return isTable(this) ? size.box - 2 : size.box;
    });
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
      return isTable(this) ? Math.max(size.table, size.box - 2) : size.box;
    });
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    return {
      size,
      resize: () => act(() => observers.forEach((notify) => notify())),
    };
  }
  afterEach(() => vi.restoreAllMocks());

  it("표가 놓인 자리보다 넓으면 줄마다 카드로 그리고 칸 이름을 위에 적는다", () => {
    // 1024 태블릿 가로: 창은 md보다 넓어도 왼쪽 메뉴를 뺀 본문이 표보다 좁다.
    sizes({ box: 744, table: 926 });
    render(<LineEntryTable label="출고할 품목" columns={columns} lines={lines} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const card = screen.getByRole("group", { name: "1번 품목" });
    expect(within(card).getByText("이번 수량", { selector: "div" })).toBeInTheDocument();
    expect(within(card).getByRole("textbox", { name: "이번 수량" })).toBeInTheDocument();
  });

  it("표가 자리에 들어가면 좁은 창에서도 표로 둔다", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    sizes({ box: 852, table: 600 });
    render(<LineEntryTable label="출고할 품목" columns={columns} lines={lines} />);
    expect(screen.getByRole("table", { name: "출고할 품목" })).toBeInTheDocument();
  });

  it("자리가 표만큼 넓어지면 표로 돌아가고, 넣는 중에는 표가 넓어져도 카드로 바꾸지 않는다", async () => {
    const ui = userEvent.setup();
    const { size, resize } = sizes({ box: 744, table: 926 });
    render(<LineEntryTable label="출고할 품목" columns={columns} lines={lines} />);
    expect(screen.getByRole("group", { name: "1번 품목" })).toBeInTheDocument();

    size.box = 1000;
    resize();
    expect(screen.getByRole("table", { name: "출고할 품목" })).toBeInTheDocument();

    await ui.click(screen.getByRole("textbox", { name: "이번 수량" }));
    size.table = 1100;
    resize();
    expect(screen.getByRole("table", { name: "출고할 품목" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "이번 수량" })).toHaveFocus();
  });
});

function StockPicker({ productId }: { productId?: string }) {
  const [value, setValue] = useState<Location | null>(null);
  return (
    <StockLocationPicker label="위치" productId={productId} value={value} onChange={setValue} />
  );
}

describe("재고 있는 위치 고르기", () => {
  it("그 제품이 있는 위치를 많은 순으로 앞에 두고 수량을 보이며, 없는 위치는 뒤에 둔다", async () => {
    const ui = userEvent.setup();
    withClient(<StockPicker productId="p1" />);
    await ui.click(screen.getByRole("combobox", { name: "위치" }));
    const listbox = await screen.findByRole("listbox");
    await within(listbox).findByText("재고 없는 위치");
    const options = within(listbox)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options).toEqual([
      "B-01 선반 (본사 창고)정상 12",
      "C-01 선반 (본사 창고)정상 3",
      "A-01 선반 (본사 창고)없음",
      "A-010 선반 (본사 창고)없음",
    ]);
    expect(within(listbox).getByText("재고 있는 위치")).toBeInTheDocument();
    // 자사 창고의 정상 재고만 묻는다.
    expect(stockQueries[0]?.get("productId")).toBe("p1");
    expect(stockQueries[0]?.getAll("stockCondition")).toEqual(["AVAILABLE"]);
    expect(stockQueries[0]?.get("internalOnly")).toBe("true");
    // 소유를 말하지 않으면 자사 재고만 본다(처리 API도 자사 재고에서 뺀다).
    expect(stockQueries[0]?.get("ownerType")).toBe("OWN");

    await ui.click(within(listbox).getByText("C-01 선반 (본사 창고)"));
    expect(screen.getByText("이 위치 정상 3")).toBeInTheDocument();
  });

  it("고른 위치를 지우기 버튼으로 비우면 그 위치의 재고 안내도 지운다", async () => {
    const ui = userEvent.setup();
    withClient(<StockPicker productId="p1" />);
    const box = screen.getByRole("combobox", { name: "위치" });
    await ui.click(box);
    await ui.click(await screen.findByText("C-01 선반 (본사 창고)"));
    expect(screen.getByText("이 위치 정상 3")).toBeInTheDocument();
    // 지우기 버튼은 칸에 포커스나 마우스가 있을 때만 보인다. jsdom에는 hover가 없어 칸을 먼저 누른다.
    await ui.click(box);
    await ui.click(screen.getByRole("button", { name: "Clear" }));
    expect(box).toHaveValue("");
    expect(screen.queryByText("이 위치 정상 3")).not.toBeInTheDocument();
  });

  it("제품을 고르기 전에는 위치만 고르고 재고를 묻지 않는다", async () => {
    const ui = userEvent.setup();
    withClient(<StockPicker />);
    await ui.click(screen.getByRole("combobox", { name: "위치" }));
    const listbox = await screen.findByRole("listbox");
    await within(listbox).findByText("A-01 선반 (본사 창고)");
    expect(within(listbox).queryByText("재고 없는 위치")).not.toBeInTheDocument();
    expect(stockQueries).toHaveLength(0);
  });
});

describe("코드를 치고 Enter로 고르기", () => {
  it("Item Code가 똑같은 제품 하나를 고른다. 앞부분만 같은 다른 제품이 있어도 똑같은 것을 고른다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    function Pick() {
      const [value, setValue] = useState<ProductChoice | null>(null);
      return (
        <ProductPicker
          value={value}
          onChange={(next) => {
            setValue(next);
            picked(next?.id);
          }}
        />
      );
    }
    withClient(<Pick />);
    await ui.type(screen.getByRole("combobox", { name: "제품" }), "P-1{Enter}");
    await vi.waitFor(() =>
      expect(screen.getByRole("combobox", { name: "제품" })).toHaveValue("P-1 UPS"),
    );
    expect(picked.mock.calls).toEqual([["p1"]]);
  });

  it("위치 코드가 똑같은 위치가 없으면 고르지 않고 목록만 보인다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    withClient(<LocationPicker label="위치" value={null} onChange={picked} />);
    await ui.type(screen.getByRole("combobox", { name: "위치" }), "A-0{Enter}");
    await screen.findByText("A-010 선반 (본사 창고)");
    expect(picked).not.toHaveBeenCalled();
  });

  it("위치 코드가 똑같으면 고른다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    withClient(<LocationPicker label="위치" value={null} onChange={picked} />);
    await ui.type(screen.getByRole("combobox", { name: "위치" }), "A-01{Enter}");
    await vi.waitFor(() =>
      expect(picked).toHaveBeenCalledWith(expect.objectContaining({ id: "A-01" })),
    );
  });
});

describe("다음 할 일", () => {
  function Done() {
    const [message, dismiss] = useJustDone();
    const carried = !!useLocation().state;
    return message ? (
      <>
        <p>{carried ? "상태 남음" : "상태 지움"}</p>
        <button onClick={dismiss}>다른 일 시작</button>
        <NextSteps
          message={message}
          steps={[
            { label: "처리 보기", to: "/t" },
            { label: "검수하기", to: "/i", primary: true },
          ]}
        >
          UPS 3개
        </NextSteps>
      </>
    ) : (
      <p>보통 화면</p>
    );
  }
  function Start() {
    const navigate = useNavigate();
    return (
      <button onClick={() => void navigate("/done", { state: doneState("입고를 처리했습니다") })}>
        처리
      </button>
    );
  }

  it("처리하고 옮겨 왔을 때만 결과와 다음 일을 보이고, 주 동작을 앞에 둔다", async () => {
    const ui = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/start"]}>
        <Routes>
          <Route path="/start" element={<Start />} />
          <Route path="/done" element={<Done />} />
        </Routes>
      </MemoryRouter>,
    );
    await ui.click(screen.getByRole("button", { name: "처리" }));
    const status = screen.getByRole("status");
    expect(within(status).getByText("입고를 처리했습니다")).toBeInTheDocument();
    expect(within(status).getByText("UPS 3개")).toBeInTheDocument();
    expect(
      within(status)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["검수하기", "처리 보기"]);
    // 읽은 뒤 주소의 상태를 지운다(새로 고침·뒤로 가기로 다시 보이지 않는다). 보이던 것은 남는다.
    expect(await screen.findByText("상태 지움")).toBeInTheDocument();
    expect(within(status).getByText("입고를 처리했습니다")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "다른 일 시작" }));
    expect(screen.getByText("보통 화면")).toBeInTheDocument();
  });

  it("같은 화면에서 다른 기록으로 옮기면 치우고, 새 결과를 들고 오면 그것을 보인다", async () => {
    const ui = userEvent.setup();
    function Record() {
      const [message] = useJustDone();
      const navigate = useNavigate();
      return (
        <>
          <p>{message ?? "알림 없음"}</p>
          <button onClick={() => void navigate("/r/original")}>원래 처리 보기</button>
          <button onClick={() => void navigate("/r/new", { state: doneState("정정했습니다") })}>
            정정
          </button>
        </>
      );
    }
    function Process() {
      const navigate = useNavigate();
      return (
        <button
          onClick={() => void navigate("/r/new", { state: doneState("입고를 처리했습니다") })}
        >
          처리
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={["/start"]}>
        <Routes>
          <Route path="/start" element={<Process />} />
          <Route path="/r/:id" element={<Record />} />
        </Routes>
      </MemoryRouter>,
    );
    await ui.click(screen.getByRole("button", { name: "처리" }));
    expect(screen.getByText("입고를 처리했습니다")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "원래 처리 보기" }));
    expect(screen.getByText("알림 없음")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "정정" }));
    expect(await screen.findByText("정정했습니다")).toBeInTheDocument();
  });

  it("주소로 바로 열면 보이지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/done"]}>
        <Done />
      </MemoryRouter>,
    );
    expect(screen.getByText("보통 화면")).toBeInTheDocument();
  });
});

describe("지우기 전에 묻기", () => {
  it("무엇을 지우는지 보이고, 확인해야 바꾼다", async () => {
    const ui = userEvent.setup();
    const change = vi.fn();
    function Form() {
      const { confirm, dialog } = useConfirm();
      return (
        <>
          <button
            onClick={() =>
              confirm({
                title: "위치 바꾸기",
                message: "A-01에서 B-01로 바꾸면 고른 장비 2대를 비웁니다",
                confirmLabel: "위치 바꾸기",
                onConfirm: change,
              })
            }
          >
            바꾸기
          </button>
          {dialog}
        </>
      );
    }
    render(<Form />);
    await ui.click(screen.getByRole("button", { name: "바꾸기" }));
    const dialog = screen.getByRole("dialog", { name: "위치 바꾸기" });
    expect(
      within(dialog).getByText("A-01에서 B-01로 바꾸면 고른 장비 2대를 비웁니다"),
    ).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(change).not.toHaveBeenCalled();
    await ui.click(screen.getByRole("button", { name: "바꾸기" }));
    await ui.click(within(screen.getByRole("dialog")).getByRole("button", { name: "위치 바꾸기" }));
    expect(change).toHaveBeenCalledTimes(1);
  });
});

describe("응답을 잃었을 때", () => {
  /** 중복 요청 키를 붙여 보냈다가 응답을 잃은 화면. */
  function Lost({ check }: { check?: CheckPlace | null }) {
    const key = useIdempotencyKey();
    const [error] = useState(() => {
      const lost = new TypeError("Failed to fetch");
      key.afterError(lost);
      return lost;
    });
    return <WorkError error={error} check={check} />;
  }

  it("재고 처리는 처리 이력을 새 탭으로 여는 링크를 둔다(같은 탭으로 가면 폼이 사라진다)", () => {
    render(<Lost />);
    expect(screen.getByText(/처리 이력이나 대상 화면에서 반영됐는지/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "처리 이력 새 탭으로 열기" });
    expect(link).toHaveAttribute("href", "/stock/transactions");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("처리 이력에 남지 않는 업무는 준 곳에서 확인하게 하고, 열 곳이 없으면 링크를 두지 않는다", () => {
    const { unmount } = render(
      <Lost check={{ label: "배정 현황", to: "/allocations?projectId=p1" }} />,
    );
    expect(screen.getByText(/배정 현황에서 반영됐는지/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "배정 현황 새 탭으로 열기" })).toHaveAttribute(
      "href",
      "/allocations?projectId=p1",
    );
    expect(screen.queryByRole("link", { name: /처리 이력/ })).not.toBeInTheDocument();
    unmount();
    render(<Lost check={null} />);
    expect(screen.getByText(/대상 화면에서 반영됐는지/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("키 없이 보낸 저장은 처리 이력과 상관없어 링크를 두지 않는다", () => {
    render(<WorkError error={new TypeError("Failed to fetch")} />);
    expect(
      screen.getByText(
        "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("앞 요청이 반영됐을 수 있으면 확인한 뒤 '반영되지 않았음'을 누르고 처리 버튼으로 새로 보낸다", async () => {
    const ui = userEvent.setup();
    const error = new ApiError(
      409,
      "REQUEST_KEY_REUSED",
      "앞서 보낸 처리가 이미 반영됐을 수 있습니다",
    );
    function Form() {
      const key = useIdempotencyKey();
      const [shown, setShown] = useState<unknown>(null);
      return (
        <>
          <button
            onClick={() => {
              key.afterError(error);
              setShown(error);
            }}
          >
            보내기
          </button>
          <span>{key.key.length > 0 && key.key}</span>
          {shown !== null && <WorkError error={shown} />}
        </>
      );
    }
    render(<Form />);
    await ui.click(screen.getByRole("button", { name: "보내기" }));
    expect(screen.getByRole("link", { name: "처리 이력 새 탭으로 열기" })).toBeInTheDocument();
    expect(
      screen.getByText(/앞서 보낸 처리가 이미 반영됐을 수 있습니다\. 처리 이력이나 대상 화면에서/),
    ).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "반영되지 않았음" }));
    expect(screen.getByText("이제 처리 버튼을 누르면 새 요청으로 보냅니다")).toBeInTheDocument();
  });
});
