import { conflictReloadFails, startServer } from "../../test-reread";

// 계정 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

startServer();

conflictReloadFails([
  {
    name: "S-91 계정 상세",
    path: "/admin/users/user-2",
    api: "/user/user-2",
    value: { id: "user-2", loginId: "lee", name: "이조회", role: { id: "role-2" }, version: 1 },
    answers: { "/user/role": [{ id: "role-2", code: "VIEWER", name: "조회" }] },
    field: /^이름/,
    key: "name",
    save: "저장",
    reload: "최신 내용 다시 보기",
  },
]);
