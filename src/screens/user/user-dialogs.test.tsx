import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs(
  [
    {
      name: "S-97 역할 고치기",
      path: "/admin/roles",
      opener: "조회 고치기",
      type: { "역할 이름": "2" },
      submit: "저장",
      cancel: "취소",
    },
    {
      name: "S-91 계정 만들기",
      path: "/admin/users",
      opener: "계정 만들기",
      type: {
        "로그인 ID": "lee",
        이름: "이조회",
        "처음 비밀번호": "1234",
        "처음 비밀번호 확인": "1234",
      },
      pick: ["역할", "조회"],
      submit: "만들기",
      cancel: "취소",
    },
  ],
  {
    "/user/role": [{ id: "role-2", code: "VIEWER", name: "조회", permissions: [], version: 1 }],
    "/user/permission": [],
  },
);
