/**
 * 서버 문구보다 먼저 쓰는 화면 문구 (컨벤션 6절). 나머지 코드는 서버가 준 message를 그대로 보인다. 서버는 같은 코드라도
 * 이유마다 다른 문구를 준다(예: TRADE_LINE_CLOSED의 "잔량 마감된 품목입니다"). 여기에는 화면의 다음 행동을 알려야 하거나 서버
 * 문구가 사용자에게 맞지 않는 것만 둔다.
 */
const UI_MESSAGES: Record<string, string> = {
  REQUEST_IN_PROGRESS:
    "같은 요청을 아직 처리하고 있습니다. 잠시 뒤 같은 버튼을 다시 누르면 결과를 받습니다",
  // 응답을 못 받은 뒤 내용을 고쳐 같은 키로 보낸 경우다. 키를 바꾸지 않고(work.tsx) 먼저 확인하게 한다.
  REQUEST_KEY_REUSED:
    "앞서 보낸 처리가 이미 반영됐을 수 있습니다. 처리 이력이나 대상 화면에서 먼저 확인해 주세요",
  // 한 요청 안에서 겹친 것도 같은 코드다. details.serialNos(겹친 시리얼)를 뒤에 붙인다(withDetails).
  SERIAL_DUPLICATE: "이미 등록됐거나 두 번 넣은 시리얼입니다",
  DOCUMENT_NO_DUPLICATE: "같은 거래처에 같은 문서번호가 이미 있습니다(삭제된 문서 포함)",
};

/**
 * 서버 문구 중 화면에 없는 말을 화면의 말로 바꾼다: 정산 방식 번호(①②③)와 권한·기준 코드. 서버 문구를 고치면 지운다.
 */
const PLAIN_WORDS: [RegExp, string][] = [
  [/같은 장비로 갚는\(①\)/g, "현물 정산 방식의"],
  [/ ?\([①②③]\)/g, ""],
  [/①②로/g, "현물·거래 전환으로"],
  [/①②/g, "현물·거래 전환"],
  [/③ 차입/g, "원물 반환 차입"],
  [/② 전환/g, "거래 전환"],
  [/① /g, ""],
  [/ ?\((?:RECORD_CORRECT|STOCK_ADJUST|STOCK_OPERATE|CLOSING|APPROVE|MANUAL|INV-\d+)\)/g, ""],
];
const plainWords = (message: string | undefined) =>
  PLAIN_WORDS.reduce((text, [from, to]) => text?.replace(from, to), message);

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
    (code && UI_MESSAGES[code]) || plainWords(body.message) || UNKNOWN_MESSAGE,
    body.data?.details,
  );
  throw new ApiError(
    result.response.status,
    code,
    message,
    (body.data?.errors ?? []).map((e) => ({ ...e, message: plainWords(e.message) ?? "" })),
    body.data?.details,
  );
}

const SERIALS_SHOWN = 5;
const count = (n: unknown) => Number(n).toLocaleString("ko-KR");

/**
 * 오류마다 하나뿐인 추가 정보를 문구에 붙인다. 실사 잠금·마감은 어느 실사가 막는지(INV-48·49), 점검은 열린 결과 수,
 * 재고 부족은 어느 재고(여러 줄 처리에서 줄을 찾게), 시리얼 겹침은 겹친 시리얼 앞 5개. 서버 문구에 이미 든 것은 붙이지
 * 않는다.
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
        ? `${message} (반품할 수 있는 수량 ${count(d.returnable)}, 요청 ${count(d.requested)})`
        : message;
    case "TRADE_LINE_DUPLICATE_PRODUCT":
      return typeof d.lineNo === "number" ? `${message} (${d.lineNo}번 품목)` : message;
    case "STOCK_COUNT_STATE_INVALID":
      // 세지 않은 품목·기준일 때문이면 다시 불러와도 풀리지 않는다.
      return d.uncountedLineIds || d.baseDate ? message : `${message}. 다시 불러와 주세요`;
    case "PERIOD_INTEGRITY_OPEN":
      return typeof d.openCount === "number" ? `${message} (${count(d.openCount)}건)` : message;
    case "ALLOCATION_EXCEEDS_AVAILABLE":
      return typeof d.availableQuantity === "number"
        ? `${message} (지금 배정 가능 ${count(d.availableQuantity)})`
        : message;
    case "ALLOCATION_EXCEEDS_REMAINING":
      return typeof d.plannableQuantity === "number"
        ? `${message} (지금 예정 배정 가능 ${count(d.plannableQuantity)})`
        : message;
    case "LOAN_EXCEEDS_REMAINING":
      return typeof d.remainingQuantity === "number" && typeof d.requested === "number"
        ? `${message} (${d.lineNo}번 품목 남은 ${count(d.remainingQuantity)}, 요청 ${count(d.requested)})`
        : message;
    case "LOAN_NO_PERMANENT_DELIVERY":
      // 수량 제품: 그 업체 소유 재고 중 ③ 차입에서 받고 정산하지 않은 만큼은 남겨 둬야 한다.
      return typeof d.heldQuantity === "number" && typeof d.returnOriginalQuantity === "number"
        ? `${message} (그 업체 소유 재고 ${count(d.heldQuantity)} 중 원물 반환 차입분 ${count(d.returnOriginalQuantity)})`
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
      return `${message} (${where}: ${day}${count(d.quantity)}, 필요 ${count(d.requested)})`;
    }
    default:
      return message;
  }
}

/** 화면에 보여 줄 문구. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : UNKNOWN_MESSAGE;
}
