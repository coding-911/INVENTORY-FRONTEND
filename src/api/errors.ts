/**
 * 서버 오류 코드 → 화면 문구 표 (컨벤션 6절). 화면마다 문구를 따로 쓰지 않는다.
 * 코드는 백엔드 ErrorCode와 같다. 표에 없는 코드는 서버가 준 message를 보여 준다.
 */
export const ERROR_MESSAGES: Record<string, string> = {
  VALIDATION_FAILED: "입력 내용을 확인해 주세요",
  CONFIRMATION_REQUIRED: "확인이 필요합니다",
  FILE_EMPTY: "빈 파일은 올릴 수 없습니다",
  FILE_TOO_LARGE: "파일은 20MB까지 올릴 수 있습니다",
  FILE_TYPE_NOT_ALLOWED: "PDF·JPG·PNG 파일만 올릴 수 있습니다",
  UNAUTHENTICATED: "로그인이 필요합니다",
  LOGIN_FAILED: "아이디 또는 비밀번호가 맞지 않습니다",
  PASSWORD_CHANGE_REQUIRED: "비밀번호를 바꾼 뒤 사용할 수 있습니다",
  ACCOUNT_INACTIVE: "사용 중지된 계정입니다. 관리자에게 문의해 주세요",
  FORBIDDEN: "권한이 없습니다",
  NOT_FOUND: "대상을 찾을 수 없습니다",
  METHOD_NOT_ALLOWED: "지원하지 않는 요청 방식입니다",
  UNSUPPORTED_MEDIA_TYPE: "지원하지 않는 요청 형식입니다",
  VERSION_CONFLICT: "다른 사용자가 먼저 수정했습니다. 다시 불러와 주세요",
  REQUEST_IN_PROGRESS:
    "같은 요청을 아직 처리하고 있습니다. 잠시 뒤 같은 버튼을 다시 누르면 결과를 받습니다",
  // 운영 Nginx가 답한다(로그인 시도 제한, deploy/nginx.conf)
  TOO_MANY_REQUESTS: "요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요",
  // 응답을 못 받은 뒤 내용을 고쳐 같은 키로 보낸 경우다. 키를 바꾸지 않고(work.tsx) 먼저 확인하게 한다.
  REQUEST_KEY_REUSED:
    "앞서 보낸 처리가 이미 반영됐을 수 있습니다. 처리 이력이나 대상 화면에서 먼저 확인해 주세요",
  PASSWORD_MISMATCH: "현재 비밀번호가 맞지 않습니다",
  CURRENCY_CODE_DUPLICATE: "이미 있는 통화입니다",
  CURRENCY_KRW_REQUIRED: "원화는 끌 수 없습니다",
  CURRENCY_INACTIVE: "사용하지 않는 통화입니다",
  EXCHANGE_RATE_INVALID: "환율이 맞지 않습니다. 원화는 1, 외화는 0보다 커야 합니다",
  RENTAL_LOAN_REQUIRED: "대여료 비용은 빌려 온(차입) 대차 문서를 골라야 합니다",
  CATEGORY_CODE_DUPLICATE: "이미 있는 품목군 코드입니다",
  CATEGORY_IN_USE: "이 품목군의 제품이 있어 삭제할 수 없습니다",
  PRODUCT_ITEM_CODE_DUPLICATE: "이미 있는 Item Code입니다",
  PRODUCT_IN_USE: "남은 재고·문서·배정·대차가 있어 사용 중지할 수 없습니다",
  BUNDLE_CODE_DUPLICATE: "이미 있는 묶음 코드입니다",
  BUNDLE_COMPONENT_DUPLICATE: "한 묶음에 같은 구성품을 두 줄로 넣을 수 없습니다",
  BUNDLE_HAS_HISTORY: "납품에 쓴 묶음은 삭제할 수 없습니다. 사용 중지해 주세요",
  PRODUCT_HAS_HISTORY: "이력이 있는 제품은 삭제할 수 없습니다. 사용 중지해 주세요",
  PRODUCT_SERIAL_LOCKED: "이력이 있는 제품은 시리얼 관리 여부를 바꿀 수 없습니다",
  PRODUCT_CATEGORY_INACTIVE: "사용 중지된 품목군입니다",
  PARTNER_BIZ_NO_DUPLICATE: "이미 등록된 사업자등록번호입니다",
  PARTNER_HAS_HISTORY: "이력이 있는 거래처는 삭제할 수 없습니다. 사용 중지해 주세요",
  WAREHOUSE_CODE_DUPLICATE: "이미 있는 창고 코드입니다",
  WAREHOUSE_IN_USE: "이 창고에 위치가 있어 삭제할 수 없습니다",
  LOCATION_CODE_DUPLICATE: "이미 있는 위치 코드입니다",
  LOCATION_TYPE_RULE: "자사 창고 위치는 창고가, 외부 위치는 상대 업체가 필요합니다",
  LOCATION_HAS_HISTORY: "이력이 있는 위치는 삭제할 수 없습니다. 사용 중지해 주세요",
  LOCATION_WAREHOUSE_INACTIVE: "사용 중지된 창고입니다",
  LOCATION_PARTNER_INACTIVE: "사용 중지된 거래처입니다",
  USER_LOGIN_ID_DUPLICATE: "이미 있는 로그인 ID입니다",
  USER_LAST_ADMIN: "사용 중인 관리자가 한 명은 있어야 합니다",
  USER_SELF_CHANGE: "자기 계정의 역할·사용 여부는 바꿀 수 없습니다",
  ROLE_CODE_DUPLICATE: "이미 있는 역할 코드입니다",
  ROLE_NAME_DUPLICATE: "이미 있는 역할 이름입니다",
  ROLE_LOCKED: "관리자 역할은 바꾸거나 지울 수 없습니다",
  ROLE_IN_USE: "이 역할을 쓰는 계정이 있어 지울 수 없습니다",
  ROLE_COST_EDIT_WITHOUT_VIEW: "금액 수정에는 금액 보기가 함께 있어야 합니다",
  BUSINESS_DATE_FUTURE: "미래 날짜로는 처리할 수 없습니다",
  BUSINESS_DATE_TOO_OLD: "7일보다 지난 날짜는 기록 정정 권한이 있어야 처리할 수 있습니다",
  // PERIOD_CLOSED는 넣지 않는다. 서버가 무엇이 막았는지(업무 날짜·옮길 귀속월·단가가 잠긴 문서)를 문구로 준다.
  // 아래 넷은 details(사유·먼저 할 달·막는 실사·열린 점검 수)를 뒤에 붙인다(withDetails).
  PERIOD_STATE_INVALID: "마감·해제할 수 없는 달입니다",
  PERIOD_ORDER: "마감은 앞 달부터, 해제는 뒤 달부터 합니다",
  PERIOD_STOCK_COUNT_OPEN: "끝나지 않은 실사가 있어 마감할 수 없습니다",
  PERIOD_INTEGRITY_OPEN: "해결되지 않은 정합성 점검 결과가 있어 마감할 수 없습니다",
  // STOCK_COUNT_LOCKED는 details.countNos(막은 실사 번호)가 있으면 뒤에 붙인다(withDetails).
  STOCK_COUNT_LOCKED: "실사 중인 위치·제품입니다",
  STOCK_COUNT_STATE_INVALID: "실사 단계에 맞지 않는 요청입니다. 다시 불러와 주세요",
  // 재고 둘은 details의 제품·위치·수량(어느 재고가 얼마나 모자란지)을 뒤에 붙인다(withDetails).
  STOCK_INSUFFICIENT: "재고가 부족합니다",
  STOCK_NEGATIVE_ON_PAST_DATE: "지난 날짜 재고가 음수가 됩니다",
  EQUIPMENT_STATE_INVALID: "장비 상태가 맞지 않아 처리할 수 없습니다",
  EQUIPMENT_DATE_ORDER: "장비의 마지막 처리일보다 앞선 날짜입니다",
  WARRANTY_DATE_ORDER: "보증 만료일이 시작일보다 앞섭니다",
  // SERIAL_DUPLICATE는 한 요청 안에서 겹친 것도 같은 코드다. details.serialNos(겹친 시리얼)를 뒤에 붙인다(withDetails).
  SERIAL_DUPLICATE: "이미 등록됐거나 두 번 넣은 시리얼입니다",
  SERIAL_COUNT_MISMATCH: "수량과 장비 수가 다릅니다",
  PRODUCT_INACTIVE: "사용 중지된 제품입니다",
  LOCATION_INACTIVE: "사용 중지된 위치입니다",
  // OPENING_NOT_ALLOWED는 넣지 않는다. 서버가 이유(기준일 없음·다른 날짜·마감 뒤·타사 재고)를 문구로 준다.
  CUTOVER_LOCKED:
    "초기 재고·기준일 이전 납품 장비가 있거나 마감된 달이 있어 기준일을 바꿀 수 없습니다",
  DOCUMENT_NO_DUPLICATE: "같은 거래처에 같은 문서번호가 이미 있습니다(삭제된 문서 포함)",
  PROJECT_STOCK_PROTECTED: "스탁 프로젝트는 상태를 바꾸거나 지울 수 없습니다",
  PROJECT_HAS_DOCUMENTS: "거래 문서가 있는 프로젝트는 삭제할 수 없습니다",
  TRADE_LINE_REDUCE_BLOCKED: "처리·배정된 수량보다 적게 줄일 수 없습니다",
  TRADE_DOCUMENT_HAS_PROCESSING:
    "처리된 것이 있는 문서는 취소하거나 거래처·프로젝트를 바꿀 수 없습니다",
  RECEIPT_EXCEEDS_REMAINING: "발주 잔량보다 많이 입고할 수 없습니다",
  DELIVERY_EXCEEDS_REMAINING: "매출 잔량보다 많이 납품할 수 없습니다",
  // RETURN_EXCEEDS_DELIVERED는 details.returnable(지금 반품할 수 있는 수량)을 뒤에 붙인다(withDetails).
  RETURN_EXCEEDS_DELIVERED: "납품·입고한 수량보다 많이 반품할 수 없습니다",
  TRADE_LINE_MISMATCH: "문서 품목과 맞지 않습니다",
  TRADE_LINE_CLOSED: "마감된 품목이나 완료·취소된 문서에는 처리를 연결할 수 없습니다",
  // TRADE_LINE_DUPLICATE_PRODUCT는 details.lineNo(겹치는 대상 품목)를 뒤에 붙인다(withDetails).
  TRADE_LINE_DUPLICATE_PRODUCT:
    "복사할 문서에 같은 제품의 품목이 이미 있습니다. 그 품목의 수량을 고쳐 주세요",
  // REVERSAL_NOT_ALLOWED는 details.reason별 안내를 처리 취소 대화상자가 더한다.
  REVERSAL_NOT_ALLOWED: "취소할 수 없는 처리입니다",
  INSPECTION_NOT_ALLOWED: "검수 대기 → 정상·불량, 정상 → 불량으로만 판정할 수 있습니다",
  REVIEW_ALREADY_DECIDED: "이미 처리된 승인·확인 요청입니다",
  REVIEW_KIND_MISMATCH: "승인 요청은 승인·반려로, 확인 요청은 확인으로 처리합니다",
  // ALLOCATION_EXCEEDS_AVAILABLE는 details.availableQuantity(지금 배정 가능 수량)를 뒤에 붙인다(withDetails).
  ALLOCATION_EXCEEDS_AVAILABLE: "배정 가능 수량을 넘습니다",
  // ALLOCATION_EXCEEDS_REMAINING는 details.plannableQuantity(지금 예정 배정할 수 있는 수량)를 뒤에 붙인다(withDetails).
  ALLOCATION_EXCEEDS_REMAINING: "예정 배정이 발주 잔량을 넘습니다",
  ALLOCATION_STATE_INVALID: "활성 배정만 바꾸거나 옮기거나 해제할 수 있습니다",
  EQUIPMENT_ALREADY_ALLOCATED: "이미 배정된 장비입니다",
  ALLOCATED_TO_OTHER_PROJECT: "다른 프로젝트에 배정된 재고·장비입니다",
  // ALLOCATION_SHORTAGE는 넣지 않는다. 서버가 이유(수량이 모자람·배정된 장비)를 문구로 준다.
  // PROJECT_STATUS_BLOCKED·TRADE_DOCUMENT_STATE_INVALID는 넣지 않는다. 서버가 이유(어떤 문서·상태, 활성 배정)를 문구로 준다.
  LOAN_HAS_HISTORY: "받거나 내보내거나 정산한 대차 문서는 삭제할 수 없습니다",
  LOAN_EXCEEDS_REMAINING: "대차 품목의 남은 수량을 넘습니다",
  LOAN_NO_PERMANENT_DELIVERY:
    "원물 반환(③) 방식으로 빌린 장비는 납품할 수 없습니다. 임시 설치만 할 수 있습니다",
  // LOAN_STATE_INVALID는 넣지 않는다. 서버가 이유(진행 중이 아님, 받은 문서의 상대 업체, 승인 상태)를 문구로 준다.
  INTERNAL_ERROR: "서버 오류가 발생했습니다",
};

const UNKNOWN_MESSAGE = "요청을 처리하지 못했습니다. 잠시 뒤 다시 해 주세요";

/** 입력 칸 하나의 오류 (API 명세서 1.4의 data.errors). */
export interface FieldError {
  field: string;
  code?: string;
  message: string;
}

/**
 * 실패한 API 응답. status는 HTTP 상태, code는 서버 오류 코드다. details는 오류마다 다른 추가 정보다
 * (예: PRODUCT_IN_USE의 남은 양).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly fieldErrors: FieldError[] = [],
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface ErrorBody {
  code?: string;
  message?: string;
  data?: { errors?: FieldError[]; details?: unknown } | null;
}

/** openapi-fetch 결과를 data로 풀고, 실패면 ApiError를 던진다. */
export function unwrap<T>(result: { data?: { data?: T }; error?: unknown; response: Response }): T {
  if (result.response.ok) {
    return result.data?.data as T;
  }
  const body = (result.error ?? {}) as ErrorBody;
  const code = body.code;
  const message = withDetails(
    code,
    (code && ERROR_MESSAGES[code]) || body.message || UNKNOWN_MESSAGE,
    body.data?.details,
  );
  throw new ApiError(
    result.response.status,
    code,
    message,
    body.data?.errors ?? [],
    body.data?.details,
  );
}

/** 마감할 수 없는 달의 사유 (PERIOD_STATE_INVALID의 details.reason). */
const PERIOD_REASONS: Record<string, string> = {
  CUTOVER_NOT_SET: "기준일이 정해지지 않았습니다",
  BEFORE_CUTOVER: "기준일 앞의 달입니다",
  NOT_ENDED: "아직 끝나지 않은 달입니다",
  ALREADY_CLOSED: "이미 마감된 달입니다",
  NOT_CLOSED: "마감되지 않은 달입니다",
};

const SERIALS_SHOWN = 5;

/**
 * 오류마다 하나뿐인 추가 정보를 문구에 붙인다. 실사 잠금·마감은 어느 실사가 막는지(INV-48·49), 마감 순서는
 * 먼저 마감할 달, 점검은 열린 결과 수, 마감 상태는 사유, 재고 부족은 어느 재고(여러 줄 처리에서 줄을 찾게),
 * 시리얼 겹침은 겹친 시리얼 앞 5개.
 */
function withDetails(code: string | undefined, message: string, details: unknown): string {
  const d = (details ?? {}) as Record<string, unknown>;
  switch (code) {
    case "STOCK_COUNT_LOCKED":
    case "PERIOD_STOCK_COUNT_OPEN":
      if (Array.isArray(d.countNos) && d.countNos.length) {
        return `${message} (${d.countNos.join(", ")})`;
      }
      return message;
    case "SERIAL_DUPLICATE": {
      if (!Array.isArray(d.serialNos) || !d.serialNos.length) return message;
      const more = d.serialNos.length - SERIALS_SHOWN;
      const shown = d.serialNos.slice(0, SERIALS_SHOWN).join(", ");
      return `${message} (${shown}${more > 0 ? ` 외 ${more}개` : ""})`;
    }
    case "RETURN_EXCEEDS_DELIVERED":
      return typeof d.returnable === "number" && typeof d.requested === "number"
        ? `${message} (반품할 수 있는 수량 ${d.returnable}, 요청 ${d.requested})`
        : message;
    case "TRADE_LINE_DUPLICATE_PRODUCT":
      return typeof d.lineNo === "number" ? `${message} (${d.lineNo}번 품목)` : message;
    case "PERIOD_ORDER":
      return typeof d.period === "string" ? `${message} (먼저 ${d.period})` : message;
    case "PERIOD_INTEGRITY_OPEN":
      return typeof d.openCount === "number" ? `${message} (${d.openCount}건)` : message;
    case "ALLOCATION_EXCEEDS_AVAILABLE":
      return typeof d.availableQuantity === "number"
        ? `${message} (지금 배정 가능 ${d.availableQuantity})`
        : message;
    case "ALLOCATION_EXCEEDS_REMAINING":
      return typeof d.plannableQuantity === "number"
        ? `${message} (지금 예정 배정 가능 ${d.plannableQuantity})`
        : message;
    case "LOAN_EXCEEDS_REMAINING":
      return typeof d.remainingQuantity === "number" && typeof d.requested === "number"
        ? `${message} (${d.lineNo}번 품목 남은 ${d.remainingQuantity}, 요청 ${d.requested})`
        : message;
    case "LOAN_NO_PERMANENT_DELIVERY":
      // 수량 제품: 그 업체 소유 재고 중 ③ 차입에서 받고 정산하지 않은 만큼은 남겨 둬야 한다.
      return typeof d.heldQuantity === "number" && typeof d.returnOriginalQuantity === "number"
        ? `${message} (그 업체 소유 재고 ${d.heldQuantity} 중 원물 반환 차입분 ${d.returnOriginalQuantity})`
        : message;
    case "STOCK_INSUFFICIENT":
    case "STOCK_NEGATIVE_ON_PAST_DATE": {
      const where = [d.itemCode, d.productName, "·", d.locationCode]
        .filter((v) => typeof v === "string")
        .join(" ");
      if (!where || typeof d.quantity !== "number" || typeof d.requested !== "number") {
        return message;
      }
      const day = typeof d.date === "string" ? `${d.date} ` : "지금 ";
      return `${message} (${where}: ${day}${d.quantity}, 필요 ${d.requested})`;
    }
    case "PERIOD_STATE_INVALID": {
      const reason = PERIOD_REASONS[String(d.reason)];
      return reason ? `${message}: ${reason}` : message;
    }
    default:
      return message;
  }
}

/** 화면에 보여 줄 문구. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : UNKNOWN_MESSAGE;
}
