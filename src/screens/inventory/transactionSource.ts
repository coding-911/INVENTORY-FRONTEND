import { formatQuantity } from "../common/lists";
import { LOANS_PATH } from "../loan/loans";
import { PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import { TRANSACTIONS_PATH, type StockTransaction } from "./inventory";
import { STOCK_COUNTS_PATH } from "./stockCounts";

type Source = NonNullable<StockTransaction["source"]>;

const SOURCES: Record<string, { path: string; kind: string }> = {
  TRADE_DOCUMENT: { path: TRADE_DOCUMENTS_PATH, kind: "거래 문서" },
  PROJECT: { path: PROJECTS_PATH, kind: "프로젝트" },
  LOAN_DOCUMENT: { path: LOANS_PATH, kind: "대차 문서" },
  STOCK_TRANSACTION: { path: TRANSACTIONS_PATH, kind: "원래 처리" },
  STOCK_COUNT: { path: STOCK_COUNTS_PATH, kind: "실사" },
};

/** 처리를 만든 업무 기록의 화면. 모르는 종류면 빈 문자열. */
export function sourcePath(source?: Source): string {
  const known = source?.type && SOURCES[source.type];
  return known && source.id ? `${known.path}/${source.id}` : "";
}

/** 출처 이름: 서버가 준 번호·이름, 없으면(번호 없는 거래 문서) 종류. */
export function sourceText(source?: Source): string {
  if (!source) return "";
  return source.label ?? SOURCES[source.type ?? ""]?.kind ?? source.type ?? "";
}

/**
 * 묶음의 수량 열. 들어오기만 하면 +n, 나가기만 하면 −n, 옮기기·상태 바꾸기처럼 나간 만큼 들어오면 그 수량,
 * 둘이 다르면(재고 조정 등) "+a / −b".
 */
export function transactionQuantityText(quantity?: StockTransaction["quantity"]): string {
  const increase = quantity?.increase ?? 0;
  const decrease = quantity?.decrease ?? 0;
  if (increase > 0 && decrease > 0) {
    return increase === decrease
      ? formatQuantity(increase)
      : `+${formatQuantity(increase)} / −${formatQuantity(decrease)}`;
  }
  if (increase > 0) return `+${formatQuantity(increase)}`;
  if (decrease > 0) return `−${formatQuantity(decrease)}`;
  return "";
}
