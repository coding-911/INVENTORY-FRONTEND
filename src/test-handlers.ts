import { http, HttpResponse } from "msw";

/**
 * 로그인한 뒤 모든 화면의 공통 영역(S-03 알림, 메뉴의 승인·확인 대기 건수)이 부르는 API. 화면 테스트의 MSW
 * 서버에 같이 넣는다. 같은 API를 화면 테스트가 따로 답하면 layoutHandlers를 뒤에 둔다(앞의 것이 이긴다).
 */
export const layoutHandlers = [
  // S-34의 증빙 첨부 칸. 기본은 붙은 파일이 없다(첨부 테스트는 attachment.test.tsx).
  http.get("*/api/v1/importing/attachment", () =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 20, totalCount: 0 },
    }),
  ),
  http.get("*/api/v1/admin/notification", () =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 20, totalCount: 0, unreadCount: 0 },
    }),
  ),
  http.get("*/api/v1/admin/review", () =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 1, totalCount: 0 },
    }),
  ),
];

/** 승인자 목록(승인자 고르기). 첫 사람은 화면 테스트의 로그인 사용자(ME)와 같은 id다. */
export const APPROVERS = [
  { id: "0195f0b2-0000-7000-8000-000000000001", name: "김조회" },
  { id: "0195f0b2-0000-7000-8000-0000000000e1", name: "박승인" },
];
export const approverHandler = http.get("*/api/v1/user/approver", () =>
  HttpResponse.json({ status: 200, code: "OK", message: "", data: APPROVERS }),
);

/** 재고 담당자 목록(실사 담당자 고르기). 첫 사람은 화면 테스트의 로그인 사용자(ME)와 같은 id다. */
export const STOCK_OPERATORS = [
  { id: "0195f0b2-0000-7000-8000-000000000001", name: "김조회" },
  { id: "0195f0b2-0000-7000-8000-0000000000e2", name: "최재고" },
];
export const stockOperatorHandler = http.get("*/api/v1/user/stock-operator", () =>
  HttpResponse.json({ status: 200, code: "OK", message: "", data: STOCK_OPERATORS }),
);

/** 월 마감 조회(달 하나). 처리 상세(S-49)가 그 처리 날짜의 달이 마감됐는지 보려고 부른다. 기본은 열린 달이다. */
export const periodClosingHandler = http.get(
  "*/api/v1/inventory/period-closing/:period",
  ({ params }) =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: {
        period: params.period,
        status: "OPEN",
        snapshotVersion: 0,
        closable: false,
        reopenable: false,
        unfinishedCountNos: [],
        events: [],
      },
    }),
);

/** 장비 상세(S-46)가 함께 부르는 보증. 기록이 없는 장비처럼 미확인으로 답한다. */
export const emptyWarrantyHandler = http.get("*/api/v1/equipment/:id/warranty", ({ params }) =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { equipment: { id: params.id }, status: "UNKNOWN", changes: [] },
  }),
);
