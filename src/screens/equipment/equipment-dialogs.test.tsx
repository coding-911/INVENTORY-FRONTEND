import { lostResponseDialogs } from "../../test-dialogs";

// 시리얼·메모 수정은 처리 메뉴 안에서 열어 equipment-change.test.tsx에서 같은 것을 본다.
lostResponseDialogs(
  [
    {
      name: "S-46 보증 넣기",
      path: "/equipment/equipment-1",
      opener: "보증 넣기",
      type: { 비고: "계약서" },
      submit: "저장",
      cancel: "취소",
    },
    {
      name: "S-46 현장 수리 기록",
      path: "/equipment/equipment-1",
      opener: "현장 수리 기록",
      type: { "고친 내용": "팬 교체" },
      submit: "기록",
      cancel: "취소",
    },
  ],
  {
    "/equipment/equipment-1": {
      id: "equipment-1",
      serialNo: "SN-1",
      status: "DELIVERED",
      ownerType: "OWN",
      events: [],
      version: 1,
    },
    "/equipment/equipment-1/warranty": { status: "UNKNOWN", changes: [] },
  },
);
