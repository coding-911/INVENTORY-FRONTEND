import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { PendingDocumentList } from "../inventory/PendingDocumentList";
import { StockLocationPicker } from "../inventory/StockLocationPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";

// 코드를 치고 Enter로 고른 뒤: 목록이 닫히고, 둘러싼 폼(목록 필터)이 옛 값으로 보내지지 않는다(U3 검수 #1·#5).

const page = (items: unknown[]) =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { items, page: 1, size: 20, totalCount: items.length },
  });
const one = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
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
  { id: "p2", itemCode: "Q-2", productName: "케이블", isActive: true },
];
const keywordOf = (request: Request) => new URL(request.url).searchParams.get("keyword") ?? "";
const documentQueries: URLSearchParams[] = [];

const server = setupServer(
  http.get("*/api/v1/warehouse/location", ({ request }) =>
    page(LOCATIONS.filter((l) => l.locationCode.includes(keywordOf(request)))),
  ),
  http.get("*/api/v1/inventory/stock", () => page([])),
  http.get("*/api/v1/product", ({ request }) =>
    page(PRODUCTS.filter((p) => p.itemCode.includes(keywordOf(request)))),
  ),
  http.get("*/api/v1/product/:id", ({ params }) => one(PRODUCTS.find((p) => p.id === params.id))),
  http.get("*/api/v1/partner", () => page([])),
  http.get("*/api/v1/project", () => page([])),
  http.get("*/api/v1/project/trade-document", ({ request }) => {
    documentQueries.push(new URL(request.url).searchParams);
    return page([]);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  documentQueries.length = 0;
});
afterAll(() => server.close());

function withClient(ui: React.ReactNode) {
  return render(<QueryClientProvider client={createQueryClient()}>{ui}</QueryClientProvider>);
}

/** 폼 안의 위치 고르기. 폼이 보내지면 submitted가 불린다. */
function InForm({
  picked,
  submitted,
  stock = false,
  initial = null,
}: {
  picked: (id: string | undefined) => void;
  submitted: () => void;
  stock?: boolean;
  initial?: Location | null;
}) {
  const [value, setValue] = useState<Location | null>(initial);
  const onChange = (next: Location | null) => {
    setValue(next);
    picked(next?.id);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitted();
      }}
    >
      {stock ? (
        <StockLocationPicker label="위치" productId="p1" value={value} onChange={onChange} />
      ) : (
        <LocationPicker label="위치" value={value} onChange={onChange} />
      )}
    </form>
  );
}

const box = () => screen.getByRole("combobox", { name: "위치" });

/** 친 글자로 찾은 결과가 목록에 온 뒤(보통 속도로 치고 목록을 본 다음). */
async function typedAndLoaded(ui: ReturnType<typeof userEvent.setup>, text: string) {
  await ui.type(box(), text);
  await vi.waitFor(() =>
    expect(screen.queryByRole("option", { name: /^B-01/ })).not.toBeInTheDocument(),
  );
  await screen.findByRole("option", { name: new RegExp(`^${text} `) });
}

describe("코드를 치고 Enter로 고른 뒤", () => {
  it.each([false, true])(
    "목록이 보인 뒤 Enter로 고르면 목록을 닫고 다시 띄우지 않으며 폼을 보내지 않는다(재고 있는 위치 고르기: %s)",
    async (stock) => {
      const ui = userEvent.setup();
      const picked = vi.fn();
      const submitted = vi.fn();
      withClient(<InForm picked={picked} submitted={submitted} stock={stock} />);
      await typedAndLoaded(ui, "A-01");
      await ui.keyboard("{Enter}");
      expect(picked.mock.calls).toEqual([["A-01"]]);
      expect(box()).toHaveValue("A-01 선반 (본사 창고)");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      // 칸의 글자가 고른 이름으로 바뀌어 다시 찾은 뒤에도 상관없는 목록이 아래 칸을 덮지 않는다.
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(submitted).not.toHaveBeenCalled();
    },
  );

  it("스캐너처럼 치자마자 Enter를 눌러도 결과가 온 뒤 고르고 목록을 닫으며 폼을 보내지 않는다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    const submitted = vi.fn();
    withClient(<InForm picked={picked} submitted={submitted} />);
    await ui.type(box(), "C-01{Enter}");
    await vi.waitFor(() => expect(picked.mock.calls).toEqual([["C-01"]]));
    await vi.waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(submitted).not.toHaveBeenCalled();
  });

  it("닫힌 뒤 칸을 다시 열면 목록이 보인다", async () => {
    const ui = userEvent.setup();
    withClient(<InForm picked={vi.fn()} submitted={vi.fn()} />);
    await typedAndLoaded(ui, "A-01");
    await ui.keyboard("{Enter}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await ui.keyboard("{ArrowDown}");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
  });

  it("화살표로 짚은 것은 그것 하나만 고른다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    const submitted = vi.fn();
    withClient(<InForm picked={picked} submitted={submitted} />);
    await typedAndLoaded(ui, "A-01");
    // 첫째는 A-01, 둘째는 A-010.
    await ui.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(picked.mock.calls).toEqual([["A-010"]]);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(submitted).not.toHaveBeenCalled();
  });

  describe("이미 고른 값이 있을 때", () => {
    const A010 = LOCATIONS[1] as Location;
    /** 칸의 글자(고른 값의 이름)를 모두 잡고 그 위에 친다. */
    const typeOver = (ui: ReturnType<typeof userEvent.setup>, text: string) =>
      ui.type(box(), text, {
        initialSelectionStart: 0,
        initialSelectionEnd: (box() as HTMLInputElement).value.length,
      });
    /** 옛 값(A-010)도 들어 있는 "A-01" 결과가 목록에 온 뒤. */
    async function typedOverAndLoaded(ui: ReturnType<typeof userEvent.setup>) {
      await typeOver(ui, "A-01");
      const listbox = await screen.findByRole("listbox");
      await vi.waitFor(() =>
        expect(
          within(listbox)
            .getAllByRole("option")
            .map((o) => o.textContent),
        ).toEqual(["A-01 선반 (본사 창고)", "A-010 선반 (본사 창고)"]),
      );
    }

    it.each([false, true])(
      "스캐너처럼 다른 코드를 치자마자 Enter를 누르면 옛 값이 아니라 그 코드를 고른다(재고 있는 위치 고르기: %s)",
      async (stock) => {
        const ui = userEvent.setup();
        const picked = vi.fn();
        const submitted = vi.fn();
        withClient(<InForm picked={picked} submitted={submitted} stock={stock} initial={A010} />);
        expect(box()).toHaveValue("A-010 선반 (본사 창고)");
        await typeOver(ui, "C-01{Enter}");
        await vi.waitFor(() => expect(picked.mock.calls).toEqual([["C-01"]]));
        await vi.waitFor(() => expect(box()).toHaveValue("C-01 선반 (본사 창고)"));
        await vi.waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
        expect(submitted).not.toHaveBeenCalled();
      },
    );

    it("옛 값이 들어 있는 목록이 보인 뒤 Enter를 누르면 친 코드와 똑같은 것을 고른다", async () => {
      const ui = userEvent.setup();
      const picked = vi.fn();
      const submitted = vi.fn();
      withClient(<InForm picked={picked} submitted={submitted} initial={A010} />);
      await typedOverAndLoaded(ui);
      await ui.keyboard("{Enter}");
      expect(picked.mock.calls).toEqual([["A-01"]]);
      expect(box()).toHaveValue("A-01 선반 (본사 창고)");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(submitted).not.toHaveBeenCalled();
    });

    it("마우스·화살표로 짚은 것은 친 코드와 달라도 그것을 고른다", async () => {
      const ui = userEvent.setup();
      const picked = vi.fn();
      withClient(<InForm picked={picked} submitted={vi.fn()} initial={A010} />);
      await typedOverAndLoaded(ui);
      await ui.hover(screen.getByRole("option", { name: /^A-01 / }));
      await ui.keyboard("{ArrowDown}{Enter}");
      expect(picked.mock.calls).toEqual([["A-010"]]);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });
  });

  it.each([false, true])(
    "이미 고른 값이 있어도 코드가 똑같은 것이 없으면 옛 값을 다시 고르지 않는다(재고 있는 위치 고르기: %s)",
    async (stock) => {
      const ui = userEvent.setup();
      const picked = vi.fn();
      const submitted = vi.fn();
      withClient(
        <InForm
          picked={picked}
          submitted={submitted}
          stock={stock}
          initial={LOCATIONS[1] as Location}
        />,
      );
      expect(box()).toHaveValue("A-010 선반 (본사 창고)");
      await ui.type(box(), "A-0", {
        initialSelectionStart: 0,
        initialSelectionEnd: (box() as HTMLInputElement).value.length,
      });
      // "A-0" 결과(A-01·A-010)가 온 뒤. MUI는 고른 값(A-010)을 스스로 짚어 둔다.
      const listbox = await screen.findByRole("listbox");
      await vi.waitFor(() =>
        expect(
          within(listbox)
            .getAllByRole("option")
            .map((o) => o.textContent?.split(" ")[0]),
        ).toEqual(["A-01", "A-010"]),
      );
      await ui.keyboard("{Enter}");
      expect(picked).not.toHaveBeenCalled();
      expect(box()).toHaveValue("A-0");
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      expect(submitted).toHaveBeenCalledTimes(1);
    },
  );

  it("코드가 똑같은 것이 없으면 고르지 않고 Enter를 폼에 둔다", async () => {
    const ui = userEvent.setup();
    const picked = vi.fn();
    const submitted = vi.fn();
    withClient(<InForm picked={picked} submitted={submitted} />);
    await ui.type(box(), "A-0");
    await vi.waitFor(() =>
      expect(screen.queryByRole("option", { name: /^B-01/ })).not.toBeInTheDocument(),
    );
    await ui.keyboard("{Enter}");
    expect(picked).not.toHaveBeenCalled();
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });
});

describe("처리할 문서 목록의 제품 필터", () => {
  function Search() {
    return <p>주소 {useLocation().search}</p>;
  }

  it("Item Code를 끝까지 치고 목록을 본 뒤 Enter를 누르면 그 제품으로 필터를 건다", async () => {
    const ui = userEvent.setup();
    withClient(
      <MemoryRouter initialEntries={["/stock/receipt"]}>
        <Routes>
          <Route
            path="/stock/receipt"
            element={
              <>
                <PendingDocumentList
                  label="입고할 문서"
                  tradeType={["PURCHASE"]}
                  route="WAREHOUSE"
                  empty="입고할 문서가 없습니다"
                />
                <Search />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    const product = screen.getByRole("combobox", { name: "제품" });
    await ui.type(product, "Q-2");
    const listbox = await screen.findByRole("listbox");
    await vi.waitFor(() =>
      expect(
        within(listbox)
          .getAllByRole("option")
          .map((o) => o.textContent),
      ).toEqual(["Q-2 케이블"]),
    );
    await ui.keyboard("{Enter}");
    await vi.waitFor(() => expect(screen.getByText("주소 ?productId=p2")).toBeInTheDocument());
    await vi.waitFor(() => expect(documentQueries.at(-1)?.get("productId")).toBe("p2"));
    await vi.waitFor(() => expect(product).toHaveValue("Q-2 케이블"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
