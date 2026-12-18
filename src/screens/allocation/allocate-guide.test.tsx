import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";

// S-51 배정하기의 안내: 목적 한 줄, 스탁은 고를 수 없다는 안내, 출처의 뜻, 소유 열의 뜻(U5-4·U5-21).

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김창고",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "WAREHOUSE", name: "창고" },
  permissions: ["STOCK_OPERATE"],
  mustChangePassword: false,
};
const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 3kVA",
  serialManaged: false,
  isActive: true,
};
const PARTNER = { id: "0195f0b2-0000-7000-8000-0000000000f1", partnerName: "한빛전자" };
const PROJECT = {
  id: "0195f0b2-0000-7000-8000-0000000000d1",
  projectCode: "P-2026-000001",
  projectName: "서울 데이터센터",
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: typeof ME = ME;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/allocation/available", () =>
    ok({
      productId: UPS.id,
      availableQuantity: 3,
      owners: [
        { ownerType: "OWN", stockQuantity: 8, allocatedQuantity: 5, availableQuantity: 3 },
        {
          ownerType: "THIRD_PARTY",
          ownerPartner: PARTNER,
          stockQuantity: 2,
          allocatedQuantity: 0,
          availableQuantity: 2,
        },
      ],
      plannedCandidates: [
        {
          tradeLine: {
            id: "0195f0b2-0000-7000-8000-0000000000e8",
            lineNo: 1,
            documentNo: "PO-7",
            partner: PARTNER,
          },
          project: PROJECT,
          remainingQuantity: 10,
          plannedAllocated: 4,
        },
      ],
    }),
  ),
  http.get("*/api/v1/project", () => page([])),
  http.get("*/api/v1/product", () => page([UPS])),
  http.get("*/api/v1/product/:id", () => ok(UPS)),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
});
afterAll(() => server.close());

function open(path: string) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  );
}

describe("S-51 배정하기 안내", () => {
  it("STOCK_OPERATE가 없으면 화면을 보여 주지 않는다", async () => {
    me = { ...ME, permissions: [] };
    open("/allocations/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  it("머리에 하는 일을 한 줄로 보이고, 프로젝트 칸은 스탁을 고를 수 없다고 늘 알린다", async () => {
    open("/allocations/new");
    expect(await screen.findByRole("heading", { name: "배정하기" })).toBeVisible();
    expect(
      screen.getByText(/아직 받지 않은 발주 물량을 프로젝트\(또는 차입 상환\) 몫으로 잡아 둡니다/),
    ).toBeVisible();
    const hint = "진행 중인 프로젝트에만 배정합니다. 스탁은 고를 수 없습니다";
    expect(screen.getByRole("combobox", { name: /프로젝트/ })).toHaveAccessibleDescription(hint);

    // 빠진 칸을 알릴 때는 그 까닭을 보이고, 프로젝트를 고르기 전까지는 안내 대신 까닭이다.
    await userEvent.setup().click(screen.getByRole("button", { name: "배정" }));
    expect(screen.getByRole("combobox", { name: /프로젝트/ })).toHaveAccessibleDescription(
      "프로젝트를 골라 주세요",
    );
  });

  it("출처 라디오 아래에 고른 출처의 뜻을 보인다", async () => {
    open(`/allocations/new?productId=${UPS.id}`);
    const ui = userEvent.setup();
    const source = await screen.findByRole("radiogroup", { name: "배정 출처" });
    expect(source).toHaveAccessibleDescription(/^지금 자사 창고에 있는 정상 재고를 잡아 둡니다/);

    await ui.click(within(source).getByRole("radio", { name: "발주 예정으로" }));
    expect(source).toHaveAccessibleDescription(
      /^아직 받지 않은 확정 발주 품목\(창고 경유\)에 미리 잡아 둡니다.*불량으로 받으면 받은 수량만큼 풀립니다/,
    );
    // 같은 뜻을 표 아래에 한 번 더 적지 않는다.
    expect(screen.getAllByText(/입고하면 보유 재고 배정/)).toHaveLength(1);
  });

  it("소유 열 머리에 타사 소유가 빌려 온 물건이라는 뜻을 단다", async () => {
    open(`/allocations/new?productId=${UPS.id}`);
    const table = await screen.findByRole("table", { name: "소유별 배정 가능 수량" });
    const owner = within(table).getByText("소유");
    expect(owner).toHaveAccessibleDescription(/타사\(업체\)는 그 업체에서 빌려 온 물건/);
    expect(owner).toHaveAccessibleDescription(/원물 반환으로 빌린 것은 납품할 수 없고/);

    owner.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /차입 상환에는 자사 재고만 씁니다/,
    );
    expect(within(table).getByText("타사(한빛전자)")).toBeVisible();
  });
});
