import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  afterReviewDecision,
  equipmentKeys,
  inventoryKeys,
  loanKeys,
  reviewKeys,
} from "./invalidation";

// 승인·반려·확인 뒤 다시 읽을 캐시. 사후 확인은 대상이 그대로지만 대상 상세가 보이는 요청 상태가 바뀐다.

const REVIEW = "r1";
const TARGET = "t1";
const OTHER = "t2";

/** 캐시에 넣어 두고, 무효화된 키만 돌려준다. */
async function invalidated(requestType: string, targetId?: string) {
  const queryClient = new QueryClient();
  const keys = {
    transaction: inventoryKeys.transaction(TARGET),
    otherTransaction: inventoryKeys.transaction(OTHER),
    equipment: equipmentKeys.detail(TARGET),
    otherEquipment: equipmentKeys.detail(OTHER),
    loan: loanKeys.detail(TARGET),
    otherLoan: loanKeys.detail(OTHER),
    review: reviewKeys.detail(REVIEW),
  };
  for (const key of Object.values(keys)) queryClient.setQueryData(key, {});
  await afterReviewDecision(queryClient, REVIEW, requestType, targetId);
  return Object.entries(keys)
    .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();
}

describe("afterReviewDecision 사후 확인", () => {
  it.each([
    ["UNPLANNED_RECEIPT", "transaction"],
    ["SERIAL_CHANGE", "equipment"],
    ["LOAN_DUE_CHANGE", "loan"],
  ])("%s 확인은 그 대상 상세만 다시 읽는다", async (requestType, target) => {
    expect(await invalidated(requestType, TARGET)).toEqual([target, "review"].sort());
  });

  it.each([
    ["UNPLANNED_RECEIPT", ["otherTransaction", "transaction"]],
    ["SERIAL_CHANGE", ["equipment", "otherEquipment"]],
    ["LOAN_DUE_CHANGE", ["loan", "otherLoan"]],
  ])(
    "%s 확인에서 대상을 모르면 그 종류의 상세를 모두 다시 읽는다",
    async (requestType, targets) => {
      expect(await invalidated(requestType)).toEqual([...targets, "review"].sort());
    },
  );
});
