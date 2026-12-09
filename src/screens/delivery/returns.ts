import type { components } from "../../api/schema";
import type { PageTab } from "../common/menu";
import type { DeliveryLine } from "./deliveries";

/** S-64 고객 반품 받기(?delivery=, ?equipment=), S-67 교체해 주기(?equipment=), S-65 공급사 반품(?purchase=, ?unplanned=). */
export const CUSTOMER_RETURN_PATH = "/stock/customer-return";
export const EXCHANGE_PATH = "/stock/exchange";
export const SUPPLIER_RETURN_PATH = "/stock/supplier-return";

/** "반품·교체" 탭: 고객 반품 | 교체해 주기 | 공급사 반품 (모두 STOCK_OPERATE). */
export const RETURN_TABS: PageTab[] = [
  { label: "고객 반품", to: CUSTOMER_RETURN_PATH },
  { label: "교체해 주기", to: EXCHANGE_PATH },
  { label: "공급사 반품", to: SUPPLIER_RETURN_PATH },
];

/** 그 납품 품목에서 아직 반품 받을 수 있는 수량. */
export const returnableOf = (l: DeliveryLine) => (l.quantity ?? 0) - (l.returnedQuantity ?? 0);

export type SupplierReturnReason = components["schemas"]["SupplierReturnRequest"]["reasonCode"];

/** 공급사 반품 사유 (재고 원장 처리 규칙 5.3). */
export const SUPPLIER_RETURN_REASONS: {
  value: SupplierReturnReason;
  label: string;
  help: string;
}[] = [
  {
    value: "EXCHANGE_REQUEST",
    label: "교환 요청",
    help: "발주 처리 수량이 줄어 잔량이 다시 생깁니다(다시 받을 것)",
  },
  {
    value: "REFUND",
    label: "반품 환불",
    help: "발주 품목 수량이 줄고 잔량은 그대로입니다(문서 변경 이력에 남음)",
  },
];
