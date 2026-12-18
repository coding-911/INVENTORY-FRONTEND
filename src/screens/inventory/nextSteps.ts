import { ALLOCATION_NEW_PATH } from "../allocation/allocations";
import type { NextStep } from "../common/NextSteps";
import { LOANS_PATH } from "../loan/loans";
import type { TradeDocument } from "../project/projects";
import {
  INSPECTION_PATH,
  RECEIPT_PATH,
  REPAIR_IN_PATH,
  TRANSFER_PATH,
  type StockTransaction,
  type TransactionType,
} from "./inventory";

/** 처리 직후 처리 상세(S-49)에 보일 다음 할 일. 버튼이 없으면 note만 보인다. */
export interface NextPlan {
  steps: NextStep[];
  note?: string;
}

/** 들어온 재고가 검수 대기로 남는 처리. 검수 대기 줄이 있으면 검수로 보낸다. */
const INSPECTED_AFTER: TransactionType[] = [
  "RECEIPT",
  "UNPLANNED_RECEIPT",
  "REPAIR_IN",
  "CUSTOMER_RETURN",
  "EXCHANGE",
];
/** 대차 문서에 딸린 처리. 이어서 할 일(반납·정산)은 대차 문서에서 한다. */
const LOAN_FOLLOWED: TransactionType[] = ["LOAN_IN_RECEIPT", "LOAN_OUT_ISSUE", "TEMP_INSTALL"];

/**
 * 검수 대기로 들어온 줄이 있으면 검수 판정(S-44)으로 간다. 제품·위치가 하나뿐이면 그 조건으로 연다(위치 응답에 창고가 없어
 * 여러 위치면 위치 조건을 걸지 않는다).
 */
function inspectionStep(t: StockTransaction): NextStep | undefined {
  const waiting = (t.lines ?? []).filter(
    (line) => line.stockCondition === "INSPECTION" && (line.quantityDelta ?? 0) > 0,
  );
  if (waiting.length === 0) return undefined;
  const products = [...new Set(waiting.map((line) => line.product?.id))];
  const locations = [...new Set(waiting.map((line) => line.location?.id))];
  const search = new URLSearchParams();
  if (products.length === 1 && products[0]) search.set("productId", products[0]);
  if (locations.length === 1 && locations[0]) search.set("locationId", locations[0]);
  const query = search.toString();
  return { label: "검수하기", to: query ? `${INSPECTION_PATH}?${query}` : INSPECTION_PATH };
}

/** 발주 입고 뒤: 문서에 창고 경유 잔량이 남았으면 이어서 입고, 프로젝트 문서면 배정. */
function receiptSteps(t: StockTransaction, document: TradeDocument | undefined): NextStep[] {
  if (!document || document.id !== t.source?.id) return [];
  const steps: NextStep[] = [];
  const left =
    document.status === "CONFIRMED" &&
    !!document.lines?.some((l) => l.route === "WAREHOUSE" && (l.remainingQuantity ?? 0) > 0);
  if (left) steps.push({ label: "이어서 입고", to: `${RECEIPT_PATH}?documentId=${document.id}` });
  if (document.project?.id)
    steps.push({
      label: "배정하기",
      to: `${ALLOCATION_NEW_PATH}?projectId=${document.project.id}`,
    });
  return steps;
}

/**
 * 처리 유형마다 다음 할 일 (공통 부품 "다음 할 일"). sourceDocument는 발주 입고의 출처 거래 문서(다시 읽은 것)이고, 없으면 문서로
 * 정하는 일(이어서 입고·배정)은 빼고 정한다. 맨 앞 버튼 하나가 주 동작이다.
 */
export function nextStepsFor(
  transaction: StockTransaction,
  sourceDocument?: TradeDocument,
): NextPlan {
  const type = transaction.transactionType;
  if (!type) return { steps: [] };
  if (type === "DISPOSAL" && transaction.status === "DRAFT")
    return { steps: [], note: "승인되면 재고에서 빠집니다." };
  const steps: NextStep[] = [];
  if (INSPECTED_AFTER.includes(type)) {
    const inspect = inspectionStep(transaction);
    if (inspect) steps.push(inspect);
  }
  if (type === "RECEIPT") steps.push(...receiptSteps(transaction, sourceDocument));
  if (type === "TRANSFER") steps.push({ label: "더 옮기기", to: TRANSFER_PATH });
  if (type === "REPAIR_OUT")
    steps.push({ label: "수리 받기", to: `${REPAIR_IN_PATH}?source=${transaction.id}` });
  if (
    LOAN_FOLLOWED.includes(type) &&
    transaction.source?.type === "LOAN_DOCUMENT" &&
    transaction.source.id
  )
    steps.push({ label: "대차 문서 보기", to: `${LOANS_PATH}/${transaction.source.id}` });
  return { steps: steps.map((step, i) => ({ ...step, primary: i === 0 })) };
}
