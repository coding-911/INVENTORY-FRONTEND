import { http, HttpResponse } from "msw";

/** 로그인한 뒤 모든 화면의 공통 영역(S-03 알림)이 부르는 API. 화면 테스트의 MSW 서버에 같이 넣는다. */
export const layoutHandlers = [
  http.get("*/api/v1/admin/notification", () =>
    HttpResponse.json({
      status: 200,
      code: "OK",
      message: "",
      data: { items: [], page: 1, size: 20, totalCount: 0, unreadCount: 0 },
    }),
  ),
];
