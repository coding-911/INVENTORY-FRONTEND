import { rereadFails, rereadKeeps, startServer } from "../../test-reread";
import { daysBefore, today } from "../common/work";

// 장비 화면의 다시 읽기 사례. 시나리오는 test-reread.tsx에 있다.

startServer();

rereadFails([
  { name: "S-85 기준일 전 납품", path: "/admin/pre-cutover-delivery", field: /^시리얼/ },
]);

rereadKeeps([
  {
    name: "S-85 기준일 전 납품: 기준일이 바뀌었다",
    path: "/admin/pre-cutover-delivery",
    field: /^시리얼/,
    later: {
      "/inventory/cutover": { cutoverDate: daysBefore(today(), 9), locked: false, version: 2 },
    },
  },
]);
