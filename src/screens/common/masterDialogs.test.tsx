import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createQueryClient } from "../../queryClient";
import { routes } from "../../router";

// 기준 정보·장비·프로젝트의 입력 대화상자: 보내는 동안에는 닫을 수 없다(컨벤션 "대화상자 닫기").

const ROLE = { id: "role-2", code: "VIEWER", name: "조회", permissions: [], version: 1 };
const EQUIPMENT = {
  id: "equipment-1",
  serialNo: "SN-1",
  status: "DELIVERED",
  ownerType: "OWN",
  events: [],
  version: 1,
};

const ok = (data: unknown) => HttpResponse.json({ status: 200, code: "OK", message: "", data });
const page = (...items: unknown[]) => ({ items, page: 1, size: 50, totalCount: items.length });

/** 여기 없는 조회는 빈 목록이다. */
const ANSWERS: Record<string, unknown> = {
  "/user/me": {
    id: "user-1",
    loginId: "kim",
    name: "김관리",
    role: { id: "role-1", code: "ADMIN", name: "관리" },
    permissions: [
      "MASTER_MANAGE",
      "PARTNER_MANAGE",
      "DOCUMENT_MANAGE",
      "USER_MANAGE",
      "STOCK_OPERATE",
      "COST_VIEW",
      "COST_EDIT",
    ],
    mustChangePassword: false,
  },
  "/user/role": [ROLE],
  "/user/permission": [],
  "/cost/currency": [{ code: "USD", name: "달러", minorUnit: 2, isActive: true }],
  "/warehouse/location": page({
    id: "location-1",
    locationCode: "A-01",
    locationName: "선반",
    locationType: "INTERNAL",
    warehouse: { id: "warehouse-1", warehouseName: "본사" },
    isActive: true,
    version: 1,
  }),
  "/partner/partner-1": { id: "partner-1", partnerName: "버티브", contacts: [], version: 1 },
  "/project/project-1": {
    id: "project-1",
    projectCode: "P-1",
    projectName: "스탁",
    isStock: true,
    documents: [],
    version: 1,
  },
  "/equipment/equipment-1": EQUIPMENT,
  "/equipment/equipment-1/warranty": { status: "UNKNOWN", changes: [] },
};

let answer: (() => void) | undefined;

const server = setupServer(
  http.get("*/api/v1/*", ({ request }) =>
    ok(ANSWERS[new URL(request.url).pathname.replace("/api/v1", "")] ?? page()),
  ),
  // 등록·수정은 answer를 부를 때까지 기다리다 응답을 잃는다.
  http.all("*/api/v1/*", async () => {
    await new Promise<void>((resolve) => (answer = resolve));
    return HttpResponse.error();
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => (answer = undefined));
afterAll(() => server.close());

interface Case {
  name: string;
  path: string;
  opener: string;
  /** 넣을 칸과 값. */
  type: Record<string, string>;
  /** 고를 칸과 값. */
  pick?: [string, string];
  submit: string;
}

const CASES: Case[] = [
  {
    name: "S-93 통화 추가",
    path: "/admin/currencies",
    opener: "통화 추가",
    type: { "통화 코드": "EUR", 이름: "유로" },
    submit: "추가",
  },
  {
    name: "S-93 통화 이름 바꾸기",
    path: "/admin/currencies",
    opener: "USD 이름 바꾸기",
    type: { 이름: "2" },
    submit: "저장",
  },
  {
    name: "S-92 품목군 추가",
    path: "/admin/categories",
    opener: "품목군 추가",
    type: { 코드: "UPS", 이름: "무정전" },
    submit: "추가",
  },
  {
    name: "S-97 역할 고치기",
    path: "/admin/roles",
    opener: "조회 고치기",
    type: { "역할 이름": "2" },
    submit: "저장",
  },
  {
    name: "S-91 계정 만들기",
    path: "/admin/users",
    opener: "계정 만들기",
    type: {
      "로그인 ID": "lee",
      이름: "이조회",
      "처음 비밀번호": "1234",
      "처음 비밀번호 확인": "1234",
    },
    pick: ["역할", "조회"],
    submit: "만들기",
  },
  {
    name: "S-25 창고 추가",
    path: "/admin/warehouses",
    opener: "창고 추가",
    type: { "창고 코드": "W1", "창고 이름": "본사" },
    submit: "추가",
  },
  {
    name: "S-25 위치 고치기",
    path: "/admin/warehouses?tab=location",
    opener: "A-01 고치기",
    type: { "위치 이름": "2" },
    submit: "저장",
  },
  {
    name: "S-27 담당자 추가",
    path: "/partners/partner-1",
    opener: "담당자 추가",
    type: { 이름: "박담당" },
    submit: "저장",
  },
  {
    name: "S-30 프로젝트 만들기",
    path: "/projects",
    opener: "프로젝트 만들기",
    type: { 프로젝트명: "서울" },
    submit: "만들기",
  },
  {
    name: "S-36 부대비용 넣기",
    path: "/projects/project-1",
    opener: "스탁 부대비용 넣기",
    type: { 금액: "1000" },
    submit: "저장",
  },
  {
    name: "S-46 시리얼·메모 수정",
    path: "/equipment/equipment-1",
    opener: "시리얼·메모 수정",
    type: { 메모: "긁힘" },
    submit: "저장",
  },
  {
    name: "S-46 보증 넣기",
    path: "/equipment/equipment-1",
    opener: "보증 넣기",
    type: { 비고: "계약서" },
    submit: "저장",
  },
  {
    name: "S-46 현장 수리 기록",
    path: "/equipment/equipment-1",
    opener: "현장 수리 기록",
    type: { "고친 내용": "팬 교체" },
    submit: "기록",
  },
];

describe("입력 대화상자 닫기", () => {
  it.each(CASES)("$name: 보내는 동안에는 닫을 수 없고, 응답이 오면 닫는다", async (c) => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [c.path] })} />
      </QueryClientProvider>,
    );
    const ui = userEvent.setup();
    await ui.click(await screen.findByRole("button", { name: c.opener }));
    const dialog = await screen.findByRole("dialog");
    for (const [label, text] of Object.entries(c.type)) {
      await ui.type(within(dialog).getByLabelText(new RegExp(`^${label}( \\*)?$`)), text);
    }
    if (c.pick) {
      await ui.click(within(dialog).getByRole("combobox", { name: c.pick[0] }));
      await ui.click(await screen.findByRole("option", { name: c.pick[1] }));
    }
    await ui.click(within(dialog).getByRole("button", { name: c.submit }));
    await waitFor(() => expect(answer).toBeDefined());
    const cancel = within(dialog).getByRole("button", { name: "취소" });
    expect(cancel).toBeDisabled();

    answer!();
    await waitFor(() => expect(cancel).toBeEnabled());
    await ui.click(cancel);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});
