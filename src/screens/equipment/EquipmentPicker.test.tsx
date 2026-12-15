import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { EquipmentPicker } from "./EquipmentPicker";
import type { Equipment } from "./equipment";

// 장비 고르기의 시리얼 Enter(FM1): 스캔이 겹쳐도 고른 장비를 잃지 않고, 알림이 안내 문구에 가리지 않는다.

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (items: unknown[], totalCount = items.length) =>
  ok({ items, page: 1, size: 200, totalCount });

const P1 = "0195f0b2-0000-7000-8000-0000000000b1";
const L1 = "0195f0b2-0000-7000-8000-0000000000c1";
const L2 = "0195f0b2-0000-7000-8000-0000000000c2";
const equipment = (n: number, location = L1) => ({
  id: `0195f0b2-0000-7000-8000-${String(n).padStart(12, "0")}`,
  serialNo: `SN-${String(n).padStart(3, "0")}`,
  status: "IN_STOCK",
  ownerType: "OWN",
  location,
});

/** 위치마다 보이는 장비. truncated면 목록은 첫 장비만 주고 totalCount는 더 크다(200대에서 잘림). */
let stock: Record<string, ReturnType<typeof equipment>[]> = {};
let truncated = false;
/** 시리얼로 서버에 다시 물을 때 이것이 풀릴 때까지 답하지 않는다(테스트가 순서를 정한다). */
let lookupGate: Promise<void> = Promise.resolve();
let lookups: URL[] = [];
/** 시리얼로 다시 물을 때 연결이 끊긴다. */
let lookupFails = false;
/** 목록이 이만큼 늦게 온다(ms). 그동안 옛 목록이 보인다. */
let listDelay = 0;

const server = setupServer(
  http.get("*/api/v1/equipment", async ({ request }) => {
    const url = new URL(request.url);
    const items = stock[url.searchParams.get("locationId") ?? ""] ?? [];
    const serial = url.searchParams.get("serialNo");
    if (serial) {
      lookups.push(url);
      await lookupGate;
      if (lookupFails) return HttpResponse.error();
      return page(items.filter((e) => e.serialNo.toLowerCase().includes(serial.toLowerCase())));
    }
    if (listDelay) await delay(listDelay);
    return truncated ? page(items.slice(0, 1), items.length) : page(items);
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  stock = {};
  truncated = false;
  lookupGate = Promise.resolve();
  lookups = [];
  lookupFails = false;
  listDelay = 0;
});
afterAll(() => server.close());

function Harness({
  locationId = L1,
  stockCondition = "AVAILABLE",
  helperText,
}: {
  locationId?: string;
  stockCondition?: string;
  helperText?: string;
}) {
  const [value, setValue] = useState<Equipment[]>([]);
  return (
    <>
      <EquipmentPicker
        label="장비"
        productId={P1}
        locationId={locationId}
        stockCondition={stockCondition}
        value={value}
        onChange={setValue}
        helperText={helperText}
      />
      <output aria-label="고른 장비">{value.map((e) => e.serialNo).join(",")}</output>
    </>
  );
}

function renderPicker(props: Parameters<typeof Harness>[0] = {}, client = createQueryClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <Harness {...props} />
    </QueryClientProvider>,
  );
  return {
    rerender: (next: Parameters<typeof Harness>[0]) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Harness {...next} />
        </QueryClientProvider>,
      ),
  };
}

/** 대차 정산 줄처럼 장비와 다른 칸을 한 값으로 들고, 그 렌더의 값과 합쳐 고친다. */
function LineHarness() {
  const [line, setLine] = useState({ equipment: [] as Equipment[], note: "" });
  const update = (change: Partial<typeof line>) => setLine({ ...line, ...change });
  return (
    <>
      <EquipmentPicker
        label="장비"
        productId={P1}
        locationId={L1}
        stockCondition="AVAILABLE"
        value={line.equipment}
        onChange={(equipment) => update({ equipment })}
      />
      <input
        aria-label="메모"
        value={line.note}
        onChange={(e) => update({ note: e.target.value })}
      />
      <output aria-label="고른 장비">{line.equipment.map((e) => e.serialNo).join(",")}</output>
    </>
  );
}

/** 줄 빼기처럼 장비 고르기를 없앨 수 있다. */
function RemovableHarness({ onChange }: { onChange: (value: Equipment[]) => void }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      {shown && (
        <EquipmentPicker
          label="장비"
          productId={P1}
          locationId={L1}
          stockCondition="AVAILABLE"
          value={[]}
          onChange={onChange}
        />
      )}
      <button type="button" onClick={() => setShown(false)}>
        줄 빼기
      </button>
    </>
  );
}

const picked = () => screen.getByRole("status", { name: "고른 장비" });

describe("EquipmentPicker 시리얼 Enter", () => {
  it("부모가 안내 문구를 줘도 고를 수 없는 까닭이 먼저 보인다", async () => {
    stock = { [L1]: [equipment(1)] };
    renderPicker({ helperText: "대여처로 내보낼 장비를 고릅니다" });
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    expect(screen.getByText("대여처로 내보낼 장비를 고릅니다")).toBeInTheDocument();
    await ui.type(box, "SN-999{Enter}");
    expect(await screen.findByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    await ui.type(box, "SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("SN-001"));
    expect(screen.getByText("대여처로 내보낼 장비를 고릅니다")).toBeInTheDocument();
    await ui.type(box, "SN-001{Enter}");
    expect(await screen.findByText("SN-001은(는) 이미 골랐습니다")).toBeInTheDocument();
  });

  it("화살표로 목록을 연 뒤 시리얼을 치면 친 시리얼을 고른다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.click(box);
    await screen.findByRole("option", { name: "SN-001" });
    await ui.keyboard("{ArrowDown}");
    // 클릭하면 목록이 닫혀 강조가 풀리므로, 실제 스캔처럼 클릭 없이 친다.
    await ui.keyboard("SN-002{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent(/^SN-002$/));
  });

  it("목록이 잘렸으면 서버에 넉넉히 묻고, 묻는 사이 다음 스캔을 받아도 둘 다 고른다", async () => {
    stock = { [L1]: [equipment(1), equipment(2), equipment(3)] };
    truncated = true;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    // SN-003은 잘린 목록에 없어 서버에 묻는다. 그 사이 목록에 있는 SN-001을 스캔하고, 다음 시리얼을 치기 시작한다.
    await ui.type(box, "SN-003{Enter}");
    expect(box).toHaveValue("");
    expect(await screen.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
    await ui.type(box, "SN-001{Enter}SN-0");
    await waitFor(() => expect(picked()).toHaveTextContent(/^SN-001$/));
    // 서버가 SN-003을 찾아 답한다. 앞서 고른 SN-001을 잃지 않고, 치던 "SN-0"도 그대로다.
    release();
    await waitFor(() => expect(picked()).toHaveTextContent("SN-001,SN-003"));
    expect(box).toHaveValue("SN-0");
    expect(lookups[0]!.searchParams.get("size")).toBe("200");
  });

  it("위치를 막 바꿔 목록이 아직 옛것이면 옛 위치의 장비를 고르지 않는다", async () => {
    stock = { [L1]: [equipment(1)], [L2]: [equipment(2, L2)] };
    const view = renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    server.use(
      http.get("*/api/v1/equipment", async ({ request }) => {
        const url = new URL(request.url);
        const items = stock[url.searchParams.get("locationId") ?? ""] ?? [];
        const serial = url.searchParams.get("serialNo");
        if (serial) {
          lookups.push(url);
          return page(items.filter((e) => e.serialNo === serial));
        }
        // 새 위치의 목록은 늦게 온다. 그동안 옛 위치 목록이 보인다.
        await delay(1000);
        return page(items);
      }),
    );
    view.rerender({ locationId: L2 });
    await ui.type(box, "SN-001{Enter}");
    expect(await screen.findByText("SN-001은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(lookups.at(-1)!.searchParams.get("locationId")).toBe(L2);
    expect(picked()).toHaveTextContent(/^$/);
  });

  it("서버에 묻는 사이 같은 줄의 다른 칸을 고쳐도 결과가 그 값을 되돌리지 않는다", async () => {
    stock = { [L1]: [equipment(1), equipment(2), equipment(3)] };
    truncated = true;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <LineHarness />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-003{Enter}");
    expect(await screen.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
    const note = screen.getByRole("textbox", { name: "메모" });
    await ui.type(note, "급함");
    release();
    await waitFor(() => expect(picked()).toHaveTextContent(/^SN-003$/));
    expect(note).toHaveValue("급함");
  });

  it("위치·상태가 바뀌면 옛 조건의 알림을 지운다", async () => {
    stock = { [L1]: [equipment(1)], [L2]: [equipment(2, L2)] };
    const view = renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-999{Enter}");
    expect(await screen.findByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    view.rerender({ stockCondition: "DEFECTIVE" });
    expect(screen.queryByText("SN-999은(는) 이 위치·상태에 없습니다")).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
    await ui.type(box, "SN-998{Enter}");
    expect(await screen.findByText("SN-998은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    view.rerender({ stockCondition: "DEFECTIVE", locationId: L2 });
    expect(screen.queryByText("SN-998은(는) 이 위치·상태에 없습니다")).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it("서버에 묻는 사이 위치가 바뀐 뒤 조회가 실패하면 새 위치에 알리지 않는다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)], [L2]: [equipment(3, L2)] };
    truncated = true;
    lookupFails = true;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    const view = renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-002{Enter}");
    expect(await screen.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
    view.rerender({ locationId: L2 });
    release();
    await waitFor(() => expect(screen.queryByText("시리얼을 찾는 중…")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText(/찾지 못했습니다/)).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it("목록이 잘렸으면 3자보다 짧은 시리얼은 서버에 묻지 않고 그 까닭을 알린다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    truncated = true;
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "A1{Enter}");
    expect(
      await screen.findByText(
        "A1은(는) 불러온 목록에 없습니다. 시리얼은 3자 이상이어야 서버에서 찾습니다",
      ),
    ).toBeInTheDocument();
    expect(lookups).toHaveLength(0);
  });

  it("목록을 아직 불러오는 중이면 짧은 시리얼은 서버에 묻지 않고 잠시 뒤 다시 하라고 알린다", async () => {
    stock = { [L1]: [equipment(1)], [L2]: [equipment(2, L2)] };
    const view = renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    listDelay = 1000;
    view.rerender({ locationId: L2 });
    await ui.type(box, "A1{Enter}");
    expect(
      await screen.findByText("목록을 불러오는 중입니다. 잠시 뒤 다시 해 주세요"),
    ).toBeInTheDocument();
    expect(lookups).toHaveLength(0);
  });

  it("서버에 묻는 사이 그 줄을 빼면 결과를 버린다", async () => {
    stock = { [L1]: [equipment(1), equipment(2), equipment(3)] };
    truncated = true;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    const onChange = vi.fn();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RemovableHarness onChange={onChange} />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-003{Enter}");
    expect(await screen.findByText("시리얼을 찾는 중…")).toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "줄 빼기" }));
    expect(screen.queryByRole("combobox", { name: "장비" })).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(lookups).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 400));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("목록을 불러오지 못했으면 짧은 시리얼에 불러오는 중이라 하지 않고 목록을 다시 불러온다", async () => {
    let listRequests = 0;
    server.use(
      http.get("*/api/v1/equipment", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("serialNo")) lookups.push(url);
        else listRequests += 1;
        return HttpResponse.json(
          { status: 500, code: "INTERNAL_ERROR", message: "서버 오류", data: null },
          { status: 500 },
        );
      }),
    );
    const client = createQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    renderPicker({}, client);
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .getAll()
          .some((q) => q.state.status === "error"),
      ).toBe(true),
    );
    await ui.type(box, "A1{Enter}");
    expect(
      await screen.findByText("목록을 불러오지 못해 다시 불러옵니다. 잠시 뒤 다시 해 주세요"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/목록을 불러오는 중입니다/)).not.toBeInTheDocument();
    await waitFor(() => expect(listRequests).toBe(2));
    expect(lookups).toHaveLength(0);
  });
});
