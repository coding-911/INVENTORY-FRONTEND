import { describe, expect, it } from "vitest";
import type { TradeDocument } from "../project/projects";
import type { StockTransaction } from "./inventory";
import { nextStepsFor } from "./nextSteps";

// S-49 처리 직후 다음 할 일: 유형마다 무엇을 보이는지.

const DOC_ID = "doc-1";
const line = (productId: string, locationId: string, stockCondition = "INSPECTION", delta = 1) =>
  ({
    product: { id: productId },
    location: { id: locationId },
    stockCondition,
    quantityDelta: delta,
  }) as NonNullable<StockTransaction["lines"]>[number];

const tx = (over: Partial<StockTransaction>): StockTransaction => ({
  id: "tx-1",
  transactionNo: "ST-1",
  status: "POSTED",
  lines: [],
  ...over,
});

const receipt = (lines: StockTransaction["lines"]) =>
  tx({ transactionType: "RECEIPT", source: { type: "TRADE_DOCUMENT", id: DOC_ID }, lines });

const doc = (over: Partial<TradeDocument> = {}): TradeDocument => ({
  id: DOC_ID,
  status: "CONFIRMED",
  project: { id: "pj-1", projectCode: "P-1", projectName: "서울" },
  lines: [{ id: "l1", route: "WAREHOUSE", remainingQuantity: 2 }],
  ...over,
});

const labels = (t: StockTransaction, d?: TradeDocument) =>
  nextStepsFor(t, d).steps.map((s) => [s.label, s.to, !!s.primary]);

describe("nextStepsFor", () => {
  it("발주 입고: 검수 대기 줄이 하나의 제품·위치면 그 조건으로 검수, 잔량이 남으면 이어서 입고, 프로젝트면 배정", () => {
    expect(labels(receipt([line("p1", "a1"), line("p1", "a1")]), doc())).toEqual([
      ["검수하기", "/stock/inspection?productId=p1&locationId=a1", true],
      ["이어서 입고", `/stock/receipt?documentId=${DOC_ID}`, false],
      ["배정하기", "/allocations/new?projectId=pj-1", false],
    ]);
  });

  it("발주 입고: 검수 대기 줄이 여러 제품·위치면 조건 없이 검수로 가고, 정상으로 받았으면 검수를 빼고 다음 일이 주 동작이 된다", () => {
    expect(labels(receipt([line("p1", "a1"), line("p2", "a2")]))[0]).toEqual([
      "검수하기",
      "/stock/inspection",
      true,
    ]);
    expect(labels(receipt([line("p1", "a1"), line("p2", "a1")]))[0]?.[1]).toBe(
      "/stock/inspection?locationId=a1",
    );
    expect(
      labels(
        receipt([line("p1", "a1", "AVAILABLE")]),
        doc({ project: undefined, lines: [{ route: "WAREHOUSE", remainingQuantity: 1 }] }),
      ),
    ).toEqual([["이어서 입고", `/stock/receipt?documentId=${DOC_ID}`, true]]);
  });

  it("발주 입고: 문서를 아직 못 읽었거나 잔량이 없거나 다른 문서면 이어서 입고·배정을 빼고 정한다", () => {
    const t = receipt([line("p1", "a1", "AVAILABLE")]);
    expect(labels(t)).toEqual([]);
    expect(
      labels(t, doc({ project: undefined, lines: [{ route: "WAREHOUSE", remainingQuantity: 0 }] })),
    ).toEqual([]);
    expect(labels(t, doc({ id: "other" }))).toEqual([]);
    // 잔량이 남아도 직납 품목이거나 문서가 끝났으면 입고할 것이 없다.
    expect(
      labels(t, doc({ project: undefined, lines: [{ route: "DIRECT", remainingQuantity: 3 }] })),
    ).toEqual([]);
    expect(labels(t, doc({ project: undefined, status: "COMPLETED" }))).toEqual([]);
  });

  it.each(["UNPLANNED_RECEIPT", "REPAIR_IN", "CUSTOMER_RETURN", "EXCHANGE"] as const)(
    "%s: 검수 대기로 들어온 줄이 있으면 검수하기만",
    (transactionType) => {
      expect(labels(tx({ transactionType, lines: [line("p1", "a1")] }))).toEqual([
        ["검수하기", "/stock/inspection?productId=p1&locationId=a1", true],
      ]);
      // 나간 줄(교체로 보낸 장비 등)이나 다른 상태로 들어온 줄은 세지 않는다.
      expect(
        labels(
          tx({
            transactionType,
            lines: [line("p1", "a1", "INSPECTION", -1), line("p1", "a1", "DEFECTIVE")],
          }),
        ),
      ).toEqual([]);
    },
  );

  it("위치 옮기기는 더 옮기기, 수리 보내기는 수리 받기, 대차 처리는 대차 문서 보기", () => {
    expect(labels(tx({ transactionType: "TRANSFER" }))).toEqual([
      ["더 옮기기", "/stock/transfer", true],
    ]);
    expect(labels(tx({ transactionType: "REPAIR_OUT" }))).toEqual([
      ["수리 받기", "/stock/repair-in?source=tx-1", true],
    ]);
    for (const transactionType of ["LOAN_IN_RECEIPT", "LOAN_OUT_ISSUE", "TEMP_INSTALL"] as const) {
      expect(
        labels(tx({ transactionType, source: { type: "LOAN_DOCUMENT", id: "loan-1" } })),
      ).toEqual([["대차 문서 보기", "/stock/loans/loan-1", true]]);
    }
  });

  it("승인을 기다리는 폐기 요청은 버튼 없이 안내만, 그 밖의 유형은 아무것도 없다", () => {
    expect(nextStepsFor(tx({ transactionType: "DISPOSAL", status: "DRAFT" }))).toEqual({
      steps: [],
      note: "승인되면 재고에서 빠집니다.",
    });
    expect(nextStepsFor(tx({ transactionType: "DISPOSAL" }))).toEqual({ steps: [] });
    expect(nextStepsFor(tx({ transactionType: "ISSUE" }))).toEqual({ steps: [] });
    expect(nextStepsFor(tx({ transactionType: "INSPECTION_RESULT" }))).toEqual({ steps: [] });
  });
});
