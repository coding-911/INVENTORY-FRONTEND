import { createBrowserRouter } from "react-router";

// 라우트 id = 화면 ID(S-01 등). 화면은 묶음마다 더한다 (docs/screens/screen-list.md).
export const router = createBrowserRouter([
  {
    path: "/",
    element: <p>자산관리</p>,
  },
]);
