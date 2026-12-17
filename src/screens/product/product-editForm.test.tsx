import { editFormScreens } from "../../test-editForm";

const UPS = {
  id: "product-1",
  itemCode: "0123",
  productName: "UPS",
  serialManaged: true,
  isActive: true,
};

editFormScreens([
  {
    name: "S-22 제품 상세",
    path: "/products/product-1",
    api: "/product/product-1",
    value: { ...UPS, unit: "EA", category: { id: "category-1" } },
    field: /^제조사/,
    key: "manufacturer",
    other: { modelName: "다른 사람" },
    save: "저장",
    saved: "0123 제품을 저장했습니다",
    remove: /삭제$/,
    confirmRemove: "삭제",
  },
  {
    name: "S-24 구성 묶음 상세",
    path: "/bundles/bundle-1",
    api: "/product/bundle/bundle-1",
    value: {
      id: "bundle-1",
      bundleCode: "BD-1",
      isActive: true,
      components: [{ product: UPS, quantityPerSet: 1 }],
    },
    field: /^묶음명/,
    key: "bundleName",
    other: { note: "다른 사람" },
    save: "저장",
    saved: "BD-1 구성 묶음을 저장했습니다",
    remove: /삭제$/,
    confirmRemove: "삭제",
  },
]);
