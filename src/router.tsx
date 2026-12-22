import type { ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { Can, type Permission } from "./auth/can";
import { CHANGES_PATH } from "./screens/admin/changes";
import { COST_CHANGES_PATH } from "./screens/cost/costChanges";
import { VALUATION_PATH } from "./screens/cost/valuation";
import { INTEGRITY_PATH } from "./screens/admin/integrity";
import { REVIEWS_PATH } from "./screens/admin/reviews";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATIONS_PATH,
  allocationPath,
} from "./screens/allocation/allocations";
import { AppLayout } from "./screens/common/AppLayout";
import { lazyScreen } from "./screens/common/lazyScreen";
import { NoPermission, NotFoundScreen, ScreenError } from "./screens/common/ErrorScreens";
import { LoginScreen } from "./screens/common/LoginScreen";
import { PASSWORD_PATH } from "./screens/common/paths";
import { CURRENCIES_PATH } from "./screens/cost/currencies";
import {
  BUNDLE_ISSUE_PATH,
  DELIVERIES_PATH,
  DIRECT_DELIVERY_PATH,
} from "./screens/delivery/deliveries";
import {
  CUSTOMER_RETURN_PATH,
  EXCHANGE_PATH,
  SUPPLIER_RETURN_PATH,
} from "./screens/delivery/returns";
import { PARTNER_NEW_PATH, PARTNERS_PATH } from "./screens/partner/partners";
import { EQUIPMENT_PATH, PRE_CUTOVER_PATH } from "./screens/equipment/equipment";
import { WARRANTY_PATH } from "./screens/equipment/warranties";
import {
  DISPOSAL_PATH,
  INSPECTION_PATH,
  ISSUE_PATH,
  OPENING_PATH,
  RECEIPT_PATH,
  REPAIR_IN_PATH,
  REPAIR_OUT_PATH,
  STOCK_PATH,
  TRANSACTIONS_PATH,
  TRANSFER_PATH,
  UNPLANNED_RECEIPT_PATH,
  adjustmentPath,
} from "./screens/inventory/inventory";
import { CLOSING_PATH } from "./screens/inventory/closing";
import { OPENING_COSTS_PATH, UNPLANNED_COSTS_PATH } from "./screens/cost/prices";
import { countSheetPath, PICKING_PATH } from "./screens/print/paths";
import { STOCK_COUNTS_PATH } from "./screens/inventory/stockCounts";
import { CATEGORIES_PATH } from "./screens/product/categories";
import {
  DELETED_LOANS_PATH,
  LOAN_NEW_PATH,
  loanIssuePath,
  loanMethodPath,
  loanReceivePath,
  LOANS_PATH,
  loanSettlePath,
  loanTempInstallPath,
} from "./screens/loan/loans";
import {
  comparisonPath,
  DELETED_DOCUMENTS_PATH,
  PROJECTS_PATH,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
} from "./screens/project/projects";
import { BUNDLE_NEW_PATH, BUNDLES_PATH } from "./screens/product/bundles";
import { PRODUCT_NEW_PATH, PRODUCTS_PATH } from "./screens/product/products";
import { ROLES_PATH } from "./screens/user/roles";
import { USERS_PATH } from "./screens/user/users";
import { WAREHOUSES_PATH } from "./screens/warehouse/warehouses";

// 화면은 열 때 불러온다(lazyScreen). 여기서 화면 파일을 바로 import하면 모든 화면이 첫 묶음과 화면 테스트마다 딸려 온다.
// 다른 화면이 쓰는 주소는 화면 파일이 아니라 옆의 .ts에 둔다.
const HomeScreen = lazyScreen(() => import("./screens/home/HomeScreen"), "HomeScreen");
const PasswordScreen = lazyScreen(
  () => import("./screens/common/PasswordScreen"),
  "PasswordScreen",
);
const ProductListScreen = lazyScreen(
  () => import("./screens/product/ProductListScreen"),
  "ProductListScreen",
);
const ProductCreateScreen = lazyScreen(
  () => import("./screens/product/ProductCreateScreen"),
  "ProductCreateScreen",
);
const ProductDetailScreen = lazyScreen(
  () => import("./screens/product/ProductDetailScreen"),
  "ProductDetailScreen",
);
const BundleListScreen = lazyScreen(
  () => import("./screens/product/BundleListScreen"),
  "BundleListScreen",
);
const BundleCreateScreen = lazyScreen(
  () => import("./screens/product/BundleCreateScreen"),
  "BundleCreateScreen",
);
const BundleDetailScreen = lazyScreen(
  () => import("./screens/product/BundleDetailScreen"),
  "BundleDetailScreen",
);
const WarehouseScreen = lazyScreen(
  () => import("./screens/warehouse/WarehouseScreen"),
  "WarehouseScreen",
);
const PartnerListScreen = lazyScreen(
  () => import("./screens/partner/PartnerListScreen"),
  "PartnerListScreen",
);
const PartnerCreateScreen = lazyScreen(
  () => import("./screens/partner/PartnerCreateScreen"),
  "PartnerCreateScreen",
);
const PartnerDetailScreen = lazyScreen(
  () => import("./screens/partner/PartnerDetailScreen"),
  "PartnerDetailScreen",
);
const ProjectListScreen = lazyScreen(
  () => import("./screens/project/ProjectListScreen"),
  "ProjectListScreen",
);
const ProjectDetailScreen = lazyScreen(
  () => import("./screens/project/ProjectDetailScreen"),
  "ProjectDetailScreen",
);
const TradeDocumentListScreen = lazyScreen(
  () => import("./screens/project/TradeDocumentListScreen"),
  "TradeDocumentListScreen",
);
const TradeDocumentCreateScreen = lazyScreen(
  () => import("./screens/project/TradeDocumentFormScreen"),
  "TradeDocumentCreateScreen",
);
const TradeDocumentEditScreen = lazyScreen(
  () => import("./screens/project/TradeDocumentFormScreen"),
  "TradeDocumentEditScreen",
);
const TradeDocumentDetailScreen = lazyScreen(
  () => import("./screens/project/TradeDocumentDetailScreen"),
  "TradeDocumentDetailScreen",
);
const PurchaseSalesComparisonScreen = lazyScreen(
  () => import("./screens/project/PurchaseSalesComparisonScreen"),
  "PurchaseSalesComparisonScreen",
);
const DeletedDocumentsScreen = lazyScreen(
  () => import("./screens/project/DeletedDocumentsScreen"),
  "DeletedDocumentsScreen",
);
const DeletedLoansScreen = lazyScreen(
  () => import("./screens/loan/DeletedLoansScreen"),
  "DeletedLoansScreen",
);
const LoanListScreen = lazyScreen(() => import("./screens/loan/LoanListScreen"), "LoanListScreen");
const LoanCreateScreen = lazyScreen(
  () => import("./screens/loan/LoanFormScreen"),
  "LoanCreateScreen",
);
const LoanEditScreen = lazyScreen(() => import("./screens/loan/LoanFormScreen"), "LoanEditScreen");
const LoanDetailScreen = lazyScreen(
  () => import("./screens/loan/LoanDetailScreen"),
  "LoanDetailScreen",
);
const LoanReceiveScreen = lazyScreen(
  () => import("./screens/loan/LoanMoveScreens"),
  "LoanReceiveScreen",
);
const LoanIssueScreen = lazyScreen(
  () => import("./screens/loan/LoanMoveScreens"),
  "LoanIssueScreen",
);
const TempInstallScreen = lazyScreen(
  () => import("./screens/loan/LoanMoveScreens"),
  "TempInstallScreen",
);
const LoanSettleScreen = lazyScreen(
  () => import("./screens/loan/LoanSettleScreen"),
  "LoanSettleScreen",
);
const LoanMethodScreen = lazyScreen(
  () => import("./screens/loan/LoanMethodScreen"),
  "LoanMethodScreen",
);
const AllocationListScreen = lazyScreen(
  () => import("./screens/allocation/AllocationListScreen"),
  "AllocationListScreen",
);
const AllocateScreen = lazyScreen(
  () => import("./screens/allocation/AllocateScreen"),
  "AllocateScreen",
);
const AllocationDetailScreen = lazyScreen(
  () => import("./screens/allocation/AllocationDetailScreen"),
  "AllocationDetailScreen",
);
const StockListScreen = lazyScreen(
  () => import("./screens/inventory/StockListScreen"),
  "StockListScreen",
);
const StockValuationScreen = lazyScreen(
  () => import("./screens/cost/StockValuationScreen"),
  "StockValuationScreen",
);
const UnplannedReceiptCostScreen = lazyScreen(
  () => import("./screens/cost/OpeningCostScreen"),
  "UnplannedReceiptCostScreen",
);
const ReceiptScreen = lazyScreen(
  () => import("./screens/inventory/ReceiptScreen"),
  "ReceiptScreen",
);
const UnplannedReceiptScreen = lazyScreen(
  () => import("./screens/inventory/UnplannedReceiptScreen"),
  "UnplannedReceiptScreen",
);
const TransferScreen = lazyScreen(
  () => import("./screens/inventory/TransferScreen"),
  "TransferScreen",
);
const RepairOutScreen = lazyScreen(
  () => import("./screens/inventory/RepairScreens"),
  "RepairOutScreen",
);
const RepairInScreen = lazyScreen(
  () => import("./screens/inventory/RepairScreens"),
  "RepairInScreen",
);
const DisposalScreen = lazyScreen(
  () => import("./screens/inventory/DisposalScreen"),
  "DisposalScreen",
);
const CustomerReturnScreen = lazyScreen(
  () => import("./screens/delivery/CustomerReturnScreen"),
  "CustomerReturnScreen",
);
const ExchangeScreen = lazyScreen(
  () => import("./screens/delivery/ExchangeScreen"),
  "ExchangeScreen",
);
const SupplierReturnScreen = lazyScreen(
  () => import("./screens/delivery/SupplierReturnScreen"),
  "SupplierReturnScreen",
);
const InspectionScreen = lazyScreen(
  () => import("./screens/inventory/InspectionScreen"),
  "InspectionScreen",
);
const IssueScreen = lazyScreen(() => import("./screens/inventory/IssueScreen"), "IssueScreen");
const PickingListScreen = lazyScreen(
  () => import("./screens/print/PickingListScreen"),
  "PickingListScreen",
);
const BundleIssueScreen = lazyScreen(
  () => import("./screens/delivery/BundleIssueScreen"),
  "BundleIssueScreen",
);
const DirectDeliveryScreen = lazyScreen(
  () => import("./screens/delivery/DirectDeliveryScreen"),
  "DirectDeliveryScreen",
);
const DeliveryListScreen = lazyScreen(
  () => import("./screens/delivery/DeliveryListScreen"),
  "DeliveryListScreen",
);
const DeliveryDetailScreen = lazyScreen(
  () => import("./screens/delivery/DeliveryDetailScreen"),
  "DeliveryDetailScreen",
);
const EquipmentListScreen = lazyScreen(
  () => import("./screens/equipment/EquipmentListScreen"),
  "EquipmentListScreen",
);
const EquipmentDetailScreen = lazyScreen(
  () => import("./screens/equipment/EquipmentDetailScreen"),
  "EquipmentDetailScreen",
);
const WarrantyListScreen = lazyScreen(
  () => import("./screens/equipment/WarrantyListScreen"),
  "WarrantyListScreen",
);
const TransactionListScreen = lazyScreen(
  () => import("./screens/inventory/TransactionListScreen"),
  "TransactionListScreen",
);
const TransactionDetailScreen = lazyScreen(
  () => import("./screens/inventory/TransactionDetailScreen"),
  "TransactionDetailScreen",
);
const CorrectionScreen = lazyScreen(
  () => import("./screens/inventory/CorrectionScreen"),
  "CorrectionScreen",
);
const AdjustmentScreen = lazyScreen(
  () => import("./screens/inventory/AdjustmentScreen"),
  "AdjustmentScreen",
);
const StockCountListScreen = lazyScreen(
  () => import("./screens/inventory/StockCountListScreen"),
  "StockCountListScreen",
);
const StockCountDetailScreen = lazyScreen(
  () => import("./screens/inventory/StockCountDetailScreen"),
  "StockCountDetailScreen",
);
const CountSheetScreen = lazyScreen(
  () => import("./screens/print/CountSheetScreen"),
  "CountSheetScreen",
);
const ClosingScreen = lazyScreen(
  () => import("./screens/inventory/ClosingScreen"),
  "ClosingScreen",
);
const ClosingDetailScreen = lazyScreen(
  () => import("./screens/inventory/ClosingDetailScreen"),
  "ClosingDetailScreen",
);
const OpeningScreen = lazyScreen(
  () => import("./screens/inventory/OpeningScreen"),
  "OpeningScreen",
);
const OpeningCostScreen = lazyScreen(
  () => import("./screens/cost/OpeningCostScreen"),
  "OpeningCostScreen",
);
const PreCutoverScreen = lazyScreen(
  () => import("./screens/equipment/PreCutoverScreen"),
  "PreCutoverScreen",
);
const ReviewListScreen = lazyScreen(
  () => import("./screens/admin/ReviewListScreen"),
  "ReviewListScreen",
);
const UserListScreen = lazyScreen(() => import("./screens/user/UserListScreen"), "UserListScreen");
const UserDetailScreen = lazyScreen(
  () => import("./screens/user/UserDetailScreen"),
  "UserDetailScreen",
);
const ChangeHistoryScreen = lazyScreen(
  () => import("./screens/admin/ChangeHistoryScreen"),
  "ChangeHistoryScreen",
);
const CostChangeScreen = lazyScreen(
  () => import("./screens/cost/CostChangeScreen"),
  "CostChangeScreen",
);
const IntegrityScreen = lazyScreen(
  () => import("./screens/admin/IntegrityScreen"),
  "IntegrityScreen",
);
const RoleScreen = lazyScreen(() => import("./screens/user/RoleScreen"), "RoleScreen");
const CategoryScreen = lazyScreen(
  () => import("./screens/product/CategoryScreen"),
  "CategoryScreen",
);
const CurrencyScreen = lazyScreen(() => import("./screens/cost/CurrencyScreen"), "CurrencyScreen");

/** 권한이 있어야 들어오는 화면. 없으면 화면 이름·필요한 권한과 할 일을 알린다(U4-15). */
function guard(need: Permission | Permission[], screen: string, element: ReactNode) {
  return (
    <Can need={need} otherwise={<NoPermission screen={screen} need={need} />}>
      {element}
    </Can>
  );
}

// 라우트 id = 화면 ID(S-01 등). 화면은 묶음마다 더한다 (docs/screens/screen-list.md).
// 화면에 들어가는 권한은 화면 목록의 "들어가는 권한" 칸을 그대로 쓴다.
const screens: RouteObject[] = [
  { id: "S-10", index: true, element: <HomeScreen /> },
  { id: "S-02", path: PASSWORD_PATH, element: <PasswordScreen /> },
  { id: "S-20", path: PRODUCTS_PATH, element: <ProductListScreen /> },
  {
    id: "S-21",
    path: PRODUCT_NEW_PATH,
    element: guard("PRODUCT_MANAGE", "제품 등록", <ProductCreateScreen />),
  },
  { id: "S-22", path: `${PRODUCTS_PATH}/:id`, element: <ProductDetailScreen /> },
  { id: "S-23", path: BUNDLES_PATH, element: <BundleListScreen /> },
  {
    id: "S-24-new",
    path: BUNDLE_NEW_PATH,
    element: guard("MASTER_MANAGE", "구성 묶음 등록", <BundleCreateScreen />),
  },
  { id: "S-24", path: `${BUNDLES_PATH}/:id`, element: <BundleDetailScreen /> },
  { id: "S-25", path: WAREHOUSES_PATH, element: <WarehouseScreen /> },
  { id: "S-26", path: PARTNERS_PATH, element: <PartnerListScreen /> },
  {
    id: "S-27",
    path: PARTNER_NEW_PATH,
    element: guard("PARTNER_MANAGE", "거래처 등록", <PartnerCreateScreen />),
  },
  { id: "S-27-detail", path: `${PARTNERS_PATH}/:id`, element: <PartnerDetailScreen /> },
  { id: "S-30", path: PROJECTS_PATH, element: <ProjectListScreen /> },
  { id: "S-31", path: `${PROJECTS_PATH}/:id`, element: <ProjectDetailScreen /> },
  { id: "S-32", path: TRADE_DOCUMENTS_PATH, element: <TradeDocumentListScreen /> },
  {
    id: "S-33",
    path: TRADE_DOCUMENT_NEW_PATH,
    element: guard("DOCUMENT_MANAGE", "거래 문서 만들기", <TradeDocumentCreateScreen />),
  },
  {
    id: "S-33-edit",
    path: `${TRADE_DOCUMENTS_PATH}/:id/edit`,
    element: guard("DOCUMENT_MANAGE", "거래 문서 수정", <TradeDocumentEditScreen />),
  },
  { id: "S-34", path: `${TRADE_DOCUMENTS_PATH}/:id`, element: <TradeDocumentDetailScreen /> },
  // 모두 들어온다. 복사는 DOCUMENT_MANAGE가 있을 때만 보인다.
  { id: "S-35", path: comparisonPath(":id"), element: <PurchaseSalesComparisonScreen /> },
  // 모두 들어온다. 되살리기는 DOCUMENT_MANAGE가 있을 때만 보인다.
  { id: "S-96", path: DELETED_DOCUMENTS_PATH, element: <DeletedDocumentsScreen /> },
  // 모두 들어온다. 되살리기는 STOCK_OPERATE가 있을 때만 보인다.
  { id: "S-96-loan", path: DELETED_LOANS_PATH, element: <DeletedLoansScreen /> },
  { id: "S-70", path: LOANS_PATH, element: <LoanListScreen /> },
  {
    id: "S-71",
    path: LOAN_NEW_PATH,
    element: guard("STOCK_OPERATE", "대차 문서 만들기", <LoanCreateScreen />),
  },
  {
    id: "S-71-edit",
    path: `${LOANS_PATH}/:id/edit`,
    element: guard("STOCK_OPERATE", "대차 문서 수정", <LoanEditScreen />),
  },
  // 모두 들어온다. 수정·기한·승인 요청·삭제·되살리기·받기·내보내기·임시 설치·정산·정산 취소는 STOCK_OPERATE가 있을 때만, 정산 방식 바꾸기는 STOCK_OPERATE 그리고 RECORD_CORRECT가 있을 때만 보인다.
  { id: "S-72", path: `${LOANS_PATH}/:id`, element: <LoanDetailScreen /> },
  {
    id: "S-72-receive",
    path: loanReceivePath(":id"),
    element: guard("STOCK_OPERATE", "대차 받기", <LoanReceiveScreen />),
  },
  {
    id: "S-72-issue",
    path: loanIssuePath(":id"),
    element: guard("STOCK_OPERATE", "대차 내보내기", <LoanIssueScreen />),
  },
  {
    id: "S-72-temp-install",
    path: loanTempInstallPath(":id"),
    element: guard("STOCK_OPERATE", "임시 설치", <TempInstallScreen />),
  },
  {
    id: "S-72-settle",
    path: loanSettlePath(":id"),
    element: guard("STOCK_OPERATE", "대차 정산", <LoanSettleScreen />),
  },
  {
    id: "S-72-method",
    path: loanMethodPath(":id"),
    element: guard(["STOCK_OPERATE", "RECORD_CORRECT"], "정산 방식 바꾸기", <LoanMethodScreen />),
  },
  { id: "S-50", path: ALLOCATIONS_PATH, element: <AllocationListScreen /> },
  {
    id: "S-51",
    path: ALLOCATION_NEW_PATH,
    element: guard("STOCK_OPERATE", "배정하기", <AllocateScreen />),
  },
  // 모두 들어온다. 수량 바꾸기·옮기기·해제는 STOCK_OPERATE가 있을 때만 보인다.
  { id: "S-50-detail", path: allocationPath(":id"), element: <AllocationDetailScreen /> },
  { id: "S-40", path: STOCK_PATH, element: <StockListScreen /> },
  {
    id: "S-86",
    path: VALUATION_PATH,
    element: guard("COST_VIEW", "창고 재고 평가액", <StockValuationScreen />),
  },
  // 발주 없이 입고 단가는 보기 COST_VIEW, 넣기·고치기는 STOCK_OPERATE 그리고 COST_EDIT(INV-74).
  {
    id: "S-86-unplanned",
    path: UNPLANNED_COSTS_PATH,
    element: guard("COST_VIEW", "발주 없이 입고 단가", <UnplannedReceiptCostScreen />),
  },
  {
    id: "S-41",
    path: RECEIPT_PATH,
    element: guard("STOCK_OPERATE", "발주 입고", <ReceiptScreen />),
  },
  {
    id: "S-42",
    path: UNPLANNED_RECEIPT_PATH,
    element: guard("STOCK_OPERATE", "발주 없이 입고", <UnplannedReceiptScreen />),
  },
  {
    id: "S-43",
    path: TRANSFER_PATH,
    element: guard("STOCK_OPERATE", "위치 옮기기", <TransferScreen />),
  },
  {
    id: "S-66",
    path: REPAIR_OUT_PATH,
    element: guard("STOCK_OPERATE", "수리 보내기", <RepairOutScreen />),
  },
  {
    id: "S-66-in",
    path: REPAIR_IN_PATH,
    element: guard("STOCK_OPERATE", "수리 받기", <RepairInScreen />),
  },
  {
    id: "S-68",
    path: DISPOSAL_PATH,
    element: guard("STOCK_OPERATE", "폐기 요청", <DisposalScreen />),
  },
  {
    id: "S-64",
    path: CUSTOMER_RETURN_PATH,
    element: guard("STOCK_OPERATE", "고객 반품 받기", <CustomerReturnScreen />),
  },
  {
    id: "S-67",
    path: EXCHANGE_PATH,
    element: guard("STOCK_OPERATE", "교체해 주기", <ExchangeScreen />),
  },
  {
    id: "S-65",
    path: SUPPLIER_RETURN_PATH,
    element: guard("STOCK_OPERATE", "공급사에 반품", <SupplierReturnScreen />),
  },
  {
    id: "S-44",
    path: INSPECTION_PATH,
    element: guard("STOCK_OPERATE", "검수 판정", <InspectionScreen />),
  },
  {
    id: "S-60",
    path: ISSUE_PATH,
    element: guard("STOCK_OPERATE", "창고 출고", <IssueScreen />),
  },
  {
    id: "S-60-picking",
    path: PICKING_PATH,
    element: guard("STOCK_OPERATE", "피킹 리스트", <PickingListScreen />),
  },
  {
    id: "S-63",
    path: BUNDLE_ISSUE_PATH,
    element: guard("STOCK_OPERATE", "구성 묶음 납품", <BundleIssueScreen />),
  },
  {
    id: "S-61",
    path: DIRECT_DELIVERY_PATH,
    element: guard("STOCK_OPERATE", "현장 직납", <DirectDeliveryScreen />),
  },
  // 모두 들어온다. 직납 취소는 STOCK_OPERATE가 있을 때만 보인다.
  { id: "S-62", path: DELIVERIES_PATH, element: <DeliveryListScreen /> },
  { id: "S-62-detail", path: `${DELIVERIES_PATH}/:id`, element: <DeliveryDetailScreen /> },
  { id: "S-45", path: EQUIPMENT_PATH, element: <EquipmentListScreen /> },
  { id: "S-46", path: `${EQUIPMENT_PATH}/:id`, element: <EquipmentDetailScreen /> },
  { id: "S-47", path: WARRANTY_PATH, element: <WarrantyListScreen /> },
  { id: "S-48", path: TRANSACTIONS_PATH, element: <TransactionListScreen /> },
  { id: "S-49", path: `${TRANSACTIONS_PATH}/:id`, element: <TransactionDetailScreen /> },
  // 정정 권한은 처리 유형마다 달라(초기 재고는 STOCK_ADJUST) 화면이 처리를 읽고 판단한다.
  {
    id: "S-49-correction",
    path: `${TRANSACTIONS_PATH}/:id/correction`,
    element: <CorrectionScreen />,
  },
  {
    id: "S-83",
    path: adjustmentPath(":id"),
    element: guard("STOCK_ADJUST", "재고 조정", <AdjustmentScreen />),
  },
  // 모두 들어온다. 준비·시작·입력·제출·취소 버튼은 STOCK_OPERATE가 있을 때만 보인다.
  { id: "S-80", path: STOCK_COUNTS_PATH, element: <StockCountListScreen /> },
  { id: "S-81", path: `${STOCK_COUNTS_PATH}/:id`, element: <StockCountDetailScreen /> },
  { id: "S-81-sheet", path: countSheetPath(":id"), element: <CountSheetScreen /> },
  // 모두 들어온다. 마감·해제는 CLOSING, 점검 실행은 AUDIT_VIEW가 있을 때만 보인다.
  { id: "S-82", path: CLOSING_PATH, element: <ClosingScreen /> },
  { id: "S-82-detail", path: `${CLOSING_PATH}/:period`, element: <ClosingDetailScreen /> },
  {
    id: "S-84",
    path: OPENING_PATH,
    element: guard("STOCK_ADJUST", "초기 재고 넣기", <OpeningScreen />),
  },
  // 초기 단가는 보기 COST_VIEW, 넣기·고치기는 STOCK_ADJUST 그리고 COST_EDIT(INV-74).
  {
    id: "S-84-cost",
    path: OPENING_COSTS_PATH,
    element: guard("COST_VIEW", "초기 단가", <OpeningCostScreen />),
  },
  {
    id: "S-85",
    path: PRE_CUTOVER_PATH,
    element: guard("STOCK_ADJUST", "기준일 전 납품 장비 등록", <PreCutoverScreen />),
  },
  // 모두 들어온다. APPROVE가 없으면 서버가 자기가 낸 요청만 준다.
  { id: "S-90", path: REVIEWS_PATH, element: <ReviewListScreen /> },
  // 목록과 같은 컴포넌트를 쓴다. 줄을 골라도 목록·필터를 다시 그리지 않고 오른쪽 상세만 바뀐다.
  { id: "S-90-detail", path: `${REVIEWS_PATH}/:id`, element: <ReviewListScreen /> },
  {
    id: "S-91",
    path: USERS_PATH,
    element: guard("USER_MANAGE", "사용자 관리", <UserListScreen />),
  },
  {
    id: "S-91-detail",
    path: `${USERS_PATH}/:id`,
    element: guard("USER_MANAGE", "사용자 관리", <UserDetailScreen />),
  },
  {
    id: "S-94",
    path: CHANGES_PATH,
    element: guard("AUDIT_VIEW", "변경 이력", <ChangeHistoryScreen />),
  },
  {
    id: "S-87",
    path: COST_CHANGES_PATH,
    element: guard("COST_VIEW", "금액 변경 이력", <CostChangeScreen />),
  },
  {
    id: "S-95",
    path: INTEGRITY_PATH,
    element: guard("AUDIT_VIEW", "정합성 점검", <IntegrityScreen />),
  },
  {
    id: "S-97",
    path: ROLES_PATH,
    element: guard("USER_MANAGE", "역할 관리", <RoleScreen />),
  },
  {
    id: "S-92",
    path: CATEGORIES_PATH,
    element: guard("MASTER_MANAGE", "품목군 관리", <CategoryScreen />),
  },
  {
    id: "S-93",
    path: CURRENCIES_PATH,
    element: guard("MASTER_MANAGE", "통화 관리", <CurrencyScreen />),
  },
  { path: "*", element: <NotFoundScreen /> },
];

export const routes: RouteObject[] = [
  { id: "S-01", path: "/login", element: <LoginScreen />, errorElement: <ScreenError /> },
  {
    element: <AppLayout />,
    errorElement: <ScreenError />,
    // 화면 하나가 잘못돼도 메뉴는 남는다.
    children: [{ errorElement: <ScreenError />, children: screens }],
  },
];

export const router = createBrowserRouter(routes);
