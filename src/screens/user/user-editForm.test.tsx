import { editFormScreens } from "../../test-editForm";

editFormScreens(
  [
    {
      name: "S-91 계정 상세",
      path: "/admin/users/user-2",
      api: "/user/user-2",
      value: {
        id: "user-2",
        loginId: "lee",
        email: "lee@unipoint.co.kr",
        role: { id: "role-2" },
        isActive: true,
      },
      field: /^이름/,
      key: "name",
      other: { email: "other@unipoint.co.kr" },
      save: "저장",
      saved: "lee 계정을 저장했습니다",
      remove: /삭제$/,
      confirmRemove: "삭제",
    },
  ],
  { "/user/role": [{ id: "role-2", code: "VIEWER", name: "조회" }] },
);
