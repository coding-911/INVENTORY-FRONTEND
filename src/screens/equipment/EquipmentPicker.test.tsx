import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../queryClient";
import { EquipmentPicker, useSerialLookupBusy } from "./EquipmentPicker";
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
/** 다른 프로젝트(P-9)에 배정된 장비. 배정 목록은 allocationGate가 풀릴 때까지 오지 않는다. */
let allocated: ReturnType<typeof equipment>[] = [];
let allocationGate: Promise<void> = Promise.resolve();
/** 보내기를 누를 때마다 그때 고른 장비. */
let sent: string[] = [];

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
  http.get("*/api/v1/allocation", async () => {
    await allocationGate;
    const project = { id: "other", projectCode: "P-9", projectName: "부산" };
    return page(allocated.map((e) => ({ target: { type: "PROJECT", project }, equipment: e })));
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
  stock = {};
  truncated = false;
  lookupGate = Promise.resolve();
  lookups = [];
  lookupFails = false;
  listDelay = 0;
  allocated = [];
  allocationGate = Promise.resolve();
  sent = [];
});
afterAll(() => server.close());

/** 장비 고르기가 있는 폼의 보내기 버튼. */
function SendButton({ value = [] }: { value?: Equipment[] }) {
  return (
    <button
      type="button"
      disabled={useSerialLookupBusy()}
      onClick={() => sent.push(value.map((e) => e.serialNo).join(","))}
    >
      보내기
    </button>
  );
}

function Harness({
  locationId = L1,
  stockCondition = "AVAILABLE",
  error,
  helperText,
  projectId,
}: {
  locationId?: string;
  stockCondition?: string;
  error?: boolean;
  helperText?: string;
  projectId?: string;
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
        error={error}
        helperText={helperText}
        projectId={projectId}
      />
      <output aria-label="고른 장비">{value.map((e) => e.serialNo).join(",")}</output>
      <SendButton value={value} />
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
      <SendButton />
    </>
  );
}

const picked = () => screen.getByRole("status", { name: "고른 장비" });
const send = () => screen.getByRole("button", { name: "보내기" });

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
    expect(screen.queryByText("대여처로 내보낼 장비를 고릅니다")).not.toBeInTheDocument();
    await ui.click(screen.getByRole("button", { name: "장비 알림 지우기" }));
    expect(screen.getByText("대여처로 내보낼 장비를 고릅니다")).toBeInTheDocument();
    // 알림을 지운 뒤 바로 이어서 스캔할 수 있다.
    expect(box).toHaveFocus();
  });

  it("안 들어간 시리얼은 다음 시리얼을 치거나 골라도 까닭과 함께 남고, 그 시리얼이 들어가면 빠진다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    truncated = true;
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-003{Enter}");
    expect(await screen.findByText("SN-003은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    await ui.type(box, "SN-999{Enter}");
    expect(await screen.findByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    await ui.type(box, "SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("SN-001"));
    await ui.type(box, "SN-0");
    expect(screen.getByText("SN-003은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(screen.getByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();

    // 그 사이 입고돼 다시 스캔하면 들어간다. 앞에서 없다고 한 답을 다시 쓰지 않는다.
    stock = { [L1]: [equipment(1), equipment(2), equipment(3)] };
    await ui.clear(box);
    await ui.type(box, "sn-003{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("SN-001,SN-003"));
    expect(screen.queryByText(/SN-003은\(는\)/)).not.toBeInTheDocument();
    expect(screen.getByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();

    // 장비를 빼도 안 들어간 시리얼은 남는다.
    await ui.keyboard("{Backspace}");
    await waitFor(() => expect(picked()).toHaveTextContent(/^SN-001$/));
    expect(screen.getByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
  });

  it("목록에서 직접 고르면 그 시리얼의 기록만 지운다", async () => {
    let release = () => {};
    const listGate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get("*/api/v1/equipment", async ({ request }) => {
        if (new URL(request.url).searchParams.get("serialNo")) return HttpResponse.error();
        await listGate;
        return page([equipment(1), equipment(2)]);
      }),
    );
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    // 목록이 오기 전이라 서버에 묻고, 그 조회가 실패한다.
    await ui.type(box, "SN-002{Enter}SN-103{Enter}");
    expect(await screen.findByText(/^SN-002을\(를\) 찾지 못했습니다/)).toBeInTheDocument();
    expect(await screen.findByText(/^SN-103을\(를\) 찾지 못했습니다/)).toBeInTheDocument();
    release();
    await ui.click(box);
    await ui.click(await screen.findByRole("option", { name: "SN-002" }));
    expect(picked()).toHaveTextContent(/^SN-002$/);
    expect(screen.queryByText(/^SN-002을\(를\)/)).not.toBeInTheDocument();
    expect(screen.getByText(/^SN-103을\(를\) 찾지 못했습니다/)).toBeInTheDocument();
  });

  it("목록이 다 온 뒤에 들어온 장비도 서버에 물어 고른다", async () => {
    stock = { [L1]: [equipment(1)] };
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await ui.click(box);
    await screen.findByRole("option", { name: "SN-001" });
    stock = { [L1]: [equipment(1), equipment(2)] };
    await ui.type(box, "SN-002{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent(/^SN-002$/));
  });

  it("시리얼 조회의 답이 오지 않으면 시간 제한 뒤에 까닭을 알리고 보내기를 푼다", async () => {
    stock = { [L1]: [equipment(1)] };
    lookupGate = new Promise(() => {});
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await ui.type(box, "SN-002{Enter}");
    expect(
      await screen.findByText("SN-002을(를) 찾지 못했습니다. 다시 해 주세요"),
    ).toBeInTheDocument();
    expect(limit).toHaveBeenCalledWith(10_000);
    await waitFor(() => expect(send()).toBeEnabled());
  });

  it("고른 뒤에 온 배정 목록에서 다른 프로젝트의 장비로 드러나면 그 장비를 빼라고 알린다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    allocated = [equipment(1)];
    let release = () => {};
    allocationGate = new Promise((resolve) => (release = resolve));
    renderPicker({ projectId: "here" });
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await ui.type(box, "SN-002{Enter}SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("SN-002,SN-001"));
    expect(box).toHaveAttribute("aria-invalid", "false");
    release();
    const line = "SN-001은(는) P-9 부산에 배정돼 있습니다. 빼 주세요";
    expect(await screen.findByText(line)).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    await ui.keyboard("{Backspace}");
    expect(screen.queryByText(line)).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it("이미 고른 시리얼이라는 알림은 다음 글자를 치면 지운다", async () => {
    stock = { [L1]: [equipment(1)] };
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-001{Enter}");
    await waitFor(() => expect(picked()).toHaveTextContent("SN-001"));
    await ui.type(box, "SN-001{Enter}");
    expect(await screen.findByText("SN-001은(는) 이미 골랐습니다")).toBeInTheDocument();
    await ui.type(box, "S");
    expect(screen.queryByText("SN-001은(는) 이미 골랐습니다")).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it("부모의 검사 오류가 있어도 안 들어간 시리얼이 함께 보인다", async () => {
    stock = { [L1]: [equipment(1)] };
    renderPicker({ error: true, helperText: "잔량(5)보다 많습니다" });
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-999{Enter}");
    expect(await screen.findByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(screen.getByText("잔량(5)보다 많습니다")).toBeInTheDocument();
  });

  it("Enter로 처리하면 열린 목록을 닫아 칸 아래 알림을 가리지 않고, 다음 글자를 치면 다시 연다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.click(box);
    await screen.findByRole("option", { name: "SN-001" });
    await ui.keyboard("SN-999{Enter}");
    expect(await screen.findByText("SN-999은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-expanded", "false");
    await ui.keyboard("SN-00");
    expect(await screen.findByRole("option", { name: "SN-001" })).toBeInTheDocument();
  });

  it("시리얼을 찾는 동안 보내기를 막고, 장비가 들어가면 푼다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    truncated = true;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    expect(send()).toBeEnabled();
    await ui.type(box, "SN-002{Enter}");
    await waitFor(() => expect(send()).toBeDisabled());
    release();
    await waitFor(() => expect(send()).toBeEnabled());
    expect(picked()).toHaveTextContent(/^SN-002$/);
  });

  it.each([
    ["찾은 장비가", "SN-002", false, "SN-001,SN-002"],
    ["없다는 까닭이", "SN-999", false, "SN-999은(는) 이 위치·상태에 없습니다"],
    ["못 찾았다는 까닭이", "SN-002", true, "SN-002을(를) 찾지 못했습니다. 다시 해 주세요"],
  ])("보내기가 풀리는 순간 %s 이미 보인다", async (_, serial, fails, result) => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    truncated = true;
    lookupFails = fails;
    let release = () => {};
    lookupGate = new Promise((resolve) => (release = resolve));
    renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await ui.click(box);
    await screen.findByRole("option", { name: "SN-001" });
    await ui.keyboard(`SN-001{Enter}${serial}{Enter}`);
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

  it("찾는 사이 위치를 바꾸면 답이 오지 않아도 보내기를 푼다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)], [L2]: [equipment(3, L2)] };
    truncated = true;
    lookupGate = new Promise(() => {});
    const view = renderPicker();
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-002{Enter}");
    await waitFor(() => expect(send()).toBeDisabled());
    view.rerender({ locationId: L2 });
    await waitFor(() => expect(send()).toBeEnabled());
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it("찾는 사이 그 줄을 빼면 답이 오지 않아도 보내기를 푼다", async () => {
    stock = { [L1]: [equipment(1), equipment(2)] };
    truncated = true;
    lookupGate = new Promise(() => {});
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RemovableHarness onChange={() => {}} />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    const box = screen.getByRole("combobox", { name: "장비" });
    await waitFor(() => expect(box).toBeEnabled());
    await ui.type(box, "SN-002{Enter}");
    await waitFor(() => expect(send()).toBeDisabled());
    await ui.click(screen.getByRole("button", { name: "줄 빼기" }));
    await waitFor(() => expect(send()).toBeEnabled());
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
      await screen.findByText("A1: 목록을 불러오는 중입니다. 잠시 뒤 다시 해 주세요"),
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
          { status: 500, code: "INTERNAL_ERROR", message: "서버 오류가 발생했습니다", data: null },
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
    // 칸을 열면 다시 읽고, 또 실패하면 맞는 것이 없다고 하지 않는다.
    await ui.click(box);
    await waitFor(() => expect(listRequests).toBe(2));
    expect(
      await screen.findByText("목록을 불러오지 못했습니다. 칸을 닫았다 다시 열어 주세요"),
    ).toBeInTheDocument();
    await ui.keyboard("A1{Enter}");
    expect(
      await screen.findByText("A1: 목록을 불러오지 못해 다시 불러옵니다. 잠시 뒤 다시 해 주세요"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/목록을 불러오는 중입니다/)).not.toBeInTheDocument();
    await waitFor(() => expect(listRequests).toBe(3));
    expect(lookups).toHaveLength(0);
  });
});

describe("EquipmentPicker에 시리얼을 치고 Enter를 누르지 않으면", () => {
  /** SN-001은 다른 프로젝트 것, SN-002·SN-004는 목록에 있고, SN-003은 목록이 온 뒤에 들어왔다. */
  async function open(ui: ReturnType<typeof userEvent.setup>) {
    stock = { [L1]: [equipment(1), equipment(2), equipment(4)] };
    allocated = [equipment(1)];
    renderPicker({ projectId: "here" });
    const box = screen.getByRole("combobox", { name: "장비" });
    await ui.click(box);
    await screen.findByRole("option", { name: "SN-001 P-9 부산 배정" });
    stock = { [L1]: [equipment(1), equipment(2), equipment(3), equipment(4)] };
    await ui.keyboard("SN-004{Enter}");
    expect(picked()).toHaveTextContent(/^SN-004$/);
    return box;
  }

  // 터치처럼 누름과 뗌 사이에 틈이 없다(mousedown → blur → mouseup → click).
  const tap = () => userEvent.setup({ delay: null });

  it("목록에 있는 장비는 넣어서 함께 보낸다", async () => {
    const ui = tap();
    await open(ui);
    await ui.keyboard("sn-002");
    await ui.click(send());
    expect(sent).toEqual(["SN-004,SN-002"]);
    expect(lookups).toHaveLength(0);
  });

  it("목록에 없는 장비는 보내지 않고 서버에서 찾아 넣은 뒤, 다시 누르면 함께 보낸다", async () => {
    const ui = tap();
    await open(ui);
    await ui.keyboard("SN-003");
    await ui.click(send());
    expect(send()).toBeDisabled();
    await waitFor(() => expect(picked()).toHaveTextContent("SN-004,SN-003"));
    await waitFor(() => expect(send()).toBeEnabled(), { timeout: 3000 });
    expect(sent).toEqual([]);
    await ui.click(send());
    expect(sent).toEqual(["SN-004,SN-003"]);
  });

  it.each([
    ["없는 시리얼", "SN-999", "SN-999은(는) 이 위치·상태에 없습니다"],
    ["서버에 묻지 않는 짧은 글자", "S1", "S1은(는) 이 위치·상태에 없습니다"],
    [
      "다른 프로젝트에 배정된 장비",
      "SN-001",
      "SN-001은(는) P-9 부산에 배정돼 있어 고를 수 없습니다",
    ],
  ])("%s: 바로 누르든 천천히 누르든 보내지 않고 까닭을 알린다", async (_, serial, reason) => {
    const ui = tap();
    const box = await open(ui);
    await ui.keyboard(serial);
    await ui.click(send());
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(box).toHaveValue("");
    await waitFor(() => expect(send()).toBeEnabled(), { timeout: 3000 });

    // 버튼을 떼기 전에 서버가 답해도 그 누름으로는 나가지 않는다.
    await ui.click(screen.getByRole("button", { name: "장비 알림 지우기" }));
    await ui.keyboard(serial);
    await ui.pointer({ target: send(), keys: "[MouseLeft>]" });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("시리얼을 찾는 중…")).not.toBeInTheDocument());
    await ui.pointer({ target: send(), keys: "[/MouseLeft]" });
    expect(sent).toEqual([]);

    // 까닭을 보고 다시 누르면 나간다.
    await waitFor(() => expect(send()).toBeEnabled(), { timeout: 3000 });
    await ui.click(send());
    expect(sent).toEqual(["SN-004"]);
  });

  it("치다 만 글자로 Tab을 누르면 그 글자가 없다고 남고, 돌아와 이어서 고를 수 있다", async () => {
    const ui = userEvent.setup();
    const box = await open(ui);
    await ui.keyboard("SN-0");
    await ui.tab();
    expect(await screen.findByText("SN-0은(는) 이 위치·상태에 없습니다")).toBeInTheDocument();
    expect(box).toHaveValue("");
    await ui.type(box, "SN-002{Enter}");
    expect(picked()).toHaveTextContent("SN-004,SN-002");
  });

  it("목록을 좁히려고 친 글자는 목록에서 마우스로 고르면 찾지 않는다", async () => {
    const ui = userEvent.setup();
    const box = await open(ui);
    await ui.keyboard("002");
    await ui.click(screen.getByRole("option", { name: "SN-002" }));
    expect(picked()).toHaveTextContent("SN-004,SN-002");
    await ui.click(send());
    expect(sent).toEqual(["SN-004,SN-002"]);
    expect(lookups).toHaveLength(0);
    expect(box).toHaveAttribute("aria-invalid", "false");
  });

  it.each<[string, string, (ui: ReturnType<typeof userEvent.setup>) => Promise<unknown>]>([
    ["Esc로 목록을 닫으면", "SN-0", (ui) => ui.keyboard("{Escape}")],
    ["모두 지우기를 누르면", "", (ui) => ui.click(screen.getByRole("button", { name: "Clear" }))],
    [
      "알림 지우기를 누르면",
      "SN-0",
      (ui) => ui.click(screen.getByRole("button", { name: "장비 알림 지우기" })),
    ],
    [
      "다른 창을 보러 가면",
      "SN-0",
      // 창만 떠나면 blur가 나도 activeElement는 그대로다.
      async () => fireEvent.blur(screen.getByRole("combobox", { name: "장비" })),
    ],
  ])("%s 찾지 않는다", async (_, left, act) => {
    const ui = userEvent.setup();
    const box = await open(ui);
    await ui.keyboard("S1{Enter}SN-0");
    await act(ui);
    expect(box).toHaveValue(left);
    await new Promise((r) => setTimeout(r, 50));
    expect(lookups).toHaveLength(0);
    expect(screen.queryByText(/^SN-0은/)).not.toBeInTheDocument();
    expect(send()).toBeEnabled();
  });
});
