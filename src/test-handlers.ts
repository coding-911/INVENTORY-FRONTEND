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
  // S-31 진행표. 기본은 문서가 없다(진행표 테스트는 projectProgress.test.tsx).
  http.get("*/api/v1/dashboard/project/:projectId/progress", ({ params }) =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: {
        project: { id: params.projectId, projectCode: "", projectName: "", isStock: false },
        draftDocumentCount: 0,
        documents: [],
        items: [],
      },
    }),
  ),
  // S-34 처리 기록(최근 5건). 기본은 기록이 없다. 다른 조건의 처리 이력·납품 목록은 화면 테스트가 답하게 넘긴다.
  http.get("*/api/v1/inventory/stock-transaction", ({ request }) => {
    const url = new URL(request.url);
    if (!url.searchParams.get("sourceId") || url.searchParams.get("size") !== "5") return;
    return HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 5, totalCount: 0 },
    });
  }),
  http.get("*/api/v1/delivery", ({ request }) => {
    const url = new URL(request.url);
    const byDocument =
      url.searchParams.get("salesDocumentId") || url.searchParams.get("purchaseDocumentId");
    if (!byDocument || url.searchParams.get("size") !== "5") return;
    return HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 5, totalCount: 0 },
    });
  }),
  // 알림은 쪽으로 더 받는다(page·size). 기본은 알림이 없다.
  http.get("*/api/v1/admin/notification", ({ request }) => {
    const url = new URL(request.url);
    return HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: {
        items: [],
        page: Number(url.searchParams.get("page") ?? 1),
        size: Number(url.searchParams.get("size") ?? 20),
        totalCount: 0,
        unreadCount: 0,
      },
    });
  }),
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

/** 서버의 기본 오류 문구(백엔드 ErrorCode). 화면은 서버 문구를 그대로 보이므로 가짜 응답도 진짜 문구로 답한다. */
const SERVER_MESSAGES: Record<string, string> = {
  DELIVERY_EXCEEDS_REMAINING: "매출 잔량보다 많이 납품할 수 없습니다",
  LOAN_EXCEEDS_REMAINING: "대차 품목의 남은 수량을 넘습니다",
  LOAN_HAS_HISTORY: "받거나 내보내거나 정산한 대차 문서는 삭제할 수 없습니다",
  REVIEW_ALREADY_DECIDED: "이미 처리된 승인·확인 요청입니다",
  TRADE_LINE_REDUCE_BLOCKED: "처리·배정된 수량보다 적게 줄일 수 없습니다",
  ACCOUNT_INACTIVE: "사용 중지된 계정입니다. 관리자에게 문의해 주세요",
  ALLOCATION_EXCEEDS_AVAILABLE: "배정 가능 수량을 넘습니다",
  ALLOCATION_EXCEEDS_REMAINING: "예정 배정이 발주 잔량을 넘습니다",
  CATEGORY_IN_USE: "이 품목군의 제품이 있어 삭제할 수 없습니다",
  CONFIRMATION_REQUIRED: "확인이 필요합니다",
  CURRENCY_CODE_DUPLICATE: "이미 있는 통화입니다",
  FILE_TYPE_NOT_ALLOWED: "PDF·JPG·PNG 파일만 올릴 수 있습니다",
  INTERNAL_ERROR: "서버 오류가 발생했습니다",
  LOGIN_FAILED: "아이디 또는 비밀번호가 맞지 않습니다",
  NOT_FOUND: "대상을 찾을 수 없습니다",
  PARTNER_BIZ_NO_DUPLICATE: "이미 등록된 사업자등록번호입니다",
  PARTNER_HAS_HISTORY: "이력이 있는 거래처는 삭제할 수 없습니다. 사용 중지해 주세요",
  PASSWORD_MISMATCH: "현재 비밀번호가 맞지 않습니다",
  PASSWORD_UNCHANGED: "받은 비밀번호와 다른 비밀번호로 바꿔 주세요",
  PERIOD_INTEGRITY_OPEN: "해결되지 않은 정합성 점검 결과가 있어 마감할 수 없습니다",
  PERIOD_STOCK_COUNT_OPEN: "끝나지 않은 실사가 있어 마감할 수 없습니다",
  PRODUCT_IN_USE: "남은 재고·문서·배정·대차가 있어 사용 중지할 수 없습니다",
  PRODUCT_ITEM_CODE_DUPLICATE: "이미 있는 Item Code입니다",
  REQUEST_KEY_REUSED: "이미 다른 요청에 쓴 키입니다",
  REVERSAL_NOT_ALLOWED: "취소할 수 없는 처리입니다",
  ROLE_IN_USE: "이 역할을 쓰는 계정이 있어 지울 수 없습니다",
  STOCK_COUNT_LOCKED: "실사 중인 위치·제품입니다",
  STOCK_INSUFFICIENT: "재고가 부족합니다",
  UNAUTHENTICATED: "로그인이 필요합니다",
  USER_LAST_ADMIN: "사용 중인 관리자가 한 명은 있어야 합니다",
  USER_LOGIN_ID_DUPLICATE: "이미 있는 로그인 ID입니다",
  VALIDATION_FAILED: "입력 내용을 확인해 주세요",
  VERSION_CONFLICT: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
  WAREHOUSE_IN_USE: "이 창고에 위치가 있어 삭제할 수 없습니다",
};
export const serverMessage = (code: string) => SERVER_MESSAGES[code] ?? "서버 문구";
