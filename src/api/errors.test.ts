import { describe, expect, it } from "vitest";
import { errorMessage, unwrap } from "./errors";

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
});
