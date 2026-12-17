import { HttpResponse } from "msw";

// 폴더별 *-reread.test.tsx가 함께 쓰는 API 답. 화면 문구는 두지 않는다.

export const PROJECT = {
  id: "project-1",
  projectCode: "P-1",
  projectName: "서울",
  status: "ACTIVE",
};
export const PARTNER = { id: "partner-1", partnerName: "버티브" };
export const CABLE = {
  id: "product-1",
  itemCode: "0999",
  productName: "케이블",
  serialManaged: false,
  isActive: true,
};
export const OTHER = { ...CABLE, id: "product-3", itemCode: "0777", productName: "다른 케이블" };
export const UPS = {
  id: "product-2",
  itemCode: "0123",
  productName: "UPS",
  serialManaged: true,
  isActive: true,
};
export const A01 = {
  id: "location-1",
  locationCode: "A-01",
  locationName: "1층 선반",
  locationType: "INTERNAL",
  warehouse: { id: "warehouse-1", warehouseName: "본사 창고" },
  isActive: true,
};

export const tradeLine = (lineNo: number, product: typeof CABLE, extra: object = {}) => ({
  id: `line-${lineNo}`,
  lineNo,
  product,
  route: "WAREHOUSE",
  quantity: 5,
  fulfilledQuantity: 0,
  remainingQuantity: 5,
  ...extra,
});
export const DOCUMENT = {
  id: "document-1",
  documentNo: "D-1",
  documentDate: "2026-12-01",
  status: "CONFIRMED",
  partner: PARTNER,
  project: PROJECT,
  lines: [tradeLine(1, CABLE)],
  version: 1,
};
export const PURCHASE = { ...DOCUMENT, tradeType: "PURCHASE" };
export const SALES = { ...DOCUMENT, tradeType: "SALES" };
export const DIRECT = { ...SALES, lines: [tradeLine(1, CABLE, { route: "DIRECT" })] };

export const LOAN_IN = {
  id: "loan-1",
  loanNo: "LN-1",
  direction: "IN",
  partner: PARTNER,
  project: PROJECT,
  settlementMethod: "RETURN_ORIGINAL",
  status: "OPEN",
  preCutover: true,
  approval: { status: "APPROVED" },
  lines: [
    {
      id: "loan-line-1",
      lineNo: 1,
      product: CABLE,
      quantity: 5,
      movedQuantity: 2,
      settledQuantity: 0,
      remainingQuantity: 5,
    },
  ],
  changes: [],
  settlements: [],
  version: 1,
};
export const LOAN_OUT = { ...LOAN_IN, direction: "OUT" };

export const TRANSACTION = {
  id: "tx-1",
  transactionNo: "ST-1",
  transactionType: "TRANSFER",
  businessDate: "2026-12-01",
  status: "POSTED",
  reversedBy: [],
  lines: [-3, 3].map((quantityDelta, i) => ({
    id: `tx-line-${i}`,
    lineNo: i + 1,
    pairId: "pair-1",
    product: CABLE,
    itemCodeSnapshot: CABLE.itemCode,
    productNameSnapshot: CABLE.productName,
    location: i ? { ...A01, id: "location-2", locationCode: "B-01" } : A01,
    stockCondition: "AVAILABLE",
    ownerType: "OWN",
    quantityDelta,
  })),
};
/** 케이블 3개를 수리처로 보낸 처리와 그 수리처에 남은 재고. */
export const REPAIR_OUT = {
  ...TRANSACTION,
  transactionType: "REPAIR_OUT",
  lines: TRANSACTION.lines.map((l, i) =>
    i
      ? {
          ...l,
          location: { ...l.location, locationType: "REPAIR" },
          stockCondition: "IN_REPAIR",
        }
      : l,
  ),
};
export const repairStock = (quantity: number) => ({
  items: quantity ? [{ product: CABLE, stockCondition: "IN_REPAIR", quantity }] : [],
  page: 1,
  size: 200,
  totalCount: quantity ? 1 : 0,
});
export const REPAIR_ANSWERS = {
  "/inventory/stock-transaction/tx-1": REPAIR_OUT,
  "/inventory/stock": repairStock(3),
};
export const DELIVERY = {
  id: "delivery-1",
  deliveryNo: "DL-1",
  route: "WAREHOUSE",
  status: "POSTED",
  project: PROJECT,
  customer: PARTNER,
  deliveryDate: "2026-12-01",
  version: 0,
  returns: [],
  lines: [
    { id: "delivery-line-1", lineNo: 1, product: CABLE, quantity: 5, returnedQuantity: 0 },
    { id: "delivery-line-2", lineNo: 2, product: CABLE, quantity: 2, returnedQuantity: 0 },
  ],
};
export const EQUIPMENT = {
  id: "equipment-1",
  product: UPS,
  serialNo: "SN-1",
  status: "DELIVERED",
  ownerType: "OWN",
  deliveredPartner: PARTNER,
  project: PROJECT,
  events: [],
  version: 0,
};

export const ok = (data: unknown) =>
  HttpResponse.json({ status: 200, code: "OK", message: "", data });
export const page = (items: unknown[]) =>
  ok({ items, page: 1, size: 50, totalCount: items.length });
export const gone = () =>
  HttpResponse.json(
    { status: 404, code: "NOT_FOUND", message: "대상을 찾을 수 없습니다", data: null },
    { status: 404 },
  );
export const doc = (value: unknown) => ({ "/project/trade-document/document-1": value });

export const tradeWith = (document: object, extra: object) =>
  doc({ ...document, lines: [tradeLine(1, CABLE, extra)] });
export const directWith = (extra: object) => tradeWith(DIRECT, { route: "DIRECT", ...extra });
export const loanLine = (lineNo: number, product: typeof CABLE) => ({
  ...LOAN_IN.lines[0],
  id: `loan-line-${lineNo}`,
  lineNo,
  product,
  movedQuantity: 0,
});
export const loanWith = (loan: typeof LOAN_IN, line: object, extra: object = {}) => ({
  "/loan/loan-1": { ...loan, ...extra, lines: [{ ...loan.lines[0], ...line }] },
});
export const returned = (returnedQuantity: number) => ({
  "/delivery/delivery-1": {
    ...DELIVERY,
    lines: [{ ...DELIVERY.lines[0], returnedQuantity }],
  },
});
export const month = (status: string) => ({
  "/inventory/period-closing/2026-12": { period: "2026-12", status, events: [] },
});
