import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import type { Equipment, EquipmentQuery } from "./equipment";
import { useSerialLookupBusy } from "./EquipmentPicker";
import { EquipmentSearchPicker } from "./EquipmentSearchPicker";

// 장비 한 대 고르기의 시리얼 Enter: 목록을 기다리지 않고 똑같은 시리얼을 고르고, 아니면 까닭을 알린다.

const page = (items: unknown[]) =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { items, page: 1, size: 200, totalCount: items.length },
  });
const equipment = (n: number, productId = "p1") => ({
  id: `e${n}-${productId}`,
  serialNo: `SN-${String(n).padStart(3, "0")}`,
  status: "DELIVERED",
  product: { id: productId, itemCode: productId, productName: "UPS" },
});

let stock: (Omit<ReturnType<typeof equipment>, "serialNo"> & { serialNo: string | null })[] = [];
/** Enter로 묻는 조회(200대)는 이것이 풀릴 때까지 답하지 않는다. */
let gate: Promise<void> = Promise.resolve();
let lookups: URL[] = [];
/** 보내기를 누를 때마다 그때 고른 장비. */
let sent: (string | undefined)[] = [];

const server = setupServer(
  http.get("*/api/v1/equipment", async ({ request }) => {
    const url = new URL(request.url);
    const serial = (url.searchParams.get("serialNo") ?? "").toLowerCase();
    if (url.searchParams.get("size") === "200") {
      lookups.push(url);
      await gate;
    }
    return page(stock.filter((e) => (e.serialNo ?? "").toLowerCase().includes(serial)));
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  stock = [];
  gate = Promise.resolve();
  lookups = [];
  sent = [];
});
afterAll(() => server.close());

function Harness({
  query = { status: ["DELIVERED"] },
  exclude,
}: {
  query?: EquipmentQuery;
  exclude?: string[];
}) {
  const [value, setValue] = useState<Equipment | null>(null);
  return (
    <>
      <EquipmentSearchPicker
        label="장비"
        query={query}
        value={value}
        onChange={setValue}
        exclude={exclude}
      />
      <output aria-label="고른 장비">{value?.id}</output>
      <button type="button" disabled={useSerialLookupBusy()} onClick={() => sent.push(value?.id)}>
        보내기
      </button>
    </>
  );
}

function renderPicker(props: Parameters<typeof Harness>[0] = {}, client = createQueryClient()) {
  const ui = (next: typeof props) => (
    <QueryClientProvider client={client}>
      <Harness {...next} />
    </QueryClientProvider>
  );
  const view = render(ui(props));
  return { rerender: (next: typeof props) => view.rerender(ui(next)) };
}

const picked = () => screen.getByRole("status", { name: "고른 장비" });
const send = () => screen.getByRole("button", { name: "보내기" });
const box = () => screen.getByRole("combobox", { name: "장비" });

describe("EquipmentSearchPicker 시리얼 Enter", () => {
  it("스캔하고 칸을 떠나도 시리얼이 똑같은 장비를 고르고, 찾는 동안 보내기를 막는다", async () => {
    stock = [equipment(1), { ...equipment(2), serialNo: "SN-0012" }];
    let release = () => {};
    gate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), "sn-001{Enter}");
    expect(await screen.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await ui.tab();
    expect(box()).not.toHaveFocus();
    release();
    await waitFor(() => expect(picked()).toHaveTextContent("e1-p1"));
    expect(box()).toHaveValue("SN-001");
    expect(send()).toBeEnabled();
    expect(lookups).toHaveLength(1);
  });

  it.each([
    ["찾은 장비가", "SN-002", "e2-p1"],
    ["없다는 까닭이", "SN-999", "SN-999은(는) 납품 완료 장비 중에 없습니다"],
  ])("보내기가 풀리는 순간 %s 이미 보인다", async (_, serial, result) => {
    stock = [equipment(1), equipment(2)];
    let release = () => {};
    gate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), `${serial}{Enter}`);
    expect(send()).toBeDisabled();
    release();
    let shown = "";
    // waitFor는 화면이 바뀔 때마다 바로 본다. 버튼이 풀린 첫 화면을 남긴다.
    await waitFor(() => {
      expect(send()).toBeEnabled();
      shown = document.body.textContent;
    });
    expect(shown).toContain(result);
  });

  it("없거나 다른 줄에서 골랐거나 너무 짧으면 칸 아래에 까닭을 알리고, 다음 스캔이 덮어쓴다", async () => {
    stock = [equipment(1), equipment(2)];
    renderPicker({
      query: { status: ["DELIVERED"], projectId: "prj" },
      exclude: [equipment(2).id],
    });
    const ui = userEvent.setup();
    await ui.type(box(), "SN-999{Enter}");
    expect(
      await screen.findByText("SN-999은(는) 같은 프로젝트의 납품 완료 장비 중에 없습니다"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await ui.keyboard("SN-002{Enter}");
    expect(await screen.findByText("SN-002은(는) 다른 줄에서 이미 골랐습니다")).toBeInTheDocument();
    expect(screen.queryByText(/SN-999은\(는\)/)).not.toBeInTheDocument();
    await ui.keyboard("S1{Enter}");
    expect(await screen.findByText("S1: 시리얼은 3자 이상이어야 찾습니다")).toBeInTheDocument();
    expect(lookups).toHaveLength(2);
    expect(picked()).toBeEmptyDOMElement();
    await ui.keyboard("SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e1-p1"));
    expect(box()).toHaveAttribute("aria-invalid", "false");
  });

  it("같은 시리얼의 장비가 여러 대면 고르지 않고 목록에서 고르게 한다", async () => {
    stock = [equipment(1, "p1"), equipment(1, "p2")];
    renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), "SN-001{Enter}");
    expect(
      await screen.findByText("SN-001 시리얼의 장비가 여러 대입니다. 목록에서 골라 주세요"),
    ).toBeInTheDocument();
    expect(picked()).toBeEmptyDOMElement();
  });

  it("찾는 사이 새로 치면 앞 시리얼의 결과는 버린다", async () => {
    stock = [equipment(1), equipment(2)];
    let release = () => {};
    gate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), "SN-001{Enter}");
    await waitFor(() => expect(send()).toBeDisabled());
    await ui.keyboard("SN-002");
    await waitFor(() => expect(send()).toBeEnabled());
    release();
    await ui.keyboard("{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e2-p1"));
  });

  it("찾는 사이 조건이 바뀌면 보내기를 풀고, 다시 하라고 알린다", async () => {
    stock = [equipment(1)];
    gate = new Promise(() => {});
    const view = renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), "SN-001{Enter}");
    await waitFor(() => expect(send()).toBeDisabled());
    view.rerender({ query: { status: ["DELIVERED"], projectId: "prj" } });
    await waitFor(() => expect(send()).toBeEnabled());
    expect(
      await screen.findByText("SN-001을(를) 찾지 못했습니다. 다시 해 주세요"),
    ).toBeInTheDocument();
    expect(picked()).toBeEmptyDOMElement();
  });

  it("화살표로 고른 항목이 있으면 Enter는 그것을 고른다", async () => {
    stock = [equipment(1), equipment(2)];
    renderPicker();
    const ui = userEvent.setup();
    await ui.click(box());
    await screen.findByRole("option", { name: /SN-002/ });
    await ui.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e2-p1"));
    expect(lookups).toHaveLength(0);
  });

  it("대소문자가 다른 시리얼로 고른 뒤에도 다음 스캔이 덮어쓴다", async () => {
    stock = [equipment(1), equipment(2)];
    renderPicker();
    const ui = userEvent.setup();
    await ui.type(box(), "sn-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e1-p1"));
    expect(box()).toHaveValue("SN-001");
    await ui.keyboard("sn-002{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e2-p1"));
    expect(lookups.map((u) => u.searchParams.get("serialNo"))).toEqual(["sn-001", "sn-002"]);
  });

  it("시리얼 미확인 장비를 고른 칸에서 Enter를 누르면 묻지 않는다", async () => {
    stock = [{ ...equipment(1), serialNo: null }];
    renderPicker();
    const ui = userEvent.setup();
    await ui.click(box());
    await ui.click(await screen.findByRole("option", { name: /미확인/ }));
    await ui.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 50));
    expect(lookups).toHaveLength(0);
    expect(picked()).toHaveTextContent("e1-p1");
    expect(box()).toHaveAttribute("aria-invalid", "false");
  });
});

describe("EquipmentSearchPicker 목록을 불러오지 못하면", () => {
  it("맞는 장비가 없다고 하지 않고, 칸을 다시 열면 다시 읽는다", async () => {
    stock = [equipment(1)];
    let broken = true;
    server.use(
      http.get("*/api/v1/equipment", () => {
        if (!broken) return undefined;
        return HttpResponse.json(
          { status: 400, code: "VALIDATION_FAILED", message: "잘못된 요청입니다", data: null },
          { status: 400 },
        );
      }),
    );
    const client = createQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    renderPicker({}, client);
    const ui = userEvent.setup();
    await ui.click(box());
    expect(
      await screen.findByText("목록을 불러오지 못했습니다. 칸을 닫았다 다시 열어 주세요"),
    ).toBeInTheDocument();
    expect(screen.queryByText("맞는 장비가 없습니다")).not.toBeInTheDocument();
    broken = false;
    await ui.keyboard("{Escape}");
    await ui.click(box());
    expect(await screen.findByRole("option", { name: /SN-001/ })).toBeInTheDocument();
  });
});

describe("EquipmentSearchPicker에 시리얼을 치고 Enter를 누르지 않으면", () => {
  /** SN-001을 고른 칸. 글자가 모두 선택돼 있어 이어서 치면 덮어쓴다. */
  async function open(ui: ReturnType<typeof userEvent.setup>) {
    stock = [equipment(1), equipment(2)];
    renderPicker();
    await ui.type(box(), "SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("e1-p1"));
    lookups = [];
  }

  it("보내기를 눌러도 앞 장비로 보내지 않고 친 시리얼을 찾아 넣은 뒤, 다시 누르면 보낸다", async () => {
    const ui = userEvent.setup({ delay: null });
    await open(ui);
    await ui.keyboard("SN-002");
    await ui.click(send());
    expect(send()).toBeDisabled();
    await waitFor(() => expect(picked()).toHaveTextContent("e2-p1"));
    expect(box()).toHaveValue("SN-002");
    await waitFor(() => expect(send()).toBeEnabled(), { timeout: 3000 });
    expect(sent).toEqual([]);
    await ui.click(send());
    expect(sent).toEqual(["e2-p1"]);
  });

  it("없는 시리얼이면 보내지 않고 까닭을 알린다", async () => {
    const ui = userEvent.setup({ delay: null });
    await open(ui);
    await ui.keyboard("SN-999");
    await ui.click(send());
    expect(
      await screen.findByText("SN-999은(는) 납품 완료 장비 중에 없습니다"),
    ).toBeInTheDocument();
    expect(box()).toHaveValue("SN-001");
    expect(sent).toEqual([]);
  });

  it("목록에서 고르거나, Esc로 목록을 닫거나, 다른 창을 보러 가거나, 고른 장비를 다시 치면 찾지 않는다", async () => {
    const ui = userEvent.setup();
    await open(ui);
    await ui.keyboard("SN-00{Escape}");
    fireEvent.blur(box());
    expect(box()).toHaveValue("SN-00");
    fireEvent.focus(box());
    await ui.keyboard("2");
    await ui.click(await screen.findByRole("option", { name: /SN-002/ }));
    expect(picked()).toHaveTextContent("e2-p1");
    await ui.keyboard("sn-002");
    await ui.click(send());
    expect(sent).toEqual(["e2-p1"]);
    expect(box()).toHaveValue("SN-002");
    expect(lookups).toHaveLength(0);
    expect(box()).toHaveAttribute("aria-invalid", "false");
  });
});
