import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs([
  {
    name: "S-92 품목군 추가",
    path: "/admin/categories",
    opener: "품목군 추가",
    type: { 코드: "UPS", 이름: "무정전" },
    submit: "추가",
    cancel: "취소",
  },
]);
