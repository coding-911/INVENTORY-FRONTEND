import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs([
  {
    name: "S-92 품목군 등록",
    path: "/admin/categories",
    opener: "품목군 등록",
    type: { 코드: "UPS", 이름: "무정전" },
    submit: "등록",
    cancel: "취소",
  },
]);
