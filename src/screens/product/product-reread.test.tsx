import { CABLE, UPS } from "../../test-fixtures";
import { conflictReloadFails, startServer } from "../../test-reread";

// 제품·구성 묶음 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

startServer();

conflictReloadFails([
  {
    name: "S-22 제품 상세",
    path: "/products/product-1",
    api: "/product/product-1",
    value: { ...CABLE, unit: "EA", category: { id: "category-1" }, version: 1 },
    field: /^비고/,
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
  {
    name: "S-24 구성 묶음 상세",
    path: "/bundles/bundle-1",
    api: "/product/bundle/bundle-1",
    value: {
      id: "bundle-1",
      bundleCode: "BD-1",
      bundleName: "세트",
      isActive: true,
      components: [{ product: UPS, quantityPerSet: 1 }],
      version: 1,
    },
    field: /^비고/,
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);
