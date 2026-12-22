import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";
import { layoutHandlers } from "../../test-handlers";
import { changeTargetPath, describeChange, targetTypeLabel, type ChangeHistory } from "./changes";

const DOC = "0195f0b2-0000-7000-8000-0000000000d1";
const LOAN = "0195f0b2-0000-7000-8000-0000000000d2";
const EQ = "0195f0b2-0000-7000-8000-0000000000e1";
const ALLOC = "0195f0b2-0000-7000-8000-0000000000a1";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: ["STOCK_OPERATE", "RECORD_CORRECT"] as string[],
  mustChangePassword: false,
};
const AUDITOR = { ...ME, permissions: ["AUDIT_VIEW"] };

const BY = { id: ME.id, name: "김감사" };
let seq = 0;
function change(extra: Record<string, unknown>): Record<string, unknown> {
  seq += 1;
  return {
    id: `0195f0b2-0000-7000-8000-${String(seq).padStart(12, "0")}`,
    changedBy: BY,
    changedAt: "2026-12-10T05:00:00+09:00",
    ...extra,
  };
}

const ITEMS = [
  change({
    targetType: "TRADE_DOCUMENT",
    targetId: DOC,
    targetLabel: "PO-1",
    lineNo: 2,
    field: "productId",
    oldValue: "0123 UPS",
    newValue: "0456 PDU",
    reason: "모델 바뀜",
  }),
  change({
    targetType: "TRADE_DOCUMENT",
    targetId: DOC,
    targetLabel: "PO-1",
    field: "deleted",
    newValue: "true",
  }),
  change({
    targetType: "LOAN",
    targetId: LOAN,
    targetLabel: "LN-20261210-000001",
    field: "settlementMethod",
    oldValue: "RETURN_ORIGINAL",
    newValue: "IN_KIND",
  }),
  change({
    targetType: "EQUIPMENT",
    targetId: EQ,
    targetLabel: "0123 UPS · 시리얼 SN-2",
    field: "SERIAL_CORRECTED",
    oldValue: "SN-1",
    newValue: "SN-2",
    reason: "오타",
  }),
  change({
    targetType: "ALLOCATION",
    targetId: ALLOC,
    targetLabel: "0123 UPS → P-1 데이터센터",
    field: "ALLOCATE",
    newValue: "3",
  }),
  change({ targetType: "PERIOD", targetLabel: "2026-11", field: "REOPEN", reason: "늦은 입고" }),
];

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });

let me: Record<string, unknown> = ME;
let urls: URL[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/user/permission", () =>
    ok([
      { code: "STOCK_OPERATE", name: "재고 처리" },
      { code: "AUDIT_VIEW", name: "감사 조회" },
    ]),
  ),
  http.get("*/api/v1/admin/change-history", ({ request }) => {
    const url = new URL(request.url);
    urls.push(url);
    const id = url.searchParams.get("targetId");
    const items = id ? ITEMS.filter((c) => c.targetId === id) : ITEMS;
    return ok({ items, page: 1, size: 50, totalCount: items.length });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  urls = [];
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

const lastUrl = () => urls[urls.length - 1]!;

describe("S-94 변경 이력", () => {
  it("AUDIT_VIEW가 없으면 화면을 보여 주지 않는다", async () => {
    open("/admin/changes");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
    expect(urls).toHaveLength(0);
  });

  it("대상마다 항목·전·후를 읽을 수 있게 보이고, 열 화면이 있는 대상은 링크다", async () => {
    me = AUDITOR;
    open("/admin/changes");
    const table = await screen.findByRole("table", { name: "변경 이력" });
    await within(table).findByText("모델 바뀜");
    const rows = within(table).getAllByRole("row").slice(1);
    const cells = (i: number) =>
      within(rows[i]!)
        .getAllByRole("cell")
        .map((c) => c.textContent);

    expect(cells(0).slice(1)).toEqual([
      "거래 문서 · PO-1",
      "2번 제품",
      "0123 UPS",
      "0456 PDU",
      "모델 바뀜",
      "김감사",
    ]);
    expect(within(rows[0]!).getByRole("link", { name: "PO-1" })).toHaveAttribute(
      "href",
      `/trade-documents/${DOC}`,
    );
    expect(cells(1).slice(2, 5)).toEqual(["삭제", "—", "—"]);
    expect(cells(2).slice(2, 5)).toEqual(["정산 방식", "원물 반환", "현물"]);
    expect(within(rows[3]!).getByRole("link", { name: "0123 UPS · 시리얼 SN-2" })).toHaveAttribute(
      "href",
      `/equipment/${EQ}`,
    );
    expect(cells(3).slice(2, 6)).toEqual(["시리얼 수정", "SN-1", "SN-2", "오타"]);
    // 배정·마감은 한 건을 여는 화면이 없다.
    expect(within(rows[4]!).queryByRole("link")).not.toBeInTheDocument();
    expect(cells(4).slice(1, 5)).toEqual(["배정 · 0123 UPS → P-1 데이터센터", "배정", "—", "3"]);
    expect(cells(5).slice(1, 3)).toEqual(["마감 · 2026-11", "마감 해제"]);
  });

  it("수량 항목만 천 단위 쉼표를 넣고, 메모와 문서 번호의 숫자는 그대로 둔다", () => {
    const shown = (field: string) => {
      const { before, after } = describeChange({ field, newValue: "1200" } as ChangeHistory);
      expect(before).toBe("—");
      return after;
    };
    for (const field of [
      "quantity",
      "closedQuantity",
      "openingFulfilledQuantity",
      "ALLOCATE",
      "CHANGE",
      "RELEASE",
      "MOVE_OUT",
      "MOVE_IN",
    ]) {
      expect(shown(field), field).toBe("1,200");
    }
    for (const field of ["note", "lineNote", "documentNo", "itemCode", "SERIAL_CORRECTED"]) {
      expect(shown(field), field).toBe("1200");
    }
  });

  it("계정·역할·제품의 값을 이름으로 읽게 보인다(MS10)", async () => {
    const names = new Map([
      ["STOCK_OPERATE", "재고 처리"],
      ["AUDIT_VIEW", "감사 조회"],
    ]);
    expect(
      describeChange(
        {
          field: "permissions",
          oldValue: "STOCK_OPERATE",
          newValue: "AUDIT_VIEW,STOCK_OPERATE",
        } as ChangeHistory,
        names,
      ),
    ).toEqual({ item: "권한", before: "재고 처리", after: "감사 조회, 재고 처리" });
    // 이름을 못 읽었으면 코드 그대로다.
    expect(describeChange({ field: "permissions", newValue: "X_NEW" } as ChangeHistory).after).toBe(
      "X_NEW",
    );
    expect(
      describeChange({
        field: "serialManaged",
        oldValue: "false",
        newValue: "true",
      } as ChangeHistory),
    ).toEqual({ item: "관리 방식", before: "수량으로만 관리", after: "한 대씩 시리얼로 관리" });
    expect(
      describeChange({ field: "roleId", oldValue: "입력자", newValue: "관리자" } as ChangeHistory)
        .item,
    ).toBe("역할");
    expect(targetTypeLabel("USER")).toBe("계정");
    expect(changeTargetPath({ targetType: "USER", targetId: "u1" } as ChangeHistory)).toBe(
      "/admin/users/u1",
    );
  });

  it("대상 종류·검색어·바꾼 날을 주소와 조회 조건으로 넘긴다", async () => {
    me = AUDITOR;
    const ui = userEvent.setup();
    const router = open("/admin/changes");
    await screen.findByRole("table", { name: "변경 이력" });

    await ui.click(screen.getByRole("combobox", { name: "대상" }));
    await ui.click(await screen.findByRole("option", { name: "대차" }));
    await ui.click(await screen.findByRole("option", { name: "마감" }));
    await ui.keyboard("{Escape}");
    await waitFor(() =>
      expect(lastUrl().searchParams.getAll("targetType")).toEqual(["LOAN", "PERIOD"]),
    );

    await ui.type(screen.getByLabelText("문서·대차 번호, 제품, 시리얼, 달"), "LN-2026");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(lastUrl().searchParams.get("keyword")).toBe("LN-2026"));

    await ui.type(screen.getByLabelText("바꾼 날부터"), "2026-12-01{Enter}");
    await waitFor(() => expect(lastUrl().searchParams.get("changedFrom")).toBe("2026-12-01"));
    expect(router.state.location.search).toContain("keyword=LN-2026");
  });

  it("한 대상만 보다가 모든 대상으로 넓힌다", async () => {
    me = AUDITOR;
    const ui = userEvent.setup();
    open(`/admin/changes?targetId=${LOAN}`);
    expect(
      await screen.findByText("대차 LN-20261210-000001의 변경 이력만 봅니다."),
    ).toBeInTheDocument();
    expect(lastUrl().searchParams.get("targetId")).toBe(LOAN);
    await ui.click(screen.getByRole("button", { name: "모든 대상 보기" }));
    await waitFor(() => expect(lastUrl().searchParams.get("targetId")).toBeNull());
    expect(screen.queryByText(/의 변경 이력만 봅니다/)).not.toBeInTheDocument();
  });

  it("프로젝트 상세에서 오면 그 프로젝트의 변경만 부르고 넓힐 수 있다", async () => {
    me = AUDITOR;
    const ui = userEvent.setup();
    open("/admin/changes?projectId=P-1");
    expect(
      await screen.findByText("한 프로젝트의 거래 문서·대차 문서·배정 변경 이력만 봅니다."),
    ).toBeInTheDocument();
    expect(lastUrl().searchParams.get("projectId")).toBe("P-1");
    await ui.click(screen.getByRole("button", { name: "모든 대상 보기" }));
    await waitFor(() => expect(lastUrl().searchParams.get("projectId")).toBeNull());
  });
});
