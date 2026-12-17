import { editFormScreens } from "../../test-editForm";

editFormScreens([
  {
    name: "S-27 거래처 상세",
    path: "/partners/partner-1",
    api: "/partner/partner-1",
    value: { id: "partner-1", partnerName: "버티브", isActive: true, roles: [], contacts: [] },
    field: /^비고/,
    key: "note",
    other: { address: "다른 사람" },
    save: "저장",
    saved: "버티브 거래처를 저장했습니다",
    remove: /삭제$/,
    confirmRemove: "삭제",
  },
]);
