import { http, HttpResponse } from "msw";

/**
 * 로그인한 뒤 모든 화면의 공통 영역(S-03 알림, 메뉴의 승인·확인 대기 건수)이 부르는 API. 화면 테스트의 MSW
 * 서버에 같이 넣는다. 같은 API를 화면 테스트가 따로 답하면 layoutHandlers를 뒤에 둔다(앞의 것이 이긴다).
 */
export const layoutHandlers = [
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

/** 월 마감 목록. 처리 상세(S-49)가 마감된 달인지 보려고 부른다. 기본은 마감된 달이 없다. */
export const periodClosingHandler = http.get("*/api/v1/inventory/period-closing", () =>
  HttpResponse.json({
    status: 200,
    code: "OK",
    message: "",
    data: { cutoverDate: "2026-01-01", openIntegrityCount: 0, periods: [] },
  }),
);
