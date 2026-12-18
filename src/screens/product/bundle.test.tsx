import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { layoutHandlers } from "../../test-handlers";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

// S-23 구성 묶음 목록, S-24 구성 묶음 상세.

const ME = {
  id: "0195f0b2-0000-7000-8000-000000000001",
  loginId: "kim",
  name: "김조회",
  role: { id: "0195f0b2-0000-7000-8000-0000000000a9", code: "VIEWER", name: "조회" },
  permissions: [] as string[],
  mustChangePassword: false,
};
const withPermissions = (...permissions: string[]) => ({ ...ME, permissions });

const UPS = {
  id: "0195f0b2-0000-7000-8000-0000000000b1",
  itemCode: "01230850",
  productName: "UPS 10kVA",
  isActive: true,
};
const BATTERY = {
  id: "0195f0b2-0000-7000-8000-0000000000b2",
  itemCode: "09990001",
  productName: "배터리",
  isActive: true,
};
const B1 = "0195f0b2-0000-7000-8000-0000000007b1";
const B2 = "0195f0b2-0000-7000-8000-0000000007b2";

function bundle(id: string, bundleCode: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    bundleCode,
    bundleName: `${bundleCode} 세트`,
    isActive: true,
    components: [
      { product: UPS, quantityPerSet: 1 },
      { product: BATTERY, quantityPerSet: 4 },
    ],
    hasHistory: false,
    version: 3,
    ...extra,
  };
}

const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ status, code: "OK", message: "", data }, { status });
const fail = (status: number, code: string, message = "서버 문구", data: unknown = null) =>
  HttpResponse.json({ status, code, message, data }, { status });
const page = (items: unknown[]) => ok({ items, page: 1, size: 50, totalCount: items.length });

let me: Record<string, unknown> = ME;
let bundles = [bundle(B1, "GXE3"), bundle(B2, "GXT5", { hasHistory: true })];
let urls: URL[] = [];
let sent: { method: string; body: unknown }[] = [];

const server = setupServer(
  ...layoutHandlers,
  http.get("*/api/v1/user/me", () => ok(me)),
  http.get("*/api/v1/product/bundle", ({ request }) => {
    urls.push(new URL(request.url));
    return page(bundles);
  }),
  http.get("*/api/v1/product/bundle/:id", ({ params }) => {
    const found = bundles.find((b) => b.id === params.id);
    return found ? ok(found) : fail(404, "NOT_FOUND");
  }),
  http.get("*/api/v1/product/:id", ({ params }) =>
    ok([UPS, BATTERY].find((p) => p.id === params.id)),
  ),
  http.get("*/api/v1/product", ({ request }) => {
    urls.push(new URL(request.url));
    return page([UPS, BATTERY]);
  }),
);

function capture(method: "post" | "patch" | "delete", respond: () => Response) {
  const path = method === "post" ? "*/api/v1/product/bundle" : "*/api/v1/product/bundle/:id";
  server.use(
    http[method](path, async ({ request }) => {
      sent.push({ method, body: await request.json() });
      return respond();
    }),
  );
}

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  focusManager.setFocused(undefined);
  server.resetHandlers();
  me = ME;
  bundles = [bundle(B1, "GXE3"), bundle(B2, "GXT5", { hasHistory: true })];
  urls = [];
  sent = [];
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

async function pickProduct(ui: ReturnType<typeof userEvent.setup>, box: HTMLElement, name: RegExp) {
  await ui.click(within(box).getByRole("combobox", { name: "제품" }));
  await ui.click(await screen.findByRole("option", { name }));
}

describe("S-23 구성 묶음 목록", () => {
  it("권한이 없어도 메뉴와 목록을 보고 구성품을 펼쳐 보지만 등록 버튼은 없다", async () => {
    open("/bundles");
    const table = await screen.findByRole("table", { name: "구성 묶음 목록" });
    expect(await within(table).findByRole("link", { name: "GXE3" })).toHaveAttribute(
      "href",
      `/bundles/${B1}`,
    );
    expect(within(table).getAllByText("UPS 10kVA ×1 · 배터리 ×4")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "구성 묶음" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "구성 묶음 등록" })).not.toBeInTheDocument();
  });

  it("검색어·상태·들어간 제품 조건을 주소와 API에 넣는다", async () => {
    const router = open("/bundles");
    const ui = userEvent.setup();
    await screen.findByRole("table", { name: "구성 묶음 목록" });
    await ui.type(screen.getByLabelText("묶음 코드·묶음명"), "GX{Enter}");
    await waitFor(() => expect(router.state.location.search).toBe("?keyword=GX"));
    await ui.click(screen.getByRole("combobox", { name: "상태" }));
    await ui.click(await screen.findByRole("option", { name: "사용 중지" }));
    await ui.click(screen.getByRole("combobox", { name: "들어간 제품" }));
    await ui.click(await screen.findByRole("option", { name: /배터리/ }));
    await waitFor(() =>
      expect(router.state.location.search).toBe(
        `?isActive=false&keyword=GX&productId=${BATTERY.id}`,
      ),
    );
    const last = urls.filter((u) => u.pathname.endsWith("/bundle")).at(-1)!.searchParams;
    expect(last.get("keyword")).toBe("GX");
    expect(last.get("isActive")).toBe("false");
    expect(last.get("productId")).toBe(BATTERY.id);
  });

  it("주소로 연 들어간 제품 조건은 칸에 제품 이름으로 보인다", async () => {
    open(`/bundles?productId=${BATTERY.id}`);
    await screen.findByRole("table", { name: "구성 묶음 목록" });
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "들어간 제품" })).toHaveValue("09990001 배터리"),
    );
  });

  it("MASTER_MANAGE가 없으면 등록 화면을 보여 주지 않는다", async () => {
    open("/bundles/new");
    expect(await screen.findByText("이 화면을 볼 권한이 없습니다.")).toBeInTheDocument();
  });
});

describe("S-24 구성 묶음 등록", () => {
  it("구성품과 세트당 수량을 넣어 등록하고 상세로 간다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("post", () => ok(bundle(B1, "GXE3"), 201));
    const router = open("/bundles");
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("link", { name: "구성 묶음 등록" }));
    await ui.type(await screen.findByLabelText(/묶음 코드/), "GXE3");
    await ui.type(screen.getByLabelText(/묶음명/), "GXE3 세트");
    await ui.click(screen.getByRole("button", { name: "구성품 추가" }));
    await ui.click(screen.getByRole("button", { name: "구성품 추가" }));
    await pickProduct(ui, screen.getByRole("group", { name: "구성품 1" }), /UPS/);
    const second = screen.getByRole("group", { name: "구성품 2" });
    await pickProduct(ui, second, /배터리/);
    await ui.clear(within(second).getByLabelText("세트당 수량 *"));
    await ui.type(within(second).getByLabelText("세트당 수량 *"), "4");
    await ui.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/bundles/${B1}`));
    expect(await screen.findByText("GXE3 구성 묶음을 등록했습니다")).toBeInTheDocument();
    expect(sent[0]!.body).toEqual({
      bundleCode: "GXE3",
      bundleName: "GXE3 세트",
      components: [
        { productId: UPS.id, quantityPerSet: 1 },
        { productId: BATTERY.id, quantityPerSet: 4 },
      ],
    });
  });

  it("같은 제품을 두 줄로 넣거나 수량이 0이면 보내지 않고, 서버 오류 코드를 알린다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("post", () => fail(409, "BUNDLE_CODE_DUPLICATE", "이미 있는 묶음 코드입니다"));
    open("/bundles/new");
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(/묶음 코드/), "GXE3");
    await ui.type(screen.getByLabelText(/묶음명/), "세트");
    await ui.click(screen.getByRole("button", { name: "구성품 추가" }));
    await ui.click(screen.getByRole("button", { name: "구성품 추가" }));
    await pickProduct(ui, screen.getByRole("group", { name: "구성품 1" }), /UPS/);
    const second = screen.getByRole("group", { name: "구성품 2" });
    await pickProduct(ui, second, /UPS/);
    await ui.clear(within(second).getByLabelText("세트당 수량 *"));
    await ui.type(within(second).getByLabelText("세트당 수량 *"), "0");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(
      await within(second).findByText("이미 넣은 제품입니다. 그 줄의 수량을 고쳐 주세요"),
    ).toBeInTheDocument();
    expect(within(second).getByText("1 이상의 수량을 넣어 주세요")).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await ui.click(screen.getByRole("button", { name: "구성품 2 빼기" }));
    await ui.click(screen.getByRole("button", { name: "등록" }));
    expect(await screen.findByText("이미 있는 묶음 코드입니다")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it("보내는 동안 폼을 막아, 서버가 짚은 줄 번호가 다른 줄을 가리키지 않게 한다", async () => {
    me = withPermissions("MASTER_MANAGE");
    let answer = () => undefined as void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.post("*/api/v1/product/bundle", async () => {
        await answered;
        return fail(409, "BUNDLE_CODE_DUPLICATE", "이미 있는 묶음 코드입니다");
      }),
    );
    open("/bundles/new");
    const ui = userEvent.setup();
    const form = await screen.findByRole("form", { name: "구성 묶음 등록" });
    await ui.type(screen.getByLabelText(/묶음 코드/), "GXE3");
    await ui.type(screen.getByLabelText(/묶음명/), "세트");
    await ui.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(form).toHaveAttribute("inert"));
    answer();
    expect(await screen.findByText("이미 있는 묶음 코드입니다")).toBeInTheDocument();
    expect(form).not.toHaveAttribute("inert");
  });
});

describe("S-24 구성 묶음의 구성품 오류", () => {
  it.each([
    { name: "등록", path: "/bundles/new", method: "post" as const, button: "등록" },
    { name: "수정", path: `/bundles/${B1}`, method: "patch" as const, button: "저장" },
  ])("$name: 서버가 준 구성품 오류를 그 줄의 칸 옆에 보인다", async (c) => {
    me = withPermissions("MASTER_MANAGE");
    capture(c.method, () =>
      fail(400, "VALIDATION_FAILED", "입력 오류", {
        errors: [
          { field: "components[1].productId", code: "INACTIVE", message: "사용 중지된 제품입니다" },
          { field: "components[0].quantityPerSet", code: "INVALID", message: "너무 큽니다" },
          { field: "components", code: "SIZE", message: "너무 많습니다" },
        ],
      }),
    );
    open(c.path);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(/묶음 코드/), "2");
    if (c.method === "post") {
      await ui.type(screen.getByLabelText(/묶음명/), "세트");
      for (const [i, product] of [/UPS/, /배터리/].entries()) {
        await ui.click(screen.getByRole("button", { name: "구성품 추가" }));
        await pickProduct(ui, screen.getByRole("group", { name: `구성품 ${i + 1}` }), product);
      }
    }
    await ui.click(screen.getByRole("button", { name: c.button }));
    const first = screen.getByRole("group", { name: "구성품 1" });
    const second = screen.getByRole("group", { name: "구성품 2" });
    expect(await within(second).findByText("사용 중지된 제품입니다")).toBeInTheDocument();
    expect(within(second).getByRole("combobox", { name: "제품" })).toBeInvalid();
    expect(within(first).getByText("너무 큽니다")).toBeInTheDocument();
    // 붙일 칸이 없는 오류는 안내에 우리말 이름으로 보인다.
    expect(screen.getByText("구성품: 너무 많습니다")).toBeInTheDocument();
  });
});

describe("S-24 넣던 값을 두고 떠나기", () => {
  it.each([
    { name: "등록", path: "/bundles/new" },
    { name: "수정", path: `/bundles/${B1}` },
  ])("$name: Enter로는 보내지 않고, 넣던 값이 있으면 떠나기 전에 묻는다", async (c) => {
    me = withPermissions("MASTER_MANAGE");
    const router = open(c.path);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText(/묶음명/), "새 이름{Enter}");
    await ui.click(screen.getByRole("link", { name: "← 구성 묶음 목록" }));
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 내용이 있습니다" });
    expect(router.state.location.pathname).toBe(c.path);
    expect(sent).toHaveLength(0);
    await ui.click(within(dialog).getByRole("button", { name: "저장하지 않고 나가기" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/bundles"));
  });

  it("저장한 뒤에는 묻지 않고, 넣던 값이 있어도 삭제하면 바로 목록으로 간다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => {
      bundles = [bundle(B1, "GXE3", { note: "메모", version: 4 }), bundles[1]!];
      return ok(bundles[0]);
    });
    capture("delete", () => ok(null));
    const router = open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("비고"), "메모");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await screen.findByText("GXE3 구성 묶음을 저장했습니다");
    await ui.click(screen.getByRole("link", { name: "← 구성 묶음 목록" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/bundles"));

    await ui.click(await screen.findByRole("link", { name: "GXE3" }));
    await ui.type(await screen.findByLabelText("비고"), " 더");
    await ui.click(screen.getByRole("button", { name: "GXE3 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "GXE3 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/bundles"));
    expect(await screen.findByText("GXE3 구성 묶음을 삭제했습니다")).toBeInTheDocument();
  });
});

describe("S-24 구성 묶음 상세", () => {
  it("권한이 없으면 입력 칸 없이 정보와 읽기 전용 구성품 표로 본다(MS7)", async () => {
    open(`/bundles/${B1}`);
    expect(await screen.findByRole("heading", { name: "GXE3" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    const info = screen.getByLabelText("구성 묶음 정보");
    expect(within(info).getByText("묶음명")).toBeInTheDocument();
    const components = screen.getByRole("table", { name: "구성품" });
    expect(within(components).getByRole("link", { name: "01230850" })).toBeInTheDocument();
    expect(within(components).getByText("UPS 10kVA")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "GXE3 삭제" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "구성품 추가" })).not.toBeInTheDocument();
  });

  it("바꾼 칸과 바뀐 구성품 전체를 version과 함께 보낸다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => ok(bundle(B1, "GXE3")));
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    const battery = await screen.findByRole("group", { name: "구성품 2" });
    await ui.clear(within(battery).getByLabelText("세트당 수량 *"));
    await ui.type(within(battery).getByLabelText("세트당 수량 *"), "8");
    await ui.type(screen.getByLabelText("비고"), "2026 구성");
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      version: 3,
      note: "2026 구성",
      components: [
        { productId: UPS.id, quantityPerSet: 1 },
        { productId: BATTERY.id, quantityPerSet: 8 },
      ],
    });
  });

  it("앞 구성품을 빼면 다음 줄의 제품과 수량이 그대로 올라온다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => ok(bundle(B1, "GXE3")));
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "구성품 1 빼기" }));
    const first = within(screen.getByRole("group", { name: "구성품 1" }));
    expect(screen.queryByRole("group", { name: "구성품 2" })).not.toBeInTheDocument();
    expect(first.getByLabelText("세트당 수량 *")).toHaveValue("4");
    await waitFor(() =>
      expect(first.getByRole("combobox", { name: "제품" })).toHaveValue(
        `${BATTERY.itemCode} ${BATTERY.productName}`,
      ),
    );
    await ui.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({
      version: 3,
      components: [{ productId: BATTERY.id, quantityPerSet: 4 }],
    });
  });

  it("저장해도 구성품 칸이 새로 만들어지지 않아 포커스가 남는다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => ok(bundle(B1, "GXE3", { note: "메모", version: 4 })));
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("비고"), "메모");
    const quantity = within(screen.getByRole("group", { name: "구성품 2" })).getByLabelText(
      "세트당 수량 *",
    );
    await ui.click(quantity);
    fireEvent.submit(screen.getByRole("form", { name: "구성 묶음 정보" }));
    await screen.findByText("GXE3 구성 묶음을 저장했습니다");
    expect(quantity).toBeInTheDocument();
    expect(quantity).toHaveFocus();
  });

  it("넣던 값이 있으면 다시 읽어 와도 그대로 두고, 폼을 채운 때의 version으로 저장해 충돌로 안다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => fail(409, "VERSION_CONFLICT"));
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.type(await screen.findByLabelText("비고"), "2026 구성");

    bundles = [bundle(B1, "GXE3-2", { version: 4 }), bundles[1]!];
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(await screen.findByRole("heading", { name: "GXE3-2" })).toBeInTheDocument();
    expect(screen.getByLabelText("비고")).toHaveValue("2026 구성");

    await ui.click(screen.getByRole("button", { name: "저장" }));
    await ui.click(await screen.findByRole("button", { name: "최신 내용 다시 보기" }));
    expect(sent[0]!.body).toEqual({ version: 3, note: "2026 구성" });
    await waitFor(() => expect(screen.getByLabelText(/묶음 코드/)).toHaveValue("GXE3-2"));
    expect(screen.getByLabelText("비고")).toHaveValue("");
  });

  it("삭제의 응답을 못 받으면 먼저 확인하게 하고, 닫을 때 다시 읽는다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("delete", () => {
      bundles = [bundles[1]!];
      return HttpResponse.error();
    });
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "GXE3 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "GXE3 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByText(/처리됐는지 알 수 없습니다/)).toBeInTheDocument();
    await ui.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(await screen.findByText("없거나 삭제된 구성 묶음입니다.")).toBeInTheDocument();
  });

  it("사용 중지는 isActive만 보낸다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("patch", () => ok(bundle(B1, "GXE3", { isActive: false })));
    open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "GXE3 사용 중지" }));
    const dialog = await screen.findByRole("dialog", { name: "GXE3 사용 중지" });
    await ui.click(within(dialog).getByRole("button", { name: "사용 중지" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ version: 3, isActive: false });
  });

  it("납품에 쓴 묶음은 삭제 버튼 없이 사용 중지를 안내한다", async () => {
    me = withPermissions("MASTER_MANAGE");
    open(`/bundles/${B2}`);
    expect(await screen.findByText("납품 기록 있음")).toBeInTheDocument();
    expect(screen.getByText(/납품에 쓴 묶음은 지울 수 없습니다/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "GXT5 삭제" })).not.toBeInTheDocument();
  });

  it("이력 없는 묶음을 version과 함께 지우고 목록으로 간다", async () => {
    me = withPermissions("MASTER_MANAGE");
    capture("delete", () => ok(null));
    const router = open(`/bundles/${B1}`);
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: "GXE3 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "GXE3 삭제" });
    await ui.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/bundles"));
    expect(sent[0]).toEqual({ method: "delete", body: { version: 3 } });
  });
});
