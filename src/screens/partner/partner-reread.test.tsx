import { PARTNER } from "../../test-fixtures";
import { conflictReloadFails, startServer } from "../../test-reread";

// 거래처 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

startServer();

conflictReloadFails([
  {
    name: "S-27 거래처 상세",
    path: "/partners/partner-1",
    api: "/partner/partner-1",
    value: { ...PARTNER, isActive: true, roles: [], contacts: [], version: 1 },
    field: /^비고/,
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);
