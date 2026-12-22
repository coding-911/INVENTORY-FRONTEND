import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers, serverMessage } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

const UPS = { id: "0195f0b2-0000-7000-8000-0000000000c1", code: "UPS", name: "UPS" };
const BATTERY = { id: "0195f0b2-0000-7000-8000-0000000000c2", code: "BAT", name: "배터리" };
const OLD = { id: "0195f0b2-0000-7000-8000-0000000000c3", code: "OLD", name: "단종" };
const CATEGORIES = [
  { ...UPS, sortOrder: 1, isActive: true, version: 0 },
  { ...BATTERY, sortOrder: 2, isActive: true, version: 0 },
  { ...OLD, sortOrder: 3, isActive: false, version: 0 },
];
const P1 = "0195f0b2-0000-7000-8000-0000000000b1";
const P2 = "0195f0b2-0000-7000-8000-0000000000b2";

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

function product(id: string, itemCode: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    itemCode,
    productName: `제품 ${itemCode}`,
    category: UPS,
    modelName: "GXT5-3000",
    manufacturer: "Vertiv",
    unit: "EA",
    serialManaged: true,
    isActive: true,
    hasHistory: false,
    createdAt: "2026-12-01T01:00:00Z",
    updatedAt: "2026-12-01T01:00:00Z",
    version: 2,
    ...extra,
  };
}

const LOST = "응답을 받지 못해 처리됐는지 알 수 없습니다. 다시 보내기 전에 결과를 확인해 주세요";

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, data: unknown = null) =>
  HttpResponse.json({ status, code, message: serverMessage(code), data }, { status });

let me: Record<string, unknown> = ME;
let products = [product(P1, "01230850"), product(P2, "01230851", { hasHistory: true })];
let listUrls: URL[] = [];
let categoryUrls: URL[] = [];
let changeCalls = 0;
let lastBody: unknown;

const none = () => ok({ items: [], page: 1, size: 1, totalCount: 0 });

const server = setupServer(
  ...layoutHandlers,
  // 제품 상세 위 사용 현황(U5-12). 여기서는 쓰는 곳이 없다(product-summary.test.tsx).
  http.get("*/api/v1/inventory/stock", none),
  http.get("*/api/v1/project/trade-document", none),
  http.get("*/api/v1/allocation", none),
  http.get("*/api/v1/loan", none),
  http.get("*/api/v1/product/bundle", none),
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/category", ({ request }) => {
    categoryUrls.push(new URL(request.url));
    const isActive = new URL(request.url).searchParams.get("isActive");
    const items = isActive === "true" ? CATEGORIES.filter((c) => c.isActive) : CATEGORIES;
    return ok({ items, page: 1, size: 20, totalCount: items.length });
  }),
  http.get("*/api/v1/product/category/:id", ({ params }) =>
    ok(CATEGORIES.find((c) => c.id === params.id)),
  ),
  http.get("*/api/v1/product", ({ request }) => {
    listUrls.push(new URL(request.url));
    return ok({ items: products, page: 1, size: 50, totalCount: products.length });
  }),
  http.get("*/api/v1/product/:id/change", () => {
    changeCalls++;
    return ok({
      items: [
        {
          id: "0195f0b2-0000-7000-8000-0000000000d1",
          fieldName: "isActive",
          oldValue: "true",
          newValue: "false",
          changedBy: { id: ME.id, name: "박관리" },
          changedAt: "2026-12-02T01:00:00Z",
        },
        {
          id: "0195f0b2-0000-7000-8000-0000000000d2",
          fieldName: "itemCode",
          oldValue: "0123",
          newValue: "01230851",
          reason: "코드 오타",
          changedBy: { id: ME.id, name: "박관리" },
          changedAt: "2026-12-01T01:00:00Z",
        },
      ],
      page: 1,
      size: 20,
      totalCount: 2,
    });
  }),
  http.get("*/api/v1/product/:id", ({ params }) => {
    const found = products.find((p) => p.id === params.id);
    return found ? ok(found) : fail(404, "NOT_FOUND");
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
  server.resetHandlers();
  me = ME;
  products = [product(P1, "01230850"), product(P2, "01230851", { hasHistory: true })];
  listUrls = [];
  categoryUrls = [];
  changeCalls = 0;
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

/** 다른 창에 갔다가 돌아온 것처럼 화면을 다시 읽게 한다. */
function comeBack() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}

const lastListUrl = () => listUrls[listUrls.length - 1]!;

describe("S-20 제품 목록", () => {
  it("권한이 없어도 메뉴와 목록을 보지만 등록 버튼은 없다", async () => {
    open("/products");
    const table = await screen.findByRole("table", { name: "제품 목록" });
    expect(await within(table).findByRole("link", { name: "01230850" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "제품" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "제품 등록" })).not.toBeInTheDocument();
  });

  it("빈 목록은 조건이 있으면 조건 지우기를, 없으면 아직 없다고 알린다(MS2)", async () => {
    products = [];
    const router = open("/products?keyword=없는것");
    const ui = userEvent.setup();
    const table = await screen.findByRole("table", { name: "제품 목록" });
    expect(await within(table).findByText("조건에 맞는 제품이 없습니다.")).toBeInTheDocument();
    await ui.click(within(table).getByRole("button", { name: "조건 지우기" }));
    await waitFor(() => expect(router.state.location.search).not.toContain("keyword"));
    expect(await screen.findByText("아직 등록한 제품이 없습니다.")).toBeInTheDocument();
  });

  it("PRODUCT_MANAGE가 있으면 등록 화면으로 간다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    const router = open("/products");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "제품 등록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/products/new"));
    expect(await screen.findByRole("form", { name: "제품 등록" })).toBeInTheDocument();
  });

  it("검색어·품목군(여러 개)·시리얼·상태·정렬을 주소와 요청에 담는다", async () => {
    const router = open("/products");
    await screen.findByRole("table", { name: "제품 목록" });
    expect(lastListUrl().searchParams.get("page")).toBe("1");
    expect(lastListUrl().searchParams.get("size")).toBe("50");
    const ui = userEvent.setup();

    await ui.type(screen.getByLabelText("Item Code·제품명·모델명"), "GXT");
    await ui.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("keyword")).toBe("GXT"));

    await ui.click(screen.getByRole("combobox", { name: "품목군" }));
    await ui.click(await screen.findByRole("option", { name: "UPS" }));
    // 사용 중지된 품목군도 필터로 고를 수 있다.
    await ui.click(screen.getByRole("option", { name: /단종/ }));
    // 품목군은 서버에서 찾는다(코드·이름).
    await ui.type(screen.getByRole("combobox", { name: "품목군" }), "배터");
    await waitFor(() => expect(categoryUrls.at(-1)?.searchParams.get("keyword")).toBe("배터"));
    await waitFor(() =>
      expect(lastListUrl().searchParams.getAll("categoryId")).toEqual([UPS.id, OLD.id]),
    );
    await ui.keyboard("{Escape}");

    await ui.click(screen.getByRole("combobox", { name: "시리얼 관리" }));
    await ui.click(await screen.findByRole("option", { name: "수량 관리" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("serialManaged")).toBe("false"));

    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "사용 중지" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("isActive")).toBe("false"));

    await ui.click(screen.getByRole("button", { name: "제품명" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("productName,asc"));

    await ui.click(screen.getByRole("button", { name: "등록한 때" }));
    await waitFor(() => expect(lastListUrl().searchParams.get("sort")).toBe("createdAt,desc"));

    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("keyword")).toBe("GXT");
    expect(params.getAll("categoryId")).toEqual([UPS.id, OLD.id]);
    expect(params.get("serialManaged")).toBe("false");
  });

  it("주소의 조건으로 목록을 연다 (새로고침·링크)", async () => {
    open(`/products?categoryId=${BATTERY.id}&isActive=true&serialManaged=true&page=3`);
    await screen.findByRole("table", { name: "제품 목록" });
    await waitFor(() => expect(listUrls.length).toBeGreaterThan(0));
    const params = lastListUrl().searchParams;
    expect(params.getAll("categoryId")).toEqual([BATTERY.id]);
    expect(params.get("isActive")).toBe("true");
    // 주소의 품목군 id는 한 건 조회로 이름을 보인다.
    expect(await screen.findByRole("button", { name: /배터리/ })).toBeInTheDocument();
    expect(params.get("serialManaged")).toBe("true");
    expect(params.get("page")).toBe("3");
  });
});

describe("S-21 제품 등록", () => {
  it("PRODUCT_MANAGE가 없으면 화면을 보여 주지 않는다", async () => {
    open("/products/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });

  async function fill(itemCode = "00123") {
    const form = await screen.findByRole("form", { name: "제품 등록" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("Item Code *"), itemCode);
    await ui.type(within(form).getByLabelText("제품명 *"), "Liebert GXT5 3kVA");
    await ui.click(within(form).getByRole("combobox", { name: "품목군" }));
    const options = await screen.findAllByRole("option");
    // 사용 중지된 품목군은 고를 수 없다.
    expect(options.map((o) => o.textContent)).toEqual(["UPS", "배터리"]);
    await ui.click(screen.getByRole("option", { name: "배터리" }));
    // 관리 방식은 기본값이 없어 고르지 않으면 등록하지 않는다(MS3).
    await ui.click(within(form).getByRole("button", { name: "등록" }));
    expect(await within(form).findByText("관리 방식을 골라 주세요")).toBeInTheDocument();
    await ui.click(within(form).getByRole("radio", { name: /^한 대씩 시리얼로 관리/ }));
    await ui.click(within(form).getByRole("button", { name: "등록" }));
    return form;
  }

  it("등록하고 상세로 간다. 앞자리 0을 지키고 빈 선택 칸은 빼고 보낸다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    const NEW_ID = "0195f0b2-0000-7000-8000-0000000000e1";
    server.use(
      http.post("*/api/v1/product", async ({ request }) => {
        lastBody = await request.json();
        products = [...products, product(NEW_ID, "00123", { category: BATTERY, version: 0 })];
        return ok(products[products.length - 1], 201);
      }),
    );
    const router = open("/products/new");
    await fill();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/products/${NEW_ID}`));
    expect(lastBody).toEqual({
      itemCode: "00123",
      productName: "Liebert GXT5 3kVA",
      categoryId: BATTERY.id,
      serialManaged: true,
    });
    expect(await screen.findByRole("heading", { name: "00123" })).toBeInTheDocument();
    expect(screen.getByText("00123 제품을 등록했습니다")).toBeInTheDocument();
  });

  it("제품명이 비슷한 제품이 있으면 새 탭 링크로 알리고 막지는 않는다(MS4)", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    products = [product(P1, "01230850", { isActive: false })];
    open("/products/new");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "제품 등록" });
    await ui.type(within(form).getByLabelText("제품명 *"), "제품 0123");
    const notice = await screen.findByRole("status", { name: "비슷한 제품" });
    expect(notice).toHaveTextContent("비슷한 제품 1건이 이미 있습니다");
    const link = within(notice).getByRole("link", { name: "01230850 제품 01230850 (사용 중지)" });
    expect(link).toHaveAttribute("href", `/products/${P1}`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(listUrls.some((u) => u.searchParams.get("keyword") === "제품 0123")).toBe(true);
    expect(listUrls.every((u) => !u.searchParams.has("isActive"))).toBe(true);
  });

  it("필수 칸이 비면 보내지 않는다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    open("/products/new");
    const form = await screen.findByRole("form", { name: "제품 등록" });
    await userEvent.setup().click(within(form).getByRole("button", { name: "등록" }));
    expect(await within(form).findByText("Item Code를 넣어 주세요")).toBeInTheDocument();
    expect(within(form).getByText("품목군을 골라 주세요")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();
  });

  it("Item Code가 겹치면 서버 오류 문구를 보여 준다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(http.post("*/api/v1/product", () => fail(400, "PRODUCT_ITEM_CODE_DUPLICATE")));
    open("/products/new");
    const form = await fill("01230850");
    expect(await within(form).findByText("이미 있는 Item Code입니다")).toBeInTheDocument();
  });

  it("등록의 응답을 못 받으면 실패라고 하지 않고 먼저 확인하게 한다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(http.post("*/api/v1/product", () => HttpResponse.error()));
    open("/products/new");
    const form = await fill();
    expect(await within(form).findByText(LOST)).toBeInTheDocument();
  });
});

describe("S-22 제품 상세", () => {
  it("권한이 없으면 보기만 한다: 입력 칸 대신 정보 격자이고 저장·사용 중지·삭제·변경 이력이 없다", async () => {
    open(`/products/${P1}`);
    const info = await screen.findByLabelText("제품 정보");
    expect(screen.queryByRole("form", { name: "제품 정보" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(info).getByText("제품 01230850")).toBeInTheDocument();
    expect(within(info).getByText("UPS")).toBeInTheDocument();
    expect(within(info).getByText("한 대씩 시리얼로 관리")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "01230850 사용 중지" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "01230850 삭제" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "제품 변경 이력" })).not.toBeInTheDocument();
    expect(changeCalls).toBe(0);
  });

  it("바꾼 칸만 받은 version과 함께 보낸다. 비운 선택 칸은 빈 문자열이다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...products[0], productName: "새 이름", modelName: undefined, version: 3 });
      }),
    );
    open(`/products/${P1}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    await ui.clear(within(form).getByLabelText("제품명 *"));
    await ui.type(within(form).getByLabelText("제품명 *"), "새 이름");
    await ui.clear(within(form).getByLabelText("모델명"));
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({ productName: "새 이름", modelName: "", version: 2 }),
    );
  });

  it("다른 사람이 먼저 고쳤으면 최신 내용을 다시 불러온다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(http.patch("*/api/v1/product/:id", () => fail(409, "VERSION_CONFLICT")));
    open(`/products/${P1}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("제조사"), " Korea");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText("다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요"),
    ).toBeInTheDocument();

    products = [{ ...products[0]!, manufacturer: "Vertiv Co.", version: 5 }, products[1]!];
    await ui.click(screen.getByRole("button", { name: "최신 내용 다시 보기" }));
    await waitFor(() => expect(within(form).getByLabelText("제조사")).toHaveValue("Vertiv Co."));
  });

  it("넣던 값이 있으면 다시 읽어 와도 그대로 두고, 폼을 채운 때의 version으로 저장해 충돌로 안다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        return fail(409, "VERSION_CONFLICT");
      }),
    );
    open(`/products/${P1}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("제조사"), " Korea");

    // 다른 사람이 Item Code를 고쳤고, 화면에 돌아와 다시 받아 온다.
    products = [product(P1, "0777", { version: 3 }), products[1]!];
    comeBack();
    expect(await screen.findByRole("heading", { name: "0777" })).toBeInTheDocument();
    expect(within(form).getByLabelText("제조사")).toHaveValue("Vertiv Korea");
    expect(within(form).getByLabelText("Item Code *")).toHaveValue("01230850");

    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await ui.click(await within(form).findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(lastBody).toEqual({ manufacturer: "Vertiv Korea", version: 2 });
    await waitFor(() => expect(within(form).getByLabelText("Item Code *")).toHaveValue("0777"));
    expect(within(form).getByLabelText("제조사")).toHaveValue("Vertiv");
    expect(within(form).getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("넣던 값이 있는 채 이 화면에서 사용 중지해도 그 값을 새 version으로 저장하고, 이어서 또 고친다", async () => {
    me = withPermissions("PRODUCT_MANAGE", "MASTER_MANAGE");
    server.use(
      http.post("*/api/v1/product/:id/deactivate", () => {
        products = [{ ...products[0]!, isActive: false, version: 3 }, products[1]!];
        return ok(products[0]);
      }),
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        const { version, ...changes } = lastBody as { version: number };
        products = [{ ...products[0]!, ...changes, version: version + 1 }, products[1]!];
        return ok(products[0]);
      }),
    );
    open(`/products/${P1}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("제조사"), " Korea");
    await ui.click(screen.getByRole("button", { name: "01230850 사용 중지" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "01230850 다시 사용" })).toBeInTheDocument();

    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await screen.findByText("01230850 제품을 저장했습니다")).toBeInTheDocument();
    expect(lastBody).toEqual({ manufacturer: "Vertiv Korea", version: 3 });
    await ui.type(within(form).getByLabelText("모델명"), "-B");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toEqual({ modelName: "GXT5-3000-B", version: 4 }));
  });

  it("삭제의 응답을 못 받으면 닫을 때 다시 읽어 없는 제품으로 보인다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(
      http.delete("*/api/v1/product/:id", () => {
        products = [products[1]!];
        return HttpResponse.error();
      }),
    );
    open(`/products/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByText(LOST)).toBeInTheDocument();
    expect(screen.queryByText("없거나 삭제된 제품입니다.")).not.toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("없거나 삭제된 제품입니다.")).toBeInTheDocument();
  });

  it("사용 중지는 연 때의 version으로 보내고, 충돌하면 최신 내용 다시 보기 뒤 새 version으로 보낸다", async () => {
    me = withPermissions("MASTER_MANAGE");
    server.use(
      http.post("*/api/v1/product/:id/deactivate", async ({ request }) => {
        lastBody = await request.json();
        return (lastBody as { version: number }).version === products[0]!.version
          ? ok(products[0])
          : fail(409, "VERSION_CONFLICT");
      }),
    );
    open(`/products/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 사용 중지" }));
    let dialog = await screen.findByRole("dialog", { name: "01230850 사용 중지" });
    products = [product(P1, "0777", { version: 3 }), products[1]!];
    comeBack();
    await screen.findByRole("heading", { name: "0777", hidden: true });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await ui.click(await within(dialog).findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(lastBody).toEqual({ version: 2 });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await ui.click(screen.getByRole("button", { name: "0777 사용 중지" }));
    dialog = await screen.findByRole("dialog", { name: "0777 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(lastBody).toEqual({ version: 3 }));
  });

  it("이력 있는 제품: 시리얼 관리는 잠기고, RECORD_CORRECT 없이는 Item Code도 잠기며 삭제 대신 사용 중지를 안내한다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    open(`/products/${P2}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    expect(within(form).getByRole("radio", { name: /^한 대씩 시리얼로 관리/ })).toBeDisabled();
    expect(within(form).getByLabelText("Item Code *")).toBeDisabled();
    expect(within(form).getByLabelText("제품명 *")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "01230851 삭제" })).not.toBeInTheDocument();
    expect(screen.getByText(/처리 기록이 있는 제품은 지울 수 없습니다/)).toBeInTheDocument();
  });

  it("이력 있는 제품의 Item Code는 RECORD_CORRECT로 바꾸고 사유를 함께 보낸다", async () => {
    me = withPermissions("PRODUCT_MANAGE", "RECORD_CORRECT");
    server.use(
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...products[1], itemCode: "01230852", version: 3 });
      }),
    );
    open(`/products/${P2}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    const itemCode = within(form).getByLabelText("Item Code *");
    expect(itemCode).toBeEnabled();
    expect(within(form).queryByLabelText(/^Item Code 변경 사유/)).not.toBeInTheDocument();
    await ui.clear(itemCode);
    await ui.type(itemCode, "01230852");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(form).findByText("사유를 넣어 주세요")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();

    await ui.type(within(form).getByLabelText("Item Code 변경 사유 *"), "코드 오타");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({ itemCode: "01230852", reason: "코드 오타", version: 2 }),
    );
  });

  it("이력 있는 제품의 단위는 RECORD_CORRECT로 바꾸고 사유를 함께 보낸다 (CP12)", async () => {
    me = withPermissions("PRODUCT_MANAGE", "RECORD_CORRECT");
    server.use(
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        return ok({ ...products[1], unit: "BOX", version: 3 });
      }),
    );
    open(`/products/${P2}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    const unit = within(form).getByLabelText("단위 *");
    await ui.clear(unit);
    await ui.type(unit, "BOX");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(form).findByText("사유를 넣어 주세요")).toBeInTheDocument();
    expect(lastBody).toBeUndefined();

    await ui.type(within(form).getByLabelText("단위 변경 사유 *"), "표기");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(lastBody).toEqual({ unit: "BOX", reason: "표기", version: 2 }));
  });

  it("이력 있는 제품의 단위는 기록 정정 권한이 없으면 잠근다 (CP12)", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    open(`/products/${P2}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    expect(within(form).getByLabelText("단위 *")).toBeDisabled();
  });

  it("연 사이 처리 기록이 생겨 서버가 사유를 요구하면 사유 칸과 그 오류를 보여 준다", async () => {
    me = withPermissions("PRODUCT_MANAGE", "RECORD_CORRECT");
    server.use(
      http.patch("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        products = [product(P1, "01230850", { hasHistory: true })];
        if ((lastBody as { reason?: string }).reason) return ok(products[0]);
        return HttpResponse.json(
          {
            status: 400,
            code: "VALIDATION_FAILED",
            message: "입력 내용을 확인해 주세요",
            data: { errors: [{ field: "reason", code: "REQUIRED", message: "사유가 필요합니다" }] },
          },
          { status: 400 },
        );
      }),
    );
    open(`/products/${P1}`);
    const form = await screen.findByRole("form", { name: "제품 정보" });
    const ui = userEvent.setup();
    await ui.type(within(form).getByLabelText("Item Code *"), "9");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    expect(await within(form).findByText("사유가 필요합니다")).toBeInTheDocument();
    await ui.type(within(form).getByLabelText("Item Code 변경 사유 *"), "코드 오타");
    await ui.click(within(form).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(lastBody).toEqual({ itemCode: "012308509", reason: "코드 오타", version: 2 }),
    );
  });

  it("확인을 받고 지운 뒤 목록으로 돌아간다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(
      http.delete("*/api/v1/product/:id", async ({ request }) => {
        lastBody = await request.json();
        products = products.filter((p) => p.id !== P1);
        return ok(null);
      }),
    );
    const router = open(`/products/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 삭제" });
    expect(lastBody).toBeUndefined();
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/products"));
    expect(lastBody).toEqual({ version: 2 });
    const table = await screen.findByRole("table", { name: "제품 목록" });
    await waitFor(() => expect(within(table).queryByText("01230850")).not.toBeInTheDocument());
  });

  it("MASTER_MANAGE: 남은 양이 있으면 사용 중지를 막고 그 양을 보여 준다", async () => {
    me = withPermissions("MASTER_MANAGE");
    server.use(
      http.post("*/api/v1/product/:id/deactivate", () =>
        fail(400, "PRODUCT_IN_USE", {
          details: {
            stockQuantity: 1502,
            openDocumentLines: 1,
            activeAllocations: 0,
            openLoanQuantity: 0,
          },
        }),
      ),
    );
    open(`/products/${P1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "01230850 사용 중지" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    expect(
      await within(dialog).findByText("남은 재고·문서·배정·대차가 있어 사용 중지할 수 없습니다"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("남은 재고 1,502")).toBeInTheDocument();
    expect(within(dialog).getByText("진행 중인 거래 문서 품목 1")).toBeInTheDocument();
    expect(within(dialog).queryByText(/배정 0/)).not.toBeInTheDocument();
  });

  it("MASTER_MANAGE: 사용 중지하면 다시 사용 버튼으로 바뀐다. PRODUCT_MANAGE 없이는 칸을 고칠 수 없다", async () => {
    me = withPermissions("MASTER_MANAGE");
    server.use(
      http.post("*/api/v1/product/:id/deactivate", async ({ request }) => {
        lastBody = await request.json();
        products = [{ ...products[0]!, isActive: false, version: 3 }, products[1]!];
        return ok(products[0]);
      }),
    );
    open(`/products/${P1}`);
    await screen.findByLabelText("제품 정보");
    expect(screen.queryByRole("form", { name: "제품 정보" })).not.toBeInTheDocument();
    const ui = userEvent.setup();
    await ui.click(screen.getByRole("button", { name: "01230850 사용 중지" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    expect(await screen.findByRole("button", { name: "01230850 다시 사용" })).toBeInTheDocument();
    expect(lastBody).toEqual({ version: 2 });
  });

  it("AUDIT_VIEW: 변경 이력을 보여 준다", async () => {
    me = withPermissions("AUDIT_VIEW");
    open(`/products/${P2}`);
    const table = await screen.findByRole("table", { name: "제품 변경 이력" });
    await within(table).findByText("코드 오타");
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("사용 여부사용사용 중지");
    expect(rows[1]).toHaveTextContent("박관리");
    expect(rows[2]).toHaveTextContent("Item Code012301230851코드 오타");
  });

  it("변경 이력이 한 쪽을 넘으면 쪽을 넘긴다", async () => {
    me = withPermissions("AUDIT_VIEW");
    const pages: (string | null)[] = [];
    server.use(
      http.get("*/api/v1/product/:id/change", ({ request }) => {
        const page = new URL(request.url).searchParams.get("page");
        pages.push(page);
        const change = { fieldName: "itemCode", changedAt: "2026-12-01T01:00:00Z" };
        return ok({
          items: [{ ...change, id: `change-${page}`, reason: `${page}쪽 사유` }],
          page: Number(page),
          size: 20,
          totalCount: 21,
        });
      }),
    );
    open(`/products/${P2}`);
    expect(await screen.findByText("1쪽 사유")).toBeInTheDocument();
    expect(screen.getByText("총 21건")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "2쪽" }));
    expect(await screen.findByText("2쪽 사유")).toBeInTheDocument();
    expect(pages).toEqual(["1", "2"]);
  });

  it("없는 제품이면 안내한다", async () => {
    open("/products/0195f0b2-0000-7000-8000-00000000ffff");
    expect(await screen.findByText("없거나 삭제된 제품입니다.")).toBeInTheDocument();
  });
});

describe("S-21·S-22 넣던 값을 두고 떠나기", () => {
  it.each([
    { name: "등록", path: "/products/new" },
    { name: "수정", path: `/products/${P1}` },
  ])("$name: Enter로는 보내지 않고, 넣던 값이 있으면 떠나기 전에 묻는다", async (c) => {
    me = withPermissions("PRODUCT_MANAGE");
    const router = open(c.path);
    const ui = userEvent.setup();
    const field = await screen.findByLabelText("제조사");
    await ui.type(field, "{Enter}");
    expect(screen.queryByText("품목군을 골라 주세요")).not.toBeInTheDocument();
    await ui.type(field, " Korea");
    await ui.click(screen.getByRole("link", { name: "← 제품 목록" }));
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
    expect(router.state.location.pathname).toBe(c.path);
    await ui.click(within(dialog).getByRole("button", { name: "저장하지 않고 나가기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/products"));
  });

  it("저장한 뒤에는 묻지 않고, 넣던 값이 있어도 삭제하면 바로 목록으로 간다", async () => {
    me = withPermissions("PRODUCT_MANAGE");
    server.use(
      http.patch("*/api/v1/product/:id", () => {
        products = [product(P1, "01230850", { manufacturer: "Vertiv Korea", version: 3 })];
        return ok(products[0]);
      }),
      http.delete("*/api/v1/product/:id", () => ok(null)),
    );
    const router = open(`/products/${P1}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("제조사"), " Korea");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await screen.findByText("01230850 제품을 저장했습니다");
    await ui.click(screen.getByRole("link", { name: "← 제품 목록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/products"));

    await ui.click(await screen.findByRole("link", { name: "01230850" }));
    await ui.type(await screen.findByLabelText("제조사"), " 2");
    await ui.click(screen.getByRole("button", { name: "01230850 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "01230850 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/products"));
    expect(await screen.findByText("01230850 제품을 삭제했습니다")).toBeInTheDocument();
  });
});
