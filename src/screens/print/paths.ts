/** 인쇄 화면의 주소. 화면은 열 때 불러오므로(router.tsx) 주소는 화면 파일과 나눠 둔다. */

/** 피킹 리스트 주소. 출고할 매출서(documentId)나 대여(loanId) 하나. */
export const PICKING_PATH = "/print/picking";
export const pickingOfDocument = (id: string) => `${PICKING_PATH}?documentId=${id}`;
export const pickingOfLoan = (id: string) => `${PICKING_PATH}?loanId=${id}`;

/** 실사표 주소. */
export const countSheetPath = (id: string) => `/print/stock-count/${id}`;
