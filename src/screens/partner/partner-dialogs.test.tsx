import { lostResponseDialogs } from "../../test-dialogs";

lostResponseDialogs(
  [
    {
      name: "S-27 담당자 추가",
      path: "/partners/partner-1",
      opener: "담당자 추가",
      type: { 이름: "박담당" },
      submit: "저장",
      cancel: "취소",
    },
  ],
  {
    "/partner/partner-1": { id: "partner-1", partnerName: "버티브", contacts: [], version: 1 },
  },
);
