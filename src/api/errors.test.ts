import { describe, expect, it } from "vitest";
import { ApiError, errorMessage, unwrap } from "./errors";

function messageOf(body: object, status = 400): string {
  try {
    unwrap({ error: { status, ...body }, response: new Response(null, { status }) });
  } catch (error) {
    return errorMessage(error);
  }
  throw new Error("오류를 던져야 한다");
}

describe("오류 문구", () => {
  it("마감 때문에 막히면 서버가 준 이유를 그대로 보인다", () => {
    expect(
      messageOf({
        code: "PERIOD_CLOSED",
        message: "마감된 달에 귀속된 단가가 있어 삭제할 수 없습니다",
        data: { details: null },
      }),
    ).toBe("마감된 달에 귀속된 단가가 있어 삭제할 수 없습니다");
  });

  it("겹친 시리얼을 앞 5개까지 이름으로 알린다", () => {
    const duplicate = (details: unknown) =>
      messageOf({ code: "SERIAL_DUPLICATE", message: "서버 문구", data: { details } });
    expect(duplicate({ serialNos: ["A1", "A2"] })).toBe(
      "이미 등록됐거나 두 번 넣은 시리얼입니다 (A1, A2)",
    );
    expect(duplicate({ serialNos: ["A1", "A2", "A3", "A4", "A5"] })).toBe(
      "이미 등록됐거나 두 번 넣은 시리얼입니다 (A1, A2, A3, A4, A5)",
    );
    expect(duplicate({ serialNos: ["A1", "A2", "A3", "A4", "A5", "A6", "A7"] })).toBe(
      "이미 등록됐거나 두 번 넣은 시리얼입니다 (A1, A2, A3, A4, A5 외 2개)",
    );
    // 동시에 넣어 겹치면 서버가 어느 시리얼인지 주지 않는다.
    expect(duplicate(null)).toBe("이미 등록됐거나 두 번 넣은 시리얼입니다");
  });

  it("서버 문구를 그대로 쓰고, 다음 행동을 알려야 하는 네 코드만 화면 문구가 이긴다", () => {
    const say = (code: string) => messageOf({ code, message: "서버 문구" }, 409);
    expect(say("TRADE_LINE_CLOSED")).toBe("서버 문구");
    expect(say("REQUEST_IN_PROGRESS")).toMatch(/^같은 요청을 아직 처리하고 있습니다/);
    expect(say("REQUEST_KEY_REUSED")).toMatch(/^앞서 보낸 처리가 이미 반영됐을 수 있습니다/);
    expect(say("SERIAL_DUPLICATE")).toMatch(/^이미 등록됐거나 두 번 넣은 시리얼입니다/);
    expect(say("DOCUMENT_NO_DUPLICATE")).toMatch(/^같은 거래처에 같은 문서번호가 이미 있습니다/);
  });

  it("문구 없는 답(서버 앞단)과 응답을 못 받은 오류는 기본 문구다", () => {
    const unknown = "요청을 처리하지 못했습니다. 잠시 뒤 다시 해 주세요";
    expect(messageOf({}, 502)).toBe(unknown);
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe(unknown);
  });

  // 백엔드가 실제로 주는 문구들이다.
  it.each([
    [
      "원물 반환(③) 방식의 진행 중인 차입만 임시 설치합니다. ①② 방식은 창고 출고를 씁니다",
      "원물 반환 방식의 진행 중인 차입만 임시 설치합니다. 현물·거래 전환 방식은 창고 출고를 씁니다",
    ],
    [
      "임시 설치 납품 전환은 ③ 차입을 ①②로 바꿀 때만 합니다",
      "임시 설치 납품 전환은 원물 반환 차입을 현물·거래 전환으로 바꿀 때만 합니다",
    ],
    [
      "같은 장비로 갚는(①) 진행 중인 차입에만 상환 배정합니다",
      "현물 정산 방식의 진행 중인 차입에만 상환 배정합니다",
    ],
    ["② 전환 방식에서만 거래 문서를 고릅니다", "거래 전환 방식에서만 거래 문서를 고릅니다"],
    ["동급 모델은 ① 현물 정산에서만 고릅니다", "동급 모델은 현물 정산에서만 고릅니다"],
    ["잔량 마감은 마감 권한(CLOSING)이 있어야 합니다", "잔량 마감은 마감 권한이 있어야 합니다"],
    [
      "귀속일은 귀속 기준이 직접(MANUAL)일 때만 넣습니다",
      "귀속일은 귀속 기준이 직접일 때만 넣습니다",
    ],
  ])("정산 방식 번호와 권한·기준 코드를 화면의 말로 바꾼다: %s", (message, plain) => {
    expect(messageOf({ code: "LOAN_STATE_INVALID", message })).toBe(plain);
  });

  it("칸별 오류의 문구도 바꾸고, 상태·코드·추가 정보와 함께 넘긴다", () => {
    const field = { field: "reviewerId", code: "NOT_APPROVER" };
    const details = { openCount: 1200 };
    const body = {
      code: "PERIOD_INTEGRITY_OPEN",
      message: "마감할 수 없습니다",
      data: { errors: [{ ...field, message: "승인 권한(APPROVE)이 없습니다" }], details },
    };
    let thrown: unknown;
    try {
      unwrap({ error: body, response: new Response(null, { status: 409 }) });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ApiError);
    expect(thrown).toMatchObject({
      status: 409,
      code: "PERIOD_INTEGRITY_OPEN",
      message: "마감할 수 없습니다 (1,200건)",
      fieldErrors: [{ ...field, message: "승인 권한이 없습니다" }],
      details,
    });
  });
});
