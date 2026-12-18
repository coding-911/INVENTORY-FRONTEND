import { describe, expect, it } from "vitest";
import { deliveredDateOf, everDelivered, type EquipmentEvent } from "./equipment";
import { warrantyBrief, warrantyHolder, warrantyPassedOn, warrantyState } from "./warranties";

// U5-17 보증 표시는 장비가 고객에게 있는지·교체됐는지를 따른다. U5-13 납품일은 이력에서 찾는다.

const TODAY = "2026-12-18";
const CONFIRMED = { status: "CONFIRMED", endDate: "2027-01-10" };

describe("warrantyState", () => {
  it("장비를 모르면(교체 화면 등) 날짜로만 정한다", () => {
    expect(warrantyState(CONFIRMED, TODAY)).toEqual({ label: "만료 임박", tone: "negative" });
    expect(warrantyState({ status: "CONFIRMED", endDate: "2028-01-01" }, TODAY).label).toBe(
      "보증 중",
    );
    expect(warrantyState({ status: "UNKNOWN" }, TODAY).label).toBe("미확인");
  });

  it("고객에게 있는 장비만 만료 임박을 알리고, 없는 장비는 회색 '고객에게 없음'이다", () => {
    expect(warrantyState(CONFIRMED, TODAY, { status: "DELIVERED" }).label).toBe("만료 임박");
    expect(warrantyState(CONFIRMED, TODAY, { status: "TEMP_INSTALLED" }).label).toBe("만료 임박");
    for (const status of ["IN_STOCK", "INSPECTION", "DISPOSED", "LOANED_OUT"]) {
      expect(warrantyState(CONFIRMED, TODAY, { status })).toEqual({
        label: "고객에게 없음",
        tone: "neutral",
      });
    }
  });

  it("미확인·만료는 고객에게 없는 장비도 그대로 보인다(보증 목록의 보증 필터와 맞게)", () => {
    expect(warrantyState({ status: "UNKNOWN" }, TODAY, { status: "IN_STOCK" })).toEqual({
      label: "미확인",
      tone: "warning",
    });
    expect(warrantyState({ status: "CONFIRMED" }, TODAY, { status: "DISPOSED" }).label).toBe(
      "미확인",
    );
    expect(
      warrantyState({ status: "CONFIRMED", endDate: "2026-01-01" }, TODAY, { status: "IN_STOCK" }),
    ).toEqual({ label: "만료", tone: "neutral" });
    // 교체로 넘긴 장비는 이어받은 사실이 먼저다.
    expect(warrantyState({ status: "UNKNOWN" }, TODAY, { status: "REPLACED" }).label).toBe(
      "새 장비가 이어받음",
    );
  });

  it("교체로 보증을 넘긴 장비는 새 장비가 이어받았다고 보인다", () => {
    expect(warrantyState(CONFIRMED, TODAY, { status: "INSPECTION", replacedBy: "SN-B" })).toEqual({
      label: "SN-B가 이어받음",
      tone: "neutral",
    });
    // 새 장비의 시리얼을 모르거나(읽기 전·미확인) 목록처럼 장비 상태만 알면 "새 장비".
    expect(warrantyState(CONFIRMED, TODAY, { status: "INSPECTION", replacedBy: "" }).label).toBe(
      "새 장비가 이어받음",
    );
    expect(warrantyState(CONFIRMED, TODAY, { status: "REPLACED" }).label).toBe(
      "새 장비가 이어받음",
    );
  });

  it("교체로 회수한 장비를 다시 납품해 지금 고객에게 있으면 이어받음이 아니라 제 보증이다", () => {
    for (const status of ["DELIVERED", "TEMP_INSTALLED"]) {
      const holder = { status, replacedBy: "SN-B" };
      expect(warrantyPassedOn(holder)).toBe(false);
      expect(warrantyState(CONFIRMED, TODAY, holder)).toEqual({
        label: "만료 임박",
        tone: "negative",
      });
    }
    expect(warrantyBrief(CONFIRMED, TODAY, { status: "DELIVERED", replacedBy: "SN-B" })).toBe(
      "만료 임박 ~2027-01-10(23일 남음)",
    );
    expect(warrantyPassedOn({ status: "INSPECTION", replacedBy: "SN-B" })).toBe(true);
  });
});

describe("warrantyHolder", () => {
  it("장비 응답의 대신한 장비를 시리얼로, 시리얼을 모르면 빈 글자로, 없으면 넘기지 않는다", () => {
    expect(
      warrantyHolder({
        status: "INSPECTION",
        replacedByEquipmentId: "eq-b",
        replacedBySerialNo: "SN-B",
      }),
    ).toEqual({ status: "INSPECTION", replacedBy: "SN-B" });
    expect(warrantyHolder({ status: "INSPECTION", replacedByEquipmentId: "eq-b" })).toEqual({
      status: "INSPECTION",
      replacedBy: "",
    });
    expect(warrantyHolder({ status: "DELIVERED" })).toEqual({
      status: "DELIVERED",
      replacedBy: undefined,
    });
    expect(warrantyHolder(undefined)).toEqual({ status: undefined, replacedBy: undefined });
  });
});

describe("warrantyBrief", () => {
  it("고객에게 있는 장비는 상태·만료일·남은 날수", () => {
    expect(warrantyBrief(CONFIRMED, TODAY, { status: "DELIVERED" })).toBe(
      "만료 임박 ~2027-01-10(23일 남음)",
    );
    expect(
      warrantyBrief({ status: "CONFIRMED", endDate: "2028-03-03" }, TODAY, { status: "DELIVERED" }),
    ).toBe("보증 중 ~2028-03-03(441일 남음)");
    expect(
      warrantyBrief({ status: "CONFIRMED", endDate: "2026-01-01" }, TODAY, { status: "DELIVERED" }),
    ).toBe("보증 만료 2026-01-01");
    expect(warrantyBrief(undefined, TODAY, { status: "DELIVERED" })).toBe("보증 미확인");
  });

  it("고객에게 없거나 이어받은 장비는 날짜와 그 사실", () => {
    expect(warrantyBrief(CONFIRMED, TODAY, { status: "IN_STOCK" })).toBe(
      "보증 ~2027-01-10 · 고객에게 없음",
    );
    expect(warrantyBrief(CONFIRMED, TODAY, { status: "INSPECTION", replacedBy: "SN-B" })).toBe(
      "보증 ~2027-01-10 · SN-B가 이어받음",
    );
    expect(warrantyBrief(undefined, TODAY, { status: "DISPOSED" })).toBe(
      "보증 미확인 · 고객에게 없음",
    );
  });
});

describe("납품일", () => {
  const event = (e: Partial<EquipmentEvent>): EquipmentEvent => ({
    id: `${Math.random()}`,
    ...e,
  });

  it("납품 완료가 된 마지막 이력의 날짜이고, 취소한 출고·직납은 빼고 본다", () => {
    const issued = event({ eventType: "ISSUE", businessDate: "2026-03-04", toStatus: "DELIVERED" });
    const returned = event({ eventType: "CUSTOMER_RETURN", businessDate: "2026-05-01" });
    const again = event({
      eventType: "ISSUE",
      businessDate: "2026-06-01",
      toStatus: "DELIVERED",
      transaction: { id: "t2", transactionNo: "ST-2", transactionType: "ISSUE", reversed: true },
    });
    expect(deliveredDateOf([issued, returned, again])).toBe("2026-03-04");
    expect(everDelivered([issued])).toBe(true);
    expect(deliveredDateOf([])).toBeUndefined();

    const direct = event({
      eventType: "DIRECT_DELIVERY",
      businessDate: "2026-07-01",
      toStatus: "DELIVERED",
      source: { type: "DELIVERY", id: "d1" },
    });
    const cancelled = event({
      eventType: "DIRECT_DELIVERY_CANCELLED",
      businessDate: "2026-07-01",
      fromStatus: "DELIVERED",
      toStatus: "RECEIPT_CANCELLED",
      source: { type: "DELIVERY", id: "d1" },
    });
    expect(deliveredDateOf([direct])).toBe("2026-07-01");
    expect(deliveredDateOf([direct, cancelled])).toBeUndefined();
  });
});
