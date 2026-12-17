import { CABLE } from "../../test-fixtures";
import { rereadFails, startServer } from "../../test-reread";

// 배정 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

startServer();

rereadFails([
  {
    name: "S-51 배정하기",
    path: "/allocations/new?projectId=project-1&productId=product-1",
    answers: {
      "/allocation/available": {
        product: CABLE,
        availableQuantity: 3,
        owners: [
          { ownerType: "OWN", stockQuantity: 3, allocatedQuantity: 0, availableQuantity: 3 },
        ],
        plannedCandidates: [],
      },
    },
    field: /^비고/,
  },
]);
