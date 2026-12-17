import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs([
  {
    name: "S-30 프로젝트 만들기",
    path: "/projects",
    opener: "프로젝트 만들기",
    type: { 프로젝트명: "서울" },
    submit: "만들기",
    cancel: "취소",
  },
]);
