import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const W1 = "0195f0b2-0000-7000-8000-0000000000b1";
const W2 = "0195f0b2-0000-7000-8000-0000000000b2";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const P1 = "0195f0b2-0000-7000-8000-0000000000e1";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const MANAGER = { ...ME, permissions: ["MASTER_MANAGE"] };

const MAIN = {
  id: W1,
  warehouseCode: "W-MAIN",
  warehouseName: "본사 창고",
  address: "서울시 강남구",
  isActive: true,
  createdAt: "2026-12-01T01:00:00Z",
  version: 2,
};
const OLD = { ...MAIN, id: W2, warehouseCode: "W-OLD", warehouseName: "옛 창고", isActive: false };

const SHELF = {
  id: L1,
  locationCode: "L-A01",
  locationName: "A구역 1번",
  locationType: "INTERNAL",
  warehouse: { id: W1, warehouseCode: "W-MAIN", warehouseName: "본사 창고" },
  zone: "A",
  rack: "01",
  shelf: "2",
  isActive: true,
  hasHistory: false,
  version: 4,
};
const REPAIR = {
  id: L2,
  locationCode: "L-REP",
  locationName: "한빛 수리",
  locationType: "REPAIR",
  partner: { id: P1, partnerName: "한빛전자" },
  isActive: true,
  hasHistory: true,
  version: 1,
};

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let warehouseUrls: URL[] = [];
let locationUrls: URL[] = [];
let lastBody: unknown;

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/warehouse", ({ request }) => {
    const url = new URL(request.url);
    warehouseUrls.push(url);
    const isActive = url.searchParams.get("isActive");
    return page([MAIN, OLD].filter((w) => isActive === null || String(w.isActive) === isActive));
  }),
  http.get("*/api/v1/warehouse/location", ({ request }) => {
    locationUrls.push(new URL(request.url));
    return page([SHELF, REPAIR]);
  }),
  http.get("*/api/v1/warehouse/:id", ({ params }) =>
    ok([MAIN, OLD].find((w) => w.id === params.id)),
  ),
  http.get("*/api/v1/partner", () =>
    page([{ id: P1, partnerName: "한빛전자", isActive: true, version: 0 }]),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  me = ME;
  warehouseUrls = [];
  locationUrls = [];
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

/** 요청 본문을 받아 두고 정해진 응답을 준다. */
function capture(method: "post" | "patch" | "delete", path: string, respond: () => Response) {
  server.use(
    http[method](path, async ({ request }) => {
      lastBody = await request.json();
      return respond();
    }),
  );
}

describe("S-25 창고 탭", () => {
  it("권한이 없어도 메뉴와 목록을 보지만 등록·고치기 버튼은 없다", async () => {
    open("/");
    await userEvent.click(await screen.findByRole("button", { name: "기준 정보" }));
    await userEvent.click(await screen.findByRole("link", { name: "창고·위치" }));

    const table = await screen.findByRole("table", { name: "창고 목록" });
    // 긴 이름은 줄이고 전체를 title로 보인다.
    expect(await within(table).findByText("본사 창고")).toHaveAttribute("title", "본사 창고");
    expect(within(table).getByText("사용 중지")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "창고 등록" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "W-MAIN 고치기" })).not.toBeInTheDocument();
  });

  it("위치 보기는 그 창고로 필터한 위치 탭을 연다", async () => {
    const router = open("/admin/warehouses");
    await userEvent.click(await screen.findByRole("link", { name: "W-MAIN 위치 보기" }));

    expect(await screen.findByRole("table", { name: "위치 목록" })).toBeInTheDocument();
    expect(router.state.location.search).toBe(`?tab=location&warehouseId=${W1}`);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "창고" })).toHaveValue("W-MAIN 본사 창고"),
    );
    await waitFor(() =>
      expect(locationUrls[locationUrls.length - 1]?.searchParams.get("warehouseId")).toBe(W1),
    );
  });

  it("창고를 등록하고, 고칠 때는 바꾼 칸과 version만 보낸다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/warehouse", () => ok(MAIN, 201));
    open("/admin/warehouses");

    await userEvent.click(await screen.findByRole("button", { name: "창고 등록" }));
    const add = screen.getByRole("form", { name: "창고 등록" });
    // 꼭 넣을 칸이 비었으면 Enter로도 버튼으로도 보내지 않고, 첫 빈 칸으로 간다.
    await userEvent.type(within(add).getByRole("textbox", { name: "창고 이름" }), "새 창고{Enter}");
    expect(within(add).queryByText("코드를 넣어 주세요")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    const code = within(add).getByRole("textbox", { name: "창고 코드" });
    await waitFor(() => expect(code).toHaveFocus());
    expect(lastBody).toBeUndefined();
    await userEvent.type(code, "W-NEW");
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(lastBody).toEqual({
        warehouseCode: "W-NEW",
        warehouseName: "새 창고",
        address: "",
        note: "",
      }),
    );
    expect(await screen.findByText("W-NEW 창고를 등록했습니다")).toBeInTheDocument();

    capture("patch", "*/api/v1/warehouse/:id", () => ok(MAIN));
    await userEvent.click(await screen.findByRole("button", { name: "W-MAIN 고치기" }));
    const edit = screen.getByRole("form", { name: "W-MAIN 고치기" });
    await userEvent.clear(within(edit).getByLabelText("주소"));
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toEqual({ version: 2, address: "" }));
  });

  it("위치가 있는 창고를 지우면 서버 오류를 보여 준다", async () => {
    me = MANAGER;
    capture("delete", "*/api/v1/warehouse/:id", () => fail(400, "WAREHOUSE_IN_USE"));
    open("/admin/warehouses");

    await userEvent.click(await screen.findByRole("button", { name: "W-MAIN 삭제" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "삭제" }));

    expect(
      await within(dialog).findByText("이 창고에 위치가 있어 삭제할 수 없습니다"),
    ).toBeInTheDocument();
    expect(lastBody).toEqual({ version: 2 });
  });

  it("서버가 짚은 오류는 칸 옆에, 붙일 칸이 없으면 알림에 보인다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/warehouse/:id", () =>
      fail(400, "VALIDATION_FAILED", {
        errors: [
          { field: "address", code: "SIZE", message: "주소가 너무 깁니다" },
          { field: "isActive", code: "INVALID", message: "사용 여부를 바꿀 수 없습니다" },
        ],
      }),
    );
    open("/admin/warehouses");
    await userEvent.click(await screen.findByRole("button", { name: "W-MAIN 고치기" }));
    const edit = screen.getByRole("form", { name: "W-MAIN 고치기" });
    await userEvent.type(within(edit).getByLabelText("주소"), " 1길");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    const alert = await within(edit).findByRole("alert");
    expect(alert).toHaveTextContent("사용 여부를 바꿀 수 없습니다");
    expect(alert).not.toHaveTextContent("주소가 너무 깁니다");
    expect(within(edit).getByText("주소가 너무 깁니다")).toBeInTheDocument();
  });
});

// 창고와 위치의 대화상자는 같은 모양이라 함께 본다.
describe.each([
  {
    kind: "창고",
    path: "/admin/warehouses",
    code: "W-MAIN",
    nameLabel: "창고 이름",
    version: 2,
    urls: () => warehouseUrls,
    item: "*/api/v1/warehouse/:id",
  },
  {
    kind: "위치",
    path: "/admin/warehouses?tab=location",
    code: "L-A01",
    nameLabel: "위치 이름",
    version: 4,
    urls: () => locationUrls,
    item: "*/api/v1/warehouse/location/:id",
  },
])("S-25 $kind 대화상자의 오류로 끝난 요청", ({ path, code, nameLabel, version, urls, item }) => {
  it("응답을 못 받으면 먼저 확인하게 하고, 닫을 때 목록을 다시 읽는다", async () => {
    me = MANAGER;
    capture("patch", item, () => HttpResponse.error());
    open(path);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: `${code} 고치기` }));
    const form = screen.getByRole("form", { name: `${code} 고치기` });
    await ui.type(within(form).getByRole("textbox", { name: nameLabel }), " 2");
    const before = urls().length;
    await ui.click(screen.getByRole("button", { name: "저장" }));
    expect(
      await within(form).findByText(/처리됐는지 알 수 없습니다. 다시 보내기 전에/),
    ).toBeInTheDocument();
    expect(urls()).toHaveLength(before);
    await ui.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(urls().length).toBeGreaterThan(before));
  });

  it("다른 사람이 먼저 고쳤으면 저장·삭제 대신 최신 내용 다시 보기를 두고, 누르면 닫고 목록을 다시 읽는다", async () => {
    me = MANAGER;
    capture("patch", item, () => fail(409, "VERSION_CONFLICT"));
    capture("delete", item, () => fail(409, "VERSION_CONFLICT"));
    open(path);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: `${code} 고치기` }));
    await ui.type(
      within(screen.getByRole("form", { name: `${code} 고치기` })).getByRole("textbox", {
        name: nameLabel,
      }),
      " 2",
    );
    let before = urls().length;
    await ui.click(screen.getByRole("button", { name: "저장" }));
    const reload = await screen.findByRole("button", { name: "최신 내용 다시 보기" });
    expect(lastBody).toMatchObject({ version });
    expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    await ui.click(reload);
    await waitFor(() => expect(urls().length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: `${code} 삭제` }));
    const dialog = screen.getByRole("dialog");
    before = urls().length;
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(urls().length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // 다시 열면 앞의 오류 없이 처음부터다.
    await ui.click(screen.getByRole("button", { name: `${code} 삭제` }));
    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "삭제" }),
    ).toBeInTheDocument();
  });

  it.each(["마우스", "Enter"])(
    "최신 내용 다시 보기를 %s로 눌러도 저장을 또 보내지 않고, 다시 열면 최신 값과 저장 버튼이 보인다",
    async (how) => {
      me = MANAGER;
      const row = nameLabel === "창고 이름" ? MAIN : SHELF;
      const nameKey = row === MAIN ? "warehouseName" : "locationName";
      let latest: Record<string, unknown> = row;
      const patches: unknown[] = [];
      server.use(
        http.get(item.replace("/:id", ""), () => page([latest])),
        http.patch(item, async ({ request }) => {
          patches.push(await request.json());
          latest = { ...row, [nameKey]: "남이 고친 이름", version: version + 1 };
          return patches.length === 1 ? fail(409, "VERSION_CONFLICT") : ok(latest);
        }),
      );
      open(path);
      const ui = userEvent.setup();
      await ui.click(await screen.findByRole("button", { name: `${code} 고치기` }));
      await ui.type(screen.getByRole("textbox", { name: nameLabel }), " 2");
      await ui.click(screen.getByRole("button", { name: "저장" }));
      const reload = await screen.findByRole("button", { name: "최신 내용 다시 보기" });
      if (how === "Enter") {
        reload.focus();
        await ui.keyboard("{Enter}");
      } else {
        await ui.click(reload);
      }
      // 같은 버튼이 저장 버튼(submit)으로 바뀌면 브라우저가 이어서 폼을 보낸다.
      expect(reload).not.toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await screen.findByRole("cell", { name: "남이 고친 이름" });
      expect(patches).toHaveLength(1);

      await ui.click(screen.getByRole("button", { name: `${code} 고치기` }));
      const name = screen.getByRole("textbox", { name: nameLabel });
      expect(name).toHaveValue("남이 고친 이름");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await ui.clear(name);
      await ui.type(name, "세 번째");
      await ui.click(screen.getByRole("button", { name: "저장" }));
      await waitFor(() =>
        expect(patches[1]).toEqual({ version: version + 1, [nameKey]: "세 번째" }),
      );
    },
  );
});

describe("S-25 위치 탭", () => {
  it("창고·상대 업체와 구역-랙-선반을 보여 주고 유형으로 필터한다", async () => {
    open("/admin/warehouses?tab=location&locationType=REPAIR&locationType=LOAN_OUT");

    const table = await screen.findByRole("table", { name: "위치 목록" });
    expect(await within(table).findByText("A-01-2")).toBeInTheDocument();
    expect(within(table).getByText("한빛전자")).toHaveAttribute("title", "한빛전자");
    expect(within(table).getByText("A구역 1번")).toHaveAttribute("title", "A구역 1번");
    expect(within(table).getByText("수리처")).toBeInTheDocument();
    expect(locationUrls[0]?.searchParams.getAll("locationType")).toEqual(["REPAIR", "LOAN_OUT"]);
    expect(screen.queryByRole("button", { name: "위치 등록" })).not.toBeInTheDocument();
  });

  it("자사 창고 위치는 사용 중인 창고만 고르고, 외부로 바꾸면 상대 업체를 보낸다", async () => {
    me = MANAGER;
    capture("post", "*/api/v1/warehouse/location", () => ok(SHELF, 201));
    open("/admin/warehouses?tab=location");

    await userEvent.click(await screen.findByRole("button", { name: "위치 등록" }));
    const form = screen.getByRole("form", { name: "위치 등록" });
    await userEvent.type(within(form).getByRole("textbox", { name: "위치 코드" }), "L-NEW");
    await userEvent.type(within(form).getByRole("textbox", { name: "위치 이름" }), "새 위치");
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(await within(form).findByText("창고를 골라 주세요")).toBeInTheDocument();

    await userEvent.click(within(form).getByRole("combobox", { name: "창고" }));
    const options = screen.getByRole("listbox");
    expect(within(options).queryByText("W-OLD 옛 창고")).not.toBeInTheDocument();
    await userEvent.click(within(options).getByText("W-MAIN 본사 창고"));
    await userEvent.type(within(form).getByLabelText("구역"), "B");
    await userEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(lastBody).toMatchObject({
        locationCode: "L-NEW",
        locationType: "INTERNAL",
        warehouseId: W1,
        zone: "B",
      }),
    );
    expect(lastBody).not.toHaveProperty("partnerId");
  });

  it("유형을 외부로 바꾸면 상대 업체를 골라 유형과 함께 보낸다", async () => {
    me = MANAGER;
    capture("patch", "*/api/v1/warehouse/location/:id", () => ok(SHELF));
    open("/admin/warehouses?tab=location");

    await userEvent.click(await screen.findByRole("button", { name: "L-A01 고치기" }));
    const form = screen.getByRole("form", { name: "L-A01 고치기" });
    await userEvent.click(within(form).getByRole("combobox", { name: "유형" }));
    await userEvent.click(within(screen.getByRole("listbox")).getByText("대여처"));
    await userEvent.click(within(form).getByRole("combobox", { name: "상대 업체" }));
    await userEvent.click(await screen.findByRole("option", { name: "한빛전자" }));
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(lastBody).toEqual({ version: 4, locationType: "LOAN_OUT", partnerId: P1 }),
    );
  });

  it("유형만 바꿔도 Esc로 닫지 않는다", async () => {
    me = MANAGER;
    open("/admin/warehouses?tab=location");
    const ui = userEvent.setup();
    // 고친 것이 없으면 Esc로 닫힌다.
    await ui.click(await screen.findByRole("button", { name: "위치 등록" }));
    await screen.findByRole("form", { name: "위치 등록" });
    await ui.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "위치 등록" })).not.toBeInTheDocument(),
    );

    await ui.click(screen.getByRole("button", { name: "위치 등록" }));
    const form = await screen.findByRole("form", { name: "위치 등록" });
    await ui.click(within(form).getByRole("combobox", { name: "유형" }));
    await ui.click(within(screen.getByRole("listbox")).getByText("수리처"));
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 400));
    await ui.keyboard("{Escape}");
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("form", { name: "위치 등록" })).toBeInTheDocument();
    expect(within(form).getByRole("combobox", { name: "유형" })).toHaveTextContent("수리처");
  });

  it("이력이 있는 위치는 유형·상대 업체를 바꿀 수 없다", async () => {
    me = MANAGER;
    open("/admin/warehouses?tab=location");

    await userEvent.click(await screen.findByRole("button", { name: "L-REP 고치기" }));
    const form = screen.getByRole("form", { name: "L-REP 고치기" });

    expect(within(form).getByRole("combobox", { name: "유형" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(within(form).getByRole("combobox", { name: "상대 업체" })).toBeDisabled();
    expect(within(form).getByRole("textbox", { name: "위치 이름" })).toBeEnabled();
  });
});
