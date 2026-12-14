import { Typography } from "@mui/material";
import { createBrowserRouter, type RouteObject } from "react-router";
import { Can } from "./auth/can";
import { CHANGES_PATH } from "./screens/admin/changes";
import { ChangeHistoryScreen } from "./screens/admin/ChangeHistoryScreen";
import { COST_CHANGES_PATH } from "./screens/cost/costChanges";
import { CostChangeScreen } from "./screens/cost/CostChangeScreen";
import { StockValuationScreen } from "./screens/cost/StockValuationScreen";
import { VALUATION_PATH } from "./screens/cost/valuation";
import { INTEGRITY_PATH } from "./screens/admin/integrity";
import { IntegrityScreen } from "./screens/admin/IntegrityScreen";
import { ReviewDetailScreen } from "./screens/admin/ReviewDetailScreen";
import { ReviewListScreen } from "./screens/admin/ReviewListScreen";
import { REVIEWS_PATH } from "./screens/admin/reviews";
import { AllocateScreen } from "./screens/allocation/AllocateScreen";
import { AllocationDetailScreen } from "./screens/allocation/AllocationDetailScreen";
import { AllocationListScreen } from "./screens/allocation/AllocationListScreen";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATIONS_PATH,
  allocationPath,
} from "./screens/allocation/allocations";
import { AppLayout } from "./screens/common/AppLayout";
import { LoginScreen } from "./screens/common/LoginScreen";
import { PASSWORD_PATH } from "./screens/common/paths";
import { PasswordScreen } from "./screens/common/PasswordScreen";
import { CURRENCIES_PATH } from "./screens/cost/currencies";
import { CurrencyScreen } from "./screens/cost/CurrencyScreen";
import {
  BUNDLE_ISSUE_PATH,
  DELIVERIES_PATH,
  DIRECT_DELIVERY_PATH,
} from "./screens/delivery/deliveries";
import { BundleIssueScreen } from "./screens/delivery/BundleIssueScreen";
import { DeliveryDetailScreen } from "./screens/delivery/DeliveryDetailScreen";
import { DeliveryListScreen } from "./screens/delivery/DeliveryListScreen";
import { DirectDeliveryScreen } from "./screens/delivery/DirectDeliveryScreen";
import { CustomerReturnScreen } from "./screens/delivery/CustomerReturnScreen";
import { ExchangeScreen } from "./screens/delivery/ExchangeScreen";
import { SupplierReturnScreen } from "./screens/delivery/SupplierReturnScreen";
import {
  CUSTOMER_RETURN_PATH,
  EXCHANGE_PATH,
  SUPPLIER_RETURN_PATH,
} from "./screens/delivery/returns";
import { PartnerCreateScreen } from "./screens/partner/PartnerCreateScreen";
import { PartnerDetailScreen } from "./screens/partner/PartnerDetailScreen";
import { PartnerListScreen } from "./screens/partner/PartnerListScreen";
import { PARTNER_NEW_PATH, PARTNERS_PATH } from "./screens/partner/partners";
import { EquipmentDetailScreen } from "./screens/equipment/EquipmentDetailScreen";
import { EQUIPMENT_PATH, PRE_CUTOVER_PATH } from "./screens/equipment/equipment";
import { EquipmentListScreen } from "./screens/equipment/EquipmentListScreen";
import { WARRANTY_PATH } from "./screens/equipment/warranties";
import { WarrantyListScreen } from "./screens/equipment/WarrantyListScreen";
import { PreCutoverScreen } from "./screens/equipment/PreCutoverScreen";
import { InspectionScreen } from "./screens/inventory/InspectionScreen";
import { IssueScreen } from "./screens/inventory/IssueScreen";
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
} from "./screens/inventory/inventory";
import { DisposalScreen } from "./screens/inventory/DisposalScreen";
import { RepairInScreen, RepairOutScreen } from "./screens/inventory/RepairScreens";
import { AdjustmentScreen, adjustmentPath } from "./screens/inventory/AdjustmentScreen";
import { CLOSING_PATH } from "./screens/inventory/closing";
import { ClosingScreen } from "./screens/inventory/ClosingScreen";
import { ClosingDetailScreen } from "./screens/inventory/ClosingDetailScreen";
import { OpeningScreen } from "./screens/inventory/OpeningScreen";
import { OpeningCostScreen } from "./screens/cost/OpeningCostScreen";
import { OPENING_COSTS_PATH } from "./screens/cost/prices";
import { ReceiptScreen } from "./screens/inventory/ReceiptScreen";
import { StockCountDetailScreen } from "./screens/inventory/StockCountDetailScreen";
import { StockCountListScreen } from "./screens/inventory/StockCountListScreen";
import { STOCK_COUNTS_PATH } from "./screens/inventory/stockCounts";
import { StockListScreen } from "./screens/inventory/StockListScreen";
import { CorrectionScreen } from "./screens/inventory/CorrectionScreen";
import { TransactionDetailScreen } from "./screens/inventory/TransactionDetailScreen";
import { TransactionListScreen } from "./screens/inventory/TransactionListScreen";
import { TransferScreen } from "./screens/inventory/TransferScreen";
import { UnplannedReceiptScreen } from "./screens/inventory/UnplannedReceiptScreen";
import { CATEGORIES_PATH } from "./screens/product/categories";
import { ProjectDetailScreen } from "./screens/project/ProjectDetailScreen";
import { ProjectListScreen } from "./screens/project/ProjectListScreen";
import { DeletedDocumentsScreen } from "./screens/project/DeletedDocumentsScreen";
import { DeletedLoansScreen } from "./screens/loan/DeletedLoansScreen";
import { LoanDetailScreen } from "./screens/loan/LoanDetailScreen";
import { LoanCreateScreen, LoanEditScreen } from "./screens/loan/LoanFormScreen";
import { LoanListScreen } from "./screens/loan/LoanListScreen";
import { LoanMethodScreen } from "./screens/loan/LoanMethodScreen";
import {
  LoanIssueScreen,
  LoanReceiveScreen,
  TempInstallScreen,
} from "./screens/loan/LoanMoveScreens";
import { LoanSettleScreen } from "./screens/loan/LoanSettleScreen";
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
import { PurchaseSalesComparisonScreen } from "./screens/project/PurchaseSalesComparisonScreen";
import { TradeDocumentDetailScreen } from "./screens/project/TradeDocumentDetailScreen";
import {
  TradeDocumentCreateScreen,
  TradeDocumentEditScreen,
} from "./screens/project/TradeDocumentFormScreen";
import { TradeDocumentListScreen } from "./screens/project/TradeDocumentListScreen";
import { CategoryScreen } from "./screens/product/CategoryScreen";
import { BundleCreateScreen } from "./screens/product/BundleCreateScreen";
import { BundleDetailScreen } from "./screens/product/BundleDetailScreen";
import { BundleListScreen } from "./screens/product/BundleListScreen";
import { BUNDLE_NEW_PATH, BUNDLES_PATH } from "./screens/product/bundles";
import { ProductCreateScreen } from "./screens/product/ProductCreateScreen";
import { ProductDetailScreen } from "./screens/product/ProductDetailScreen";
import { ProductListScreen } from "./screens/product/ProductListScreen";
import { PRODUCT_NEW_PATH, PRODUCTS_PATH } from "./screens/product/products";
import { ROLES_PATH } from "./screens/user/roles";
import { RoleScreen } from "./screens/user/RoleScreen";
import { UserDetailScreen } from "./screens/user/UserDetailScreen";
import { UserListScreen } from "./screens/user/UserListScreen";
import { USERS_PATH } from "./screens/user/users";
import { WAREHOUSES_PATH } from "./screens/warehouse/warehouses";
import { HomeScreen } from "./screens/home/HomeScreen";
import { WarehouseScreen } from "./screens/warehouse/WarehouseScreen";

const noPermission = <Typography>이 화면을 볼 권한이 없습니다.</Typography>;

// 라우트 id = 화면 ID(S-01 등). 화면은 묶음마다 더한다 (docs/screens/screen-list.md).
// 화면에 들어가는 권한은 화면 목록의 "들어가는 권한" 칸을 그대로 쓴다.
export const routes: RouteObject[] = [
  { id: "S-01", path: "/login", element: <LoginScreen /> },
  {
    element: <AppLayout />,
    children: [
      { id: "S-10", index: true, element: <HomeScreen /> },
      { id: "S-02", path: PASSWORD_PATH, element: <PasswordScreen /> },
      { id: "S-20", path: PRODUCTS_PATH, element: <ProductListScreen /> },
      {
        id: "S-21",
        path: PRODUCT_NEW_PATH,
        element: (
          <Can need="PRODUCT_MANAGE" otherwise={noPermission}>
            <ProductCreateScreen />
          </Can>
        ),
      },
      { id: "S-22", path: `${PRODUCTS_PATH}/:id`, element: <ProductDetailScreen /> },
      { id: "S-23", path: BUNDLES_PATH, element: <BundleListScreen /> },
      {
        id: "S-24-new",
        path: BUNDLE_NEW_PATH,
        element: (
          <Can need="MASTER_MANAGE" otherwise={noPermission}>
            <BundleCreateScreen />
          </Can>
        ),
      },
      { id: "S-24", path: `${BUNDLES_PATH}/:id`, element: <BundleDetailScreen /> },
      { id: "S-25", path: WAREHOUSES_PATH, element: <WarehouseScreen /> },
      { id: "S-26", path: PARTNERS_PATH, element: <PartnerListScreen /> },
      {
        id: "S-27",
        path: PARTNER_NEW_PATH,
        element: (
          <Can need="PARTNER_MANAGE" otherwise={noPermission}>
            <PartnerCreateScreen />
          </Can>
        ),
      },
      { id: "S-27-detail", path: `${PARTNERS_PATH}/:id`, element: <PartnerDetailScreen /> },
      { id: "S-30", path: PROJECTS_PATH, element: <ProjectListScreen /> },
      { id: "S-31", path: `${PROJECTS_PATH}/:id`, element: <ProjectDetailScreen /> },
      { id: "S-32", path: TRADE_DOCUMENTS_PATH, element: <TradeDocumentListScreen /> },
      {
        id: "S-33",
        path: TRADE_DOCUMENT_NEW_PATH,
        element: (
          <Can need="DOCUMENT_MANAGE" otherwise={noPermission}>
            <TradeDocumentCreateScreen />
          </Can>
        ),
      },
      {
        id: "S-33-edit",
        path: `${TRADE_DOCUMENTS_PATH}/:id/edit`,
        element: (
          <Can need="DOCUMENT_MANAGE" otherwise={noPermission}>
            <TradeDocumentEditScreen />
          </Can>
        ),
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
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <LoanCreateScreen />
          </Can>
        ),
      },
      {
        id: "S-71-edit",
        path: `${LOANS_PATH}/:id/edit`,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <LoanEditScreen />
          </Can>
        ),
      },
      // 모두 들어온다. 수정·기한·승인 요청·삭제·되살리기·받기·내보내기·임시 설치·정산·정산 취소는 STOCK_OPERATE가 있을 때만, 정산 방식 바꾸기는 STOCK_OPERATE 그리고 RECORD_CORRECT가 있을 때만 보인다.
      { id: "S-72", path: `${LOANS_PATH}/:id`, element: <LoanDetailScreen /> },
      {
        id: "S-72-receive",
        path: loanReceivePath(":id"),
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <LoanReceiveScreen />
          </Can>
        ),
      },
      {
        id: "S-72-issue",
        path: loanIssuePath(":id"),
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <LoanIssueScreen />
          </Can>
        ),
      },
      {
        id: "S-72-temp-install",
        path: loanTempInstallPath(":id"),
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <TempInstallScreen />
          </Can>
        ),
      },
      {
        id: "S-72-settle",
        path: loanSettlePath(":id"),
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <LoanSettleScreen />
          </Can>
        ),
      },
      {
        id: "S-72-method",
        path: loanMethodPath(":id"),
        element: (
          <Can need={["STOCK_OPERATE", "RECORD_CORRECT"]} otherwise={noPermission}>
            <LoanMethodScreen />
          </Can>
        ),
      },
      { id: "S-50", path: ALLOCATIONS_PATH, element: <AllocationListScreen /> },
      {
        id: "S-51",
        path: ALLOCATION_NEW_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <AllocateScreen />
          </Can>
        ),
      },
      // 모두 들어온다. 수량 바꾸기·옮기기·해제는 STOCK_OPERATE가 있을 때만 보인다.
      { id: "S-50-detail", path: allocationPath(":id"), element: <AllocationDetailScreen /> },
      { id: "S-40", path: STOCK_PATH, element: <StockListScreen /> },
      {
        id: "S-86",
        path: VALUATION_PATH,
        element: (
          <Can need="COST_VIEW" otherwise={noPermission}>
            <StockValuationScreen />
          </Can>
        ),
      },
      {
        id: "S-41",
        path: RECEIPT_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <ReceiptScreen />
          </Can>
        ),
      },
      {
        id: "S-42",
        path: UNPLANNED_RECEIPT_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <UnplannedReceiptScreen />
          </Can>
        ),
      },
      {
        id: "S-43",
        path: TRANSFER_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <TransferScreen />
          </Can>
        ),
      },
      {
        id: "S-66",
        path: REPAIR_OUT_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <RepairOutScreen />
          </Can>
        ),
      },
      {
        id: "S-66-in",
        path: REPAIR_IN_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <RepairInScreen />
          </Can>
        ),
      },
      {
        id: "S-68",
        path: DISPOSAL_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <DisposalScreen />
          </Can>
        ),
      },
      {
        id: "S-64",
        path: CUSTOMER_RETURN_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <CustomerReturnScreen />
          </Can>
        ),
      },
      {
        id: "S-67",
        path: EXCHANGE_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <ExchangeScreen />
          </Can>
        ),
      },
      {
        id: "S-65",
        path: SUPPLIER_RETURN_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <SupplierReturnScreen />
          </Can>
        ),
      },
      {
        id: "S-44",
        path: INSPECTION_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <InspectionScreen />
          </Can>
        ),
      },
      {
        id: "S-60",
        path: ISSUE_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <IssueScreen />
          </Can>
        ),
      },
      {
        id: "S-63",
        path: BUNDLE_ISSUE_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <BundleIssueScreen />
          </Can>
        ),
      },
      {
        id: "S-61",
        path: DIRECT_DELIVERY_PATH,
        element: (
          <Can need="STOCK_OPERATE" otherwise={noPermission}>
            <DirectDeliveryScreen />
          </Can>
        ),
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
        element: (
          <Can need="STOCK_ADJUST" otherwise={noPermission}>
            <AdjustmentScreen />
          </Can>
        ),
      },
      // 모두 들어온다. 준비·시작·입력·제출·취소 버튼은 STOCK_OPERATE가 있을 때만 보인다.
      { id: "S-80", path: STOCK_COUNTS_PATH, element: <StockCountListScreen /> },
      { id: "S-81", path: `${STOCK_COUNTS_PATH}/:id`, element: <StockCountDetailScreen /> },
      // 모두 들어온다. 마감·해제는 CLOSING, 점검 실행은 AUDIT_VIEW가 있을 때만 보인다.
      { id: "S-82", path: CLOSING_PATH, element: <ClosingScreen /> },
      { id: "S-82-detail", path: `${CLOSING_PATH}/:period`, element: <ClosingDetailScreen /> },
      {
        id: "S-84",
        path: OPENING_PATH,
        element: (
          <Can need="STOCK_ADJUST" otherwise={noPermission}>
            <OpeningScreen />
          </Can>
        ),
      },
      // 초기 단가는 보기 COST_VIEW, 넣기·고치기는 STOCK_ADJUST 그리고 COST_EDIT(INV-74).
      {
        id: "S-84-cost",
        path: OPENING_COSTS_PATH,
        element: (
          <Can need="COST_VIEW" otherwise={noPermission}>
            <OpeningCostScreen />
          </Can>
        ),
      },
      {
        id: "S-85",
        path: PRE_CUTOVER_PATH,
        element: (
          <Can need="STOCK_ADJUST" otherwise={noPermission}>
            <PreCutoverScreen />
          </Can>
        ),
      },
      // 모두 들어온다. APPROVE가 없으면 서버가 자기가 낸 요청만 준다.
      { id: "S-90", path: REVIEWS_PATH, element: <ReviewListScreen /> },
      { id: "S-90-detail", path: `${REVIEWS_PATH}/:id`, element: <ReviewDetailScreen /> },
      {
        id: "S-91",
        path: USERS_PATH,
        element: (
          <Can need="USER_MANAGE" otherwise={noPermission}>
            <UserListScreen />
          </Can>
        ),
      },
      {
        id: "S-91-detail",
        path: `${USERS_PATH}/:id`,
        element: (
          <Can need="USER_MANAGE" otherwise={noPermission}>
            <UserDetailScreen />
          </Can>
        ),
      },
      {
        id: "S-94",
        path: CHANGES_PATH,
        element: (
          <Can need="AUDIT_VIEW" otherwise={noPermission}>
            <ChangeHistoryScreen />
          </Can>
        ),
      },
      {
        id: "S-87",
        path: COST_CHANGES_PATH,
        element: (
          <Can need="COST_VIEW" otherwise={noPermission}>
            <CostChangeScreen />
          </Can>
        ),
      },
      {
        id: "S-95",
        path: INTEGRITY_PATH,
        element: (
          <Can need="AUDIT_VIEW" otherwise={noPermission}>
            <IntegrityScreen />
          </Can>
        ),
      },
      {
        id: "S-97",
        path: ROLES_PATH,
        element: (
          <Can need="USER_MANAGE" otherwise={noPermission}>
            <RoleScreen />
          </Can>
        ),
      },
      {
        id: "S-92",
        path: CATEGORIES_PATH,
        element: (
          <Can need="MASTER_MANAGE" otherwise={noPermission}>
            <CategoryScreen />
          </Can>
        ),
      },
      {
        id: "S-93",
        path: CURRENCIES_PATH,
        element: (
          <Can need="MASTER_MANAGE" otherwise={noPermission}>
            <CurrencyScreen />
          </Can>
        ),
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
