import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "./queryClient";
import { routes } from "./router";
import { approverHandler, layoutHandlers } from "./test-handlers";

// 장비 고르기가 있는 처리 폼이 모두 지키는 것: 같은 제품·위치를 다시 골라도 고른 장비가 남고, 시리얼을 서버에서 찾는
// 동안에는 보내지 않는다. 화면 문구는 여기 두지 않고 사례로 받는다(장비 고르기 부품의 문구만 예외).

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 200, totalCount });

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김재고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "R", name: "재고" },
  permissions: ["STOCK_OPERATE", "STOCK_ADJUST"],
  mustChangePassword: false,
};
export const UPS = { id: "p-ups", itemCode: "P-1", productName: "UPS", serialManaged: true };
const PDU = { id: "p-pdu", itemCode: "P-2", productName: "PDU", serialManaged: true };
const place = (locationCode: string) => ({
  id: `l-${locationCode}`,
  locationCode,
  locationName: "선반",
  locationType: "INTERNAL",
  isActive: true,
});
const PLACES = [place("A-01"), place("B-01")];
/** UPS 5대가 남은 거래 문서. */
export const documentOf = (tradeType: "SALES" | "PURCHASE") => ({
  id: "doc",
  documentNo: "D-1",
  documentDate: "2026-12-01",
  tradeType,
  status: "CONFIRMED",
  partner: { id: "pt", partnerName: "고객사" },
  lines: [
    {
      id: "line",
      lineNo: 1,
      product: UPS,
      route: "WAREHOUSE",
      quantity: 5,
      fulfilledQuantity: 0,
      remainingQuantity: 5,
    },
  ],
});
const PICKED = { id: "e1", serialNo: "SN-001", status: "IN_STOCK", ownerType: "OWN" };

type UI = ReturnType<typeof userEvent.setup>;

/**
 * 검색해서 고른다. 고른 값과 다시 열었을 때 목록의 항목이 서로 다른 조회에서 온 것이 되게, 검색한 목록(한 건)이 온 뒤에
 * 누른다.
 */
async function search(ui: UI, label: string, keyword: string) {
  await ui.type(screen.getByRole("combobox", { name: label }), keyword);
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  await ui.click(screen.getByRole("option", { name: new RegExp(`^${keyword}`) }));
}

/** 고른 칸을 다시 열어 같은 것을 또 누른다. */
async function chooseAgain(ui: UI, label: string, keyword: string) {
  // 검색은 입력이 0.3초 멈춘 뒤에 나간다.
  await new Promise((r) => setTimeout(r, 350));
  await ui.click(screen.getByRole("combobox", { name: label }));
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
  await ui.click(screen.getByRole("option", { name: new RegExp(`^${keyword}`) }));
}

interface Case {
  name: string;
  path: string;
  /** 장비를 정하는 칸과 검색어. 순서대로 고른다. */
  fields: [label: string, keyword: string][];
  equipment: string;
  send: string;
  before?: (ui: UI) => Promise<void>;
}

/** answers는 이 화면들만 부르는 조회의 응답(주소 → data). 어디에도 없는 조회는 오류가 난다. */
export function equipmentForms(cases: Case[], answers: Record<string, unknown>) {
  const server = setupServer(
    ...Object.entries(answers).map(([path, data]) => http.get(`*/api/v1${path}`, () => ok(data))),
    ...layoutHandlers,
    approverHandler,
    http.get("*/api/v1/user/me", () => ok(ME)),
    http.get("*/api/v1/product", ({ request }) => {
      const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
      return page([UPS, PDU].filter((p) => p.itemCode.includes(keyword)));
    }),
    http.get("*/api/v1/product/:id", ({ params }) =>
      ok([UPS, PDU].find((p) => p.id === params.id)),
    ),
    http.get("*/api/v1/warehouse/location", ({ request }) => {
      const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
      return page(PLACES.filter((l) => l.locationCode.includes(keyword)));
    }),
    // 목록은 200대에서 잘렸고, 목록에 없는 시리얼을 물으면 답하지 않는다(찾는 중에 멈춘다).
    http.get("*/api/v1/equipment", ({ request }) =>
      new URL(request.url).searchParams.get("serialNo")
        ? new Promise(() => {})
        : page([PICKED], 300),
    ),
    http.get("*/api/v1/allocation", () => page([])),
  );

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterAll(() => server.close());

  describe("장비 고르기가 있는 폼", () => {
    it.each(cases)(
      "$name: 같은 제품·위치를 다시 골라도 장비가 남고, 시리얼을 찾는 동안 보내지 않는다",
      async ({ path, fields, equipment, send, before }) => {
        render(
          <QueryClientProvider client={createQueryClient()}>
            <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
          </QueryClientProvider>,
        );
        // 파일의 첫 화면은 그리는 데 오래 걸릴 수 있다.
        await screen.findByRole("main", {}, { timeout: 5000 });
        const ui = userEvent.setup();
        await before?.(ui);
        await screen.findByRole("combobox", { name: fields[0]![0] });
        for (const [label, keyword] of fields) await search(ui, label, keyword);

        const box = await screen.findByRole("combobox", { name: equipment });
        await waitFor(() => expect(box).toBeEnabled());
        await ui.click(box);
        await screen.findByRole("option", { name: "SN-001" });
        await ui.keyboard("SN-001{Enter}");
        const main = within(screen.getByRole("main"));
        // 고른 장비는 장비 고르기 칸 안의 칩이다(수리 받기의 "수리처에 나가 있는 것" 표에도 같은 시리얼이 있다).
        const picked = () =>
          within(
            screen
              .getByRole("combobox", { name: equipment })
              .closest(".MuiAutocomplete-root") as HTMLElement,
          );
        expect(await picked().findByText("SN-001")).toBeInTheDocument();
        for (const [label, keyword] of fields) {
          await chooseAgain(ui, label, keyword);
          expect(picked().getByText("SN-001")).toBeInTheDocument();
        }

        const button = main.getByRole("button", { name: send });
        expect(button).toBeEnabled();
        await ui.type(screen.getByRole("combobox", { name: equipment }), "SN-002{Enter}");
        expect(await main.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
        await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
        // 막힌 동안에도 Tab이 건너뛰지 않는다.
        expect(button).toBeEnabled();
        button.focus();
        expect(button).toHaveFocus();
      },
      15_000,
    );
  });
}
