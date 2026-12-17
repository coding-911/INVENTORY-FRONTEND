import { lostResponseDialogs, page } from "../../test-dialogs";

lostResponseDialogs(
  [
    {
      name: "S-25 창고 등록",
      path: "/admin/warehouses",
      opener: "창고 등록",
      type: { "창고 코드": "W1", "창고 이름": "본사" },
      submit: "등록",
      cancel: "취소",
    },
    {
      name: "S-25 위치 고치기",
      path: "/admin/warehouses?tab=location",
      opener: "A-01 고치기",
      type: { "위치 이름": "2" },
      submit: "저장",
      cancel: "취소",
    },
  ],
  {
    "/warehouse/location": page({
      id: "location-1",
      locationCode: "A-01",
      locationName: "선반",
      locationType: "INTERNAL",
      warehouse: { id: "warehouse-1", warehouseName: "본사" },
      isActive: true,
      version: 1,
    }),
  },
);
