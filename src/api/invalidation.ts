import type { QueryClient } from "@tanstack/react-query";
import { ME_KEY } from "../auth/me";

// 업무 처리가 끝나면 다시 불러올 캐시. API 행의 "하고 나면 바뀌는 것"을 따른다 (컨벤션 1절).
// 캐시 키는 이 파일에서만 만든다.

export const userKeys = {
  list: (params: object) => ["user", "list", params] as const,
  lists: ["user", "list"] as const,
  detail: (id: string) => ["user", "detail", id] as const,
  roles: ["user", "role"] as const,
  permissions: ["user", "permission"] as const,
  /** 승인자 목록: 역할의 권한·계정 사용 여부·삭제에 따라 바뀐다. */
  approvers: ["user", "approver"] as const,
  /** 재고 담당자 목록: 역할의 권한·계정 사용 여부·삭제에 따라 바뀐다. */
  stockOperators: ["user", "stock-operator"] as const,
};

/**
 * 역할 등록·수정·삭제: 역할 목록, 계정 목록(역할 이름이 보인다). 권한은 다음 요청부터 바뀌므로
 * 내 역할을 고쳤으면 내 정보(권한)도 (권한 매트릭스 1.6 R5).
 */
export function afterRoleChange(queryClient: QueryClient, mine: boolean) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: userKeys.roles }),
    queryClient.invalidateQueries({ queryKey: userKeys.lists }),
    queryClient.invalidateQueries({ queryKey: userKeys.approvers }),
    queryClient.invalidateQueries({ queryKey: userKeys.stockOperators }),
    mine ? queryClient.invalidateQueries({ queryKey: ME_KEY }) : undefined,
  ]);
}

/** 계정 등록: 사용자 목록, 승인자·재고 담당자 목록. */
export function afterUserCreate(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: userKeys.lists }),
    queryClient.invalidateQueries({ queryKey: userKeys.approvers }),
    queryClient.invalidateQueries({ queryKey: userKeys.stockOperators }),
  ]);
}

/** 계정 수정·비밀번호 초기화: 사용자 목록과 그 계정 상세, 승인자·재고 담당자 목록. 내 계정이면 내 정보(이름)도. */
export function afterUserChange(queryClient: QueryClient, id: string, myId: string | undefined) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: userKeys.lists }),
    queryClient.invalidateQueries({ queryKey: userKeys.approvers }),
    queryClient.invalidateQueries({ queryKey: userKeys.stockOperators }),
    queryClient.invalidateQueries({ queryKey: userKeys.detail(id) }),
    id === myId ? queryClient.invalidateQueries({ queryKey: ME_KEY }) : undefined,
  ]);
}

/** 계정 삭제: 사용자 목록, 승인자·재고 담당자 목록. 지운 계정의 상세는 버린다. */
export function afterUserDelete(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: userKeys.detail(id) });
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: userKeys.lists }),
    queryClient.invalidateQueries({ queryKey: userKeys.approvers }),
    queryClient.invalidateQueries({ queryKey: userKeys.stockOperators }),
  ]);
}

export const currencyKeys = {
  all: ["cost", "currency"] as const,
  list: (isActive?: boolean) => ["cost", "currency", { isActive }] as const,
};

/** 통화 등록·수정: 모든 통화 목록. 금액 입력 화면이 쓰는 켜진 통화 목록도 함께. */
export function afterCurrencyChange(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: currencyKeys.all });
}

/**
 * 단가(COST_VIEW 전용 조회). 거래 문서 품목 단가는 문서마다, 초기 재고 단가는 조건마다 둔다. 귀속월(마지막 처리일)·
 * 잠김·단가 없는 품목이 문서 수정·재고 처리·납품·월 마감으로 바뀌므로 그때마다 all을 무효화한다.
 */
export const priceKeys = {
  all: ["cost", "price"] as const,
  document: (id: string) => ["cost", "price", "document", id] as const,
  openings: ["cost", "price", "opening"] as const,
  openingList: (params: object) => ["cost", "price", "opening", params] as const,
  /** 부대비용 목록(조건마다). 귀속월 잠김이 월 마감으로 바뀐다. */
  extras: ["cost", "price", "extra"] as const,
  extraList: (params: object) => ["cost", "price", "extra", params] as const,
  /** 빌려준 대차의 대여료. 마지막 정산일·기한 기준 귀속월이 정산·기한 바꾸기로 바뀐다. */
  loanFee: (loanId: string) => ["cost", "price", "loan-fee", loanId] as const,
};

/** S-87 금액 변경 이력. S-94처럼 조회 화면만 쓰므로 처리 뒤 무효화하지 않는다(열 때 다시 읽는다). */
export const costChangeKeys = {
  list: (params: object) => ["cost", "change", params] as const,
};

/**
 * S-86 창고 재고 평가액. 재고 처리·단가 수정마다 바뀌지만 조회 화면만 쓰므로 처리 뒤 무효화하지 않는다(열 때 다시
 * 읽는다).
 */
export const valuationKeys = {
  list: (params: object) => ["cost", "valuation", params] as const,
};

/** 거래 문서 품목 단가 넣기·고치기·비우기: 그 문서의 단가. */
export function afterLinePriceChange(queryClient: QueryClient, documentId: string) {
  return queryClient.invalidateQueries({ queryKey: priceKeys.document(documentId) });
}

/**
 * S-31 프로젝트 금액·마진. 문서·재고 처리·단가로도 바뀌지만 그 화면들은 따로 있어 열 때 다시 읽는다. 같은 화면에서
 * 바꾸는 부대비용·배정만 무효화한다.
 */
export const marginKeys = {
  all: ["cost", "margin"] as const,
  project: (projectId: string) => ["cost", "margin", projectId] as const,
};

/** 부대비용 넣기·고치기·삭제: 부대비용 목록(프로젝트·대차 화면의 칸), 프로젝트 마진. */
export function afterExtraCostChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: priceKeys.extras }),
    queryClient.invalidateQueries({ queryKey: marginKeys.all }),
  ]);
}

/** 대여료 넣기·고치기·비우기: 그 대차의 대여료. */
export function afterLoanFeeChange(queryClient: QueryClient, loanId: string) {
  return queryClient.invalidateQueries({ queryKey: priceKeys.loanFee(loanId) });
}

/** 초기 재고 단가 넣기·고치기·비우기: 초기 재고 단가 목록. */
export function afterOpeningCostChange(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: priceKeys.openings });
}

export const categoryKeys = {
  all: ["product", "category"] as const,
  list: (params: object) => ["product", "category", "list", params] as const,
  detail: (id: string) => ["product", "category", "detail", id] as const,
};

/** 품목군 등록·수정·삭제: 모든 품목군 목록. 제품 화면이 쓰는 사용 중 품목군 목록도 함께. */
export function afterCategoryChange(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: categoryKeys.all });
}

export const productKeys = {
  lists: ["product", "list"] as const,
  list: (params: object) => ["product", "list", params] as const,
  detail: (id: string) => ["product", "detail", id] as const,
  changes: (id: string, params?: object) =>
    params ? (["product", "change", id, params] as const) : (["product", "change", id] as const),
};

/** 제품 등록: 제품 목록 (API "제품 등록"). 재고는 0이라 다른 화면은 그대로다. */
export function afterProductCreate(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: productKeys.lists });
}

/** 제품 수정·사용 중지·다시 사용: 제품 목록, 그 제품 상세와 변경 이력. */
export function afterProductChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: productKeys.lists }),
    queryClient.invalidateQueries({ queryKey: productKeys.detail(id) }),
    queryClient.invalidateQueries({ queryKey: productKeys.changes(id) }),
  ]);
}

/** 제품 삭제: 제품 목록. 지운 제품의 상세·이력은 버린다. */
export function afterProductDelete(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: productKeys.detail(id) });
  queryClient.removeQueries({ queryKey: productKeys.changes(id) });
  return queryClient.invalidateQueries({ queryKey: productKeys.lists });
}

export const bundleKeys = {
  all: ["bundle"] as const,
  lists: ["bundle", "list"] as const,
  list: (params: object) => ["bundle", "list", params] as const,
  detail: (id: string) => ["bundle", "detail", id] as const,
};

/** 구성 묶음 등록·수정: 묶음 목록과 그 묶음 상세. */
export function afterBundleChange(queryClient: QueryClient, id?: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: bundleKeys.lists }),
    id ? queryClient.invalidateQueries({ queryKey: bundleKeys.detail(id) }) : undefined,
  ]);
}

/** 구성 묶음 삭제: 묶음 목록. 지운 묶음의 상세는 버린다. */
export function afterBundleDelete(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: bundleKeys.detail(id) });
  return queryClient.invalidateQueries({ queryKey: bundleKeys.lists });
}

export const warehouseKeys = {
  all: ["warehouse"] as const,
  list: (params: object) => ["warehouse", "list", params] as const,
  detail: (id: string) => ["warehouse", "detail", id] as const,
  locations: ["warehouse", "location"] as const,
  locationList: (params: object) => ["warehouse", "location", params] as const,
};

/** 창고 등록·수정·삭제: 창고 목록·상세와 위치 목록(창고 이름이 보인다), 재고의 창고별 보기. 고르기용 창고 목록도 함께. */
export function afterWarehouseChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: warehouseKeys.all }),
    queryClient.invalidateQueries({ queryKey: inventoryKeys.stocks }),
  ]);
}

/** 위치 등록·수정·삭제: 위치 목록. */
export function afterLocationChange(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: warehouseKeys.locations });
}

export const partnerKeys = {
  lists: ["partner", "list"] as const,
  list: (params: object) => ["partner", "list", params] as const,
  detail: (id: string) => ["partner", "detail", id] as const,
};

/** 거래처 등록: 거래처 목록. */
export function afterPartnerCreate(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: partnerKeys.lists });
}

/** 거래처 수정·담당자 추가·수정·삭제: 거래처 목록(주 담당자가 보인다)과 그 거래처 상세. */
export function afterPartnerChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: partnerKeys.lists }),
    queryClient.invalidateQueries({ queryKey: partnerKeys.detail(id) }),
  ]);
}

/** 거래처 삭제: 거래처 목록. 지운 거래처의 상세는 버린다. */
export function afterPartnerDelete(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: partnerKeys.detail(id) });
  return queryClient.invalidateQueries({ queryKey: partnerKeys.lists });
}

export const inventoryKeys = {
  stocks: ["inventory", "stock"] as const,
  stock: (params: object) => ["inventory", "stock", params] as const,
  stockByWarehouse: (params: object) => ["inventory", "stock", "warehouse", params] as const,
  transactions: ["inventory", "transaction"] as const,
  transactionList: (params: object) => ["inventory", "transaction", "list", params] as const,
  transactionLines: (params: object) => ["inventory", "transaction", "line", params] as const,
  transaction: (id: string) => ["inventory", "transaction", "detail", id] as const,
  cutover: ["inventory", "cutover"] as const,
};

export const stockCountKeys = {
  all: ["inventory", "stock-count"] as const,
  lists: ["inventory", "stock-count", "list"] as const,
  list: (params: object) => ["inventory", "stock-count", "list", params] as const,
  detail: (id: string) => ["inventory", "stock-count", "detail", id] as const,
};

/** 실사 준비: 실사 목록. 잠금은 시작할 때 걸려 다른 화면은 그대로다. */
export function afterStockCountPrepare(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: stockCountKeys.lists });
}

/**
 * 실사 시작·수량 입력: 실사 목록(상태)과 그 실사 상세. 시작은 잠금만 걸고 장부는 바꾸지 않는다. 받은 응답으로
 * 상세를 바로 바꾸고 나머지를 다시 부른다.
 */
export function afterStockCountChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: stockCountKeys.lists }),
    queryClient.invalidateQueries({ queryKey: stockCountKeys.detail(id) }),
  ]);
}

/**
 * 실사 제출·취소: 실사 목록과 상세, 승인·확인 대기함(제출하면 승인 요청이 생기고, 승인 대기 중 취소하면 요청이
 * 닫힌다)과 알림(승인자로 나를 고르면 내 알림이 생긴다). 차이 없이 끝나도 장부는 바뀌지 않는다.
 */
export function afterStockCountSubmit(queryClient: QueryClient, id: string) {
  return Promise.all([
    afterStockCountChange(queryClient, id),
    queryClient.invalidateQueries({ queryKey: ["admin", "review"] }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  ]);
}

export const equipmentKeys = {
  all: ["equipment"] as const,
  list: (params: object) => ["equipment", "list", params] as const,
  detail: (id: string) => ["equipment", "detail", id] as const,
};

/** 보증은 장비 키 아래에 둔다. 장비가 바뀌는 처리(납품·교체 등)가 equipmentKeys.all로 함께 지운다. */
/**
 * 홈 화면 집계(S-10). 거의 모든 재고·배정·문서 처리가 숫자를 바꾸지만 홈에서만 쓰고 홈에는 처리 동작이 없다.
 * 그래서 처리마다 무효화하지 않고, 기본 staleTime 0으로 홈을 열 때마다 다시 읽는다.
 */
export const dashboardKeys = {
  home: ["dashboard", "home"] as const,
};

export const warrantyKeys = {
  all: ["equipment", "warranty"] as const,
  list: (params: object) => ["equipment", "warranty", "list", params] as const,
  detail: (id: string) => ["equipment", "warranty", "detail", id] as const,
};

/** 기준일 정하기: 기준일. */
export function afterCutoverChange(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: inventoryKeys.cutover });
}

/**
 * 초기 재고 넣기·위치 옮기기: 재고 목록, 처리 이력(묶음·줄), 장비 목록·상세(새 장비, 옮긴 장비의 위치·이력),
 * 배정(재고가 바뀌면 배정 가능 수량·장비가, 출고·처리 취소는 배정 소진도, 입고·검수 판정은 예정 배정 전환도
 * 바뀐다), 알림(검수 대기 재고·발주 잔량이 줄어 배정이 풀리면 배정한 사람에게 알림이 생긴다, #88). 초기 재고를
 * 넣으면 기준일이 잠기므로 기준일도.
 */
export function afterStockMove(queryClient: QueryClient, opening = false) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: inventoryKeys.stocks }),
    queryClient.invalidateQueries({ queryKey: inventoryKeys.transactions }),
    queryClient.invalidateQueries({ queryKey: equipmentKeys.all }),
    queryClient.invalidateQueries({ queryKey: allocationKeys.all }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
    opening ? queryClient.invalidateQueries({ queryKey: inventoryKeys.cutover }) : undefined,
    // 초기 재고 단가 목록(줄이 생기거나 취소된다)과 품목 단가의 마지막 처리일 귀속월.
    queryClient.invalidateQueries({ queryKey: priceKeys.all }),
    // 프로젝트 진행표의 입고·납품·배정 단계(검수 판정은 검수 대기 배정을 보유로 바꾼다).
    queryClient.invalidateQueries({ queryKey: projectKeys.progressAll }),
  ]);
}

/**
 * 발주 입고: 위치 옮기기와 같은 것(재고·처리 이력·장비)에 더해 그 거래 문서(처리 수량·잔량·상태), 거래 문서
 * 목록(잔량 조건), 프로젝트 상세(문서 목록의 상태).
 */
export function afterReceipt(queryClient: QueryClient, documentId: string) {
  return Promise.all([
    afterStockMove(queryClient),
    queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.lists }),
    queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.detail(documentId) }),
    queryClient.invalidateQueries({ queryKey: ["project", "detail"] }),
  ]);
}

/**
 * 창고 출고: 발주 입고와 같은 것(재고·처리 이력·장비 상태, 그 매출서, 문서 목록, 프로젝트 상세)에 더해 납품
 * 현황(회차가 생긴다). 구성 묶음 납품이면 그 묶음의 이력(hasHistory)도 바뀐다.
 */
export function afterIssue(queryClient: QueryClient, documentId: string, bundleId?: string) {
  return Promise.all([
    afterReceipt(queryClient, documentId),
    queryClient.invalidateQueries({ queryKey: deliveryKeys.all }),
    bundleId ? afterBundleChange(queryClient, bundleId) : undefined,
  ]);
}

export const deliveryKeys = {
  all: ["delivery"] as const,
  list: (params: object) => ["delivery", "list", params] as const,
  detail: (id: string) => ["delivery", "detail", id] as const,
};

/**
 * 현장 직납·직납 회차 취소: 납품 현황·회차 상세, 거래 문서 전부(매출과 여러 발주 문서의 처리 수량·잔량·상태),
 * 프로젝트 상세(문서 상태), 장비 목록·상세(납품 완료로 생기거나 입고 취소가 된 장비), 차입 직납이면 대차 품목의
 * 받은 수량. 창고 재고는 그대로다(INV-34).
 */
export function afterDirectDelivery(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: deliveryKeys.all }),
    queryClient.invalidateQueries({ queryKey: ["project"] }),
    queryClient.invalidateQueries({ queryKey: equipmentKeys.all }),
    queryClient.invalidateQueries({ queryKey: loanKeys.all }),
    // 납품 회차가 품목 단가의 마지막 처리일을 바꾼다.
    queryClient.invalidateQueries({ queryKey: priceKeys.all }),
  ]);
}

/**
 * 발주 없이 입고: 위치 옮기기와 같은 것(재고·처리 이력·장비)에 더해 승인·확인 대기함(확인 요청이 같이
 * 생긴다)과 알림(승인자로 나를 고르면 내 알림이 생긴다). 관련 발주는 출처로만 남아 거래 문서는 바뀌지 않는다.
 */
export function afterUnplannedReceipt(queryClient: QueryClient) {
  return Promise.all([
    afterStockMove(queryClient),
    queryClient.invalidateQueries({ queryKey: reviewKeys.lists }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  ]);
}

/**
 * 처리 취소: 재고·처리 이력·장비(되돌린 위치·상태), 원래 묶음 상세(취소된 줄), 거래 문서 전부(처리 수량·잔량·
 * 상태가 되돌아간 문서를 화면이 모른다), 프로젝트 상세(문서 상태), 납품 현황(출고 취소·정정은 회차를 취소한다).
 */
export function afterReversal(queryClient: QueryClient) {
  return Promise.all([
    afterStockMove(queryClient),
    // 대차 받기·출고·연결 초기 재고·차입 직납의 취소는 대차 품목의 받은·내보낸 수량을 내린다.
    queryClient.invalidateQueries({ queryKey: loanKeys.all }),
    queryClient.invalidateQueries({ queryKey: ["project"] }),
    queryClient.invalidateQueries({ queryKey: deliveryKeys.all }),
  ]);
}

/**
 * 고객 반품·교체해 주기·공급사 반품: 재고·처리 이력·장비(상태·납품처·교체 연결·보증), 배정·알림, 거래 문서
 * 전부(매출·매입 처리 수량, 환불이면 품목 수량)와 프로젝트 상세(문서 상태), 납품 현황(반품 수량·반품 기록).
 */
export function afterReturn(queryClient: QueryClient) {
  return afterReversal(queryClient);
}

/**
 * 장비 시리얼·메모 수정: 장비 목록과 그 장비 상세(이력). 확인된 시리얼을 바꾸면 확인 요청이 생기므로
 * 승인·확인 대기함과 알림(승인자로 나를 고른 경우)도. 재고 수량은 바뀌지 않는다.
 */
/** 장비 보증 넣기·고치기: 보증 목록·상세, 장비 목록·상세(보증 요약). 만료일이 바뀌면 만료 알림은 다음 날 작업이 보낸다. */
export function afterWarrantyChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: warrantyKeys.all }),
    queryClient.invalidateQueries({ queryKey: ["equipment", "list"] }),
    queryClient.invalidateQueries({ queryKey: equipmentKeys.detail(id) }),
  ]);
}

export function afterEquipmentChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["equipment", "list"] }),
    queryClient.invalidateQueries({ queryKey: equipmentKeys.detail(id) }),
    // 보증 목록·상세도 시리얼을 보인다.
    queryClient.invalidateQueries({ queryKey: warrantyKeys.all }),
    queryClient.invalidateQueries({ queryKey: reviewKeys.lists }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  ]);
}

/**
 * 폐기 요청: 처리 이력(승인 대기 묶음이 생긴다), 승인·확인 대기함(승인 요청), 알림(승인자로 나를 고르면).
 * 재고·장비는 승인해야 바뀐다.
 */
export function afterDisposalRequest(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: inventoryKeys.transactions }),
    queryClient.invalidateQueries({ queryKey: reviewKeys.lists }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  ]);
}

/** 현장 수리 기록: 그 장비 상세(이력). 재고·장비 상태·마지막 처리일은 그대로다. */
export function afterFieldRepair(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: equipmentKeys.detail(id) });
}

/** 기준일 전 납품 장비 등록: 장비 목록. 원장 없이 들어가므로 재고는 그대로다. 기준일이 잠긴다. */
export function afterPreCutoverDelivery(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["equipment", "list"] }),
    queryClient.invalidateQueries({ queryKey: inventoryKeys.cutover }),
  ]);
}

export const allocationKeys = {
  all: ["allocation"] as const,
  list: (params: object) => ["allocation", "list", params] as const,
  detail: (id: string) => ["allocation", "detail", id] as const,
  available: (productId: string) => ["allocation", "available", productId] as const,
  // available(productId) 아래에 둬서 배정 가능 수량을 지우면 장비 후보도 지워진다.
  availableEquipment: (productId: string, params: object) =>
    ["allocation", "available", productId, "equipment", params] as const,
};

/**
 * 배정하기·수량 바꾸기·옮기기·해제: 배정 목록·상세·배정 가능 수량(프로젝트 상세의 배정도 이 목록이다), 재고
 * 목록(배정·배정 가능 수량), 프로젝트 마진(배정 재고가 예정 원가다), 프로젝트 진행표(배정·모자람). 장부는 바뀌지 않는다.
 */
export function afterAllocationChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: allocationKeys.all }),
    queryClient.invalidateQueries({ queryKey: inventoryKeys.stocks }),
    queryClient.invalidateQueries({ queryKey: marginKeys.all }),
    queryClient.invalidateQueries({ queryKey: projectKeys.progressAll }),
  ]);
}

export const projectKeys = {
  lists: ["project", "list"] as const,
  list: (params: object) => ["project", "list", params] as const,
  detail: (id: string) => ["project", "detail", id] as const,
  /** S-31 진행표(제품별 발주·입고·매출·납품·배정). 문서·재고 처리·배정이 모두 숫자를 바꾼다. */
  progressAll: ["project", "progress"] as const,
  progress: (id: string) => ["project", "progress", id] as const,
};

export const tradeDocumentKeys = {
  lists: ["project", "trade-document", "list"] as const,
  list: (params: object) => ["project", "trade-document", "list", params] as const,
  detail: (id: string) => ["project", "trade-document", "detail", id] as const,
};

/** 프로젝트 만들기: 프로젝트 목록. */
export function afterProjectCreate(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: projectKeys.lists });
}

/** 프로젝트 수정: 프로젝트 목록과 그 상세. 문서에 프로젝트 이름이 보이므로 거래 문서도. */
export function afterProjectChange(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: projectKeys.lists }),
    queryClient.invalidateQueries({ queryKey: projectKeys.detail(id) }),
    queryClient.invalidateQueries({ queryKey: ["project", "trade-document"] }),
  ]);
}

/** 프로젝트 삭제: 프로젝트 목록. 지운 프로젝트의 상세는 버린다. */
export function afterProjectDelete(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: projectKeys.detail(id) });
  queryClient.removeQueries({ queryKey: projectKeys.progress(id) });
  return queryClient.invalidateQueries({ queryKey: projectKeys.lists });
}

/** 프로젝트의 매입·매출 비교(S-35). 조건(문서 고르기·다른 것만)마다 따로 둔다. */
export const comparisonKeys = {
  all: ["project", "comparison"] as const,
  detail: (projectId: string, params: object) =>
    ["project", "comparison", projectId, params] as const,
};

/**
 * 거래 문서 만들기·수정·확정·삭제·취소·잔량 마감·매출서로 복사·복구: 거래 문서 목록과 그 상세, 프로젝트
 * 목록(문서 구분·거래처 조건)과 상세(문서 목록), 진행표, 매입·매출 비교. 프로젝트를 옮기면 두 프로젝트가
 * 바뀌므로 프로젝트 상세·진행표·비교는 모두.
 */
export function afterTradeDocumentChange(queryClient: QueryClient, id?: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.lists }),
    id ? queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.detail(id) }) : undefined,
    queryClient.invalidateQueries({ queryKey: ["project", "list"] }),
    queryClient.invalidateQueries({ queryKey: ["project", "detail"] }),
    queryClient.invalidateQueries({ queryKey: projectKeys.progressAll }),
    queryClient.invalidateQueries({ queryKey: comparisonKeys.all }),
    // 문서 일자·품목이 단가의 귀속월·단가 없는 품목 수를 바꾼다.
    id ? queryClient.invalidateQueries({ queryKey: priceKeys.document(id) }) : undefined,
  ]);
}

/** 품목 잔량 마감: 거래 문서가 바뀐 것에 더해, 예정 배정이 풀렸으면 배정과 알림(배정한 사람에게 간다). */
export function afterLineClose(queryClient: QueryClient, id: string, released: boolean) {
  return Promise.all([
    afterTradeDocumentChange(queryClient, id),
    released ? queryClient.invalidateQueries({ queryKey: allocationKeys.all }) : undefined,
    released ? queryClient.invalidateQueries({ queryKey: notificationKeys.all }) : undefined,
  ]);
}

export const loanKeys = {
  all: ["loan"] as const,
  lists: ["loan", "list"] as const,
  list: (params: object) => ["loan", "list", params] as const,
  detail: (id: string) => ["loan", "detail", id] as const,
};

/**
 * 대차 문서 만들기·수정·삭제·복구·기한 바꾸기·대여 승인 요청: 대차 목록과 그 상세. 대여·상대 업체·품목이 바뀌거나 기한을 바꾸면
 * 승인·확인 요청이 생기거나 닫히므로 대기함도. 기한 기준 대여료는 귀속월이 바뀐다. 재고는 바뀌지 않는다.
 */
export function afterLoanChange(queryClient: QueryClient, id?: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: loanKeys.lists }),
    id ? queryClient.invalidateQueries({ queryKey: loanKeys.detail(id) }) : undefined,
    id ? queryClient.invalidateQueries({ queryKey: priceKeys.loanFee(id) }) : undefined,
    queryClient.invalidateQueries({ queryKey: reviewKeys.lists }),
  ]);
}

export const reviewKeys = {
  lists: ["admin", "review", "list"] as const,
  list: (params: object) => ["admin", "review", "list", params] as const,
  detail: (id: string) => ["admin", "review", "detail", id] as const,
};

export const notificationKeys = {
  all: ["admin", "notification"] as const,
  list: (params: object) => ["admin", "notification", params] as const,
};

/**
 * 차입 받기·대여 출고·임시 설치: 재고·처리 이력·장비(상태·위치·프로젝트), 배정·알림과 그 대차 문서(받은·내보낸 수량),
 * 대차 목록.
 */
export function afterLoanMove(queryClient: QueryClient, id: string) {
  return Promise.all([
    afterStockMove(queryClient),
    queryClient.invalidateQueries({ queryKey: loanKeys.lists }),
    queryClient.invalidateQueries({ queryKey: loanKeys.detail(id) }),
  ]);
}

/**
 * 대차 정산·정산 취소: 받기·내보내기와 같은 것(재고·처리 이력·장비, 상환이면 배정 소진·알림, 대차 문서·목록)에 더해
 * 전환한 거래 문서(처리 수량·잔량·상태)와 거래 문서 목록, 프로젝트 상세(문서 상태).
 */
export function afterLoanSettle(queryClient: QueryClient, id: string) {
  return Promise.all([
    afterLoanMove(queryClient, id),
    queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.lists }),
    queryClient.invalidateQueries({ queryKey: ["project", "trade-document", "detail"] }),
    queryClient.invalidateQueries({ queryKey: ["project", "detail"] }),
  ]);
}

/**
 * 정산 방식 바꾸기: 대차 문서·목록(변경 이력). 임시 설치를 납품으로 바꿨으면 창고 출고와 같은 것(재고·처리 이력·장비,
 * 매출서 처리 수량·잔량, 프로젝트, 납품 현황)도.
 */
export function afterLoanMethodChange(queryClient: QueryClient, id: string, delivered: boolean) {
  return Promise.all([
    afterLoanChange(queryClient, id),
    delivered ? afterLoanSettle(queryClient, id) : undefined,
    delivered ? queryClient.invalidateQueries({ queryKey: deliveryKeys.all }) : undefined,
  ]);
}

/**
 * 승인·반려·확인·거두기(거두기는 반려와 같은 것이 바뀐다): 대기함 목록과 그 요청 상세, 알림(반려하면 요청자·실사 담당자에게 알림이 생긴다. 자기
 * 요청일 수 있다). 실사 차이를 승인하면 실사 조정이 기록되므로 실사와 재고·처리 이력·장비도, 반려하면 실사가
 * 진행 중으로 돌아가므로 실사도. 폐기는 승인하면 재고·장비가, 반려해도 승인 대기 묶음의 상태가 바뀐다. 대여 승인·반려는 대차
 * 문서의 승인 상태가 바뀐다. 동급 모델 정산은 승인하면 재고·장비·대차 정산이, 반려하면 정산 기록이 바뀐다.
 * 사후 확인(발주 없이 입고·시리얼 변경·대차 기한 변경)은 대상이 그대로지만 대상 상세가 보이는 요청 상태가 바뀐다.
 * targetId(요청의 대상)를 모르면 그 종류의 상세를 모두 다시 읽는다.
 */
export function afterReviewDecision(
  queryClient: QueryClient,
  id: string,
  requestType?: string,
  targetId?: string,
) {
  const confirmTarget = CONFIRM_TARGET_DETAIL[requestType ?? ""];
  return Promise.all([
    confirmTarget
      ? queryClient.invalidateQueries({ queryKey: confirmTarget(targetId) })
      : undefined,
    queryClient.invalidateQueries({ queryKey: reviewKeys.lists }),
    queryClient.invalidateQueries({ queryKey: reviewKeys.detail(id) }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
    requestType === "COUNT_DIFFERENCE"
      ? Promise.all([
          queryClient.invalidateQueries({ queryKey: stockCountKeys.all }),
          afterStockMove(queryClient),
        ])
      : undefined,
    // 폐기 승인은 재고·장비를 바꾸고, 반려도 승인 대기 묶음의 상태를 바꾼다.
    requestType === "DISPOSAL" ? afterStockMove(queryClient) : undefined,
    // 대여 승인·반려는 대차 문서의 승인 상태를 바꾼다.
    requestType === "LOAN_OUT"
      ? queryClient.invalidateQueries({ queryKey: loanKeys.all })
      : undefined,
    requestType === "EQUIVALENT_SETTLEMENT"
      ? Promise.all([
          queryClient.invalidateQueries({ queryKey: loanKeys.all }),
          afterStockMove(queryClient),
        ])
      : undefined,
  ]);
}

/** 사후 확인 요청 유형 → 대상 상세의 캐시 키(대상 id가 없으면 그 종류의 상세 전부). */
const CONFIRM_TARGET_DETAIL: Record<string, (targetId?: string) => readonly unknown[]> = {
  UNPLANNED_RECEIPT: (t) =>
    t ? inventoryKeys.transaction(t) : ["inventory", "transaction", "detail"],
  SERIAL_CHANGE: (t) => (t ? equipmentKeys.detail(t) : ["equipment", "detail"]),
  LOAN_DUE_CHANGE: (t) => (t ? loanKeys.detail(t) : ["loan", "detail"]),
};

/** 첨부 목록(대상마다). 올리기·삭제 뒤 그 대상의 목록만 다시 읽는다. */
export const attachmentKeys = {
  all: ["importing", "attachment"] as const,
  target: (targetId: string) => ["importing", "attachment", targetId] as const,
  list: (targetId: string, params: object) =>
    ["importing", "attachment", targetId, params] as const,
};

/** 첨부 올리기·삭제: 그 대상의 첨부 목록. 같은 내용 경고는 서버가 그때 찾으므로 다른 캐시는 없다. */
export function afterAttachmentChange(queryClient: QueryClient, targetId: string) {
  return queryClient.invalidateQueries({ queryKey: attachmentKeys.target(targetId) });
}

export const periodClosingKeys = {
  all: ["inventory", "period-closing"] as const,
  list: (params: object) => ["inventory", "period-closing", "list", params] as const,
  detail: (period: string) => ["inventory", "period-closing", "detail", period] as const,
};

/** S-94 변경 이력. 이력은 업무 처리마다 늘지만 조회 화면만 쓰므로 처리 뒤 무효화하지 않는다(열 때 다시 읽는다). */
export const changeHistoryKeys = {
  all: ["admin", "changes"] as const,
  list: (params: object) => ["admin", "changes", params] as const,
};

export const integrityKeys = {
  all: ["admin", "integrity"] as const,
  list: (params: object) => ["admin", "integrity", params] as const,
};

/**
 * 정합성 점검 실행: 점검 결과 목록, 월 마감 목록(열린 결과 수), 알림(새로 걸린 것이 있으면 AUDIT_VIEW
 * 권한자에게 알림이 생긴다).
 */
export function afterIntegrityRun(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: integrityKeys.all }),
    queryClient.invalidateQueries({ queryKey: periodClosingKeys.all }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  ]);
}

/**
 * 월 마감·해제: 월 마감 목록. 마감은 직전에 점검을 다시 돌리므로(실패해도 결과는 남는다) 점검 결과와 알림도.
 * 처리 상세의 "재고 조정" 버튼도 마감 목록을 본다. 단가의 잠김도 바뀐다.
 */
export function afterPeriodChange(queryClient: QueryClient) {
  return Promise.all([
    afterIntegrityRun(queryClient),
    // 단가의 잠김(귀속월 마감)이 바뀐다.
    queryClient.invalidateQueries({ queryKey: priceKeys.all }),
  ]);
}

/**
 * 재고 조정: 처리 취소와 같다(재고·처리 이력·장비, 발주 처리 수량을 고치면 거래 문서·프로젝트 상세).
 */
export function afterAdjustment(queryClient: QueryClient) {
  return afterReversal(queryClient);
}

/** 알림 읽음 표시: 알림 목록과 읽지 않은 수. */
export function afterNotificationRead(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: notificationKeys.all });
}

/** 알림 대상 종류(TargetRef.type)마다 그 상세 화면이 읽는 캐시. */
const NOTIFICATION_TARGET_KEYS: Record<string, (id: string) => QueryKeys> = {
  STOCK_TRANSACTION: (id) => [inventoryKeys.transaction(id)],
  LOAN_DOCUMENT: (id) => [loanKeys.detail(id)],
  STOCK_COUNT: (id) => [stockCountKeys.detail(id)],
  REVIEW_REQUEST: (id) => [reviewKeys.detail(id)],
  // 보증 만료 알림도 장비로 간다. 장비 상세의 보증 칸은 따로 읽는다.
  EQUIPMENT: (id) => [equipmentKeys.detail(id), warrantyKeys.detail(id)],
  PRODUCT: (id) => [productKeys.detail(id)],
  TRADE_DOCUMENT: (id) => [tradeDocumentKeys.detail(id)],
  ALLOCATION: (id) => [allocationKeys.detail(id)],
};
type QueryKeys = (readonly unknown[])[];

/**
 * 알림을 눌러 대상 화면으로 갈 때: 그 대상의 상세(승인·반려 알림이면 승인·확인 목록과 대기 수도). 이미 그 화면에 있으면
 * 주소가 같아 화면이 다시 읽지 않으므로, 알림이 말하는 새 상태(승인됨 등)를 보이려면 여기서 지운다.
 */
export function afterNotificationOpen(
  queryClient: QueryClient,
  n: { notificationType?: string; target?: { type?: string; id?: string } },
) {
  const { type, id } = n.target ?? {};
  const keys: QueryKeys = type && id ? (NOTIFICATION_TARGET_KEYS[type]?.(id) ?? []) : [];
  if (n.notificationType === "INTEGRITY_ALERT") keys.push(integrityKeys.all);
  if (n.notificationType === "WARRANTY_EXPIRING") keys.push(warrantyKeys.all);
  if (n.notificationType?.startsWith("REVIEW_")) keys.push(reviewKeys.lists);
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
