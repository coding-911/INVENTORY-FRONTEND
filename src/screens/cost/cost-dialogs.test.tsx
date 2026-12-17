import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs(
  [
    {
      name: "S-93 통화 등록",
      path: "/admin/currencies",
      opener: "통화 등록",
      type: { "통화 코드": "EUR", 이름: "유로" },
      submit: "등록",
      cancel: "취소",
    },
    {
      name: "S-93 통화 이름 바꾸기",
      path: "/admin/currencies",
      opener: "USD 이름 바꾸기",
      type: { 이름: "2" },
      submit: "저장",
      cancel: "취소",
    },
    // 여는 곳은 S-31이고 대화상자는 ExtraCostSection이다.
    {
      name: "S-36 부대비용 넣기",
      path: "/projects/project-1",
      opener: "스탁 부대비용 넣기",
      type: { 금액: "1000" },
      submit: "저장",
      cancel: "취소",
    },
  ],
  {
    "/cost/currency": [{ code: "USD", name: "달러", minorUnit: 2, isActive: true }],
    "/project/project-1": {
      id: "project-1",
      projectCode: "P-1",
      projectName: "스탁",
      isStock: true,
      documents: [],
      version: 1,
    },
  },
);
