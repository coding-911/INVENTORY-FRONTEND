import { describe, expect, it } from "vitest";
import { requestLine, reviewsTitle } from "./reviews";

describe("요청 한 줄", () => {
  // 서버 요약의 앞말이 "발주 외 입고"이던 때 저장된 요청과 지금 요청을 같게 보인다.
  it.each(["발주 외 입고 · 한빛 · 3개", "발주 없이 입고 · 한빛 · 3개"])(
    "요약 앞의 유형 이름은 한 번만 쓴다: %s",
    (summary) => {
      expect(requestLine({ requestType: "UNPLANNED_RECEIPT", summary })).toBe(
        "발주 없이 입고 · 한빛 · 3개",
      );
    },
  );
});

describe("S-90의 이름", () => {
  it("APPROVE가 있으면 대기함, 없으면 내 요청이다", () => {
    expect(reviewsTitle(true)).toBe("승인·확인 대기함");
    expect(reviewsTitle(false)).toBe("내 요청");
  });
});
