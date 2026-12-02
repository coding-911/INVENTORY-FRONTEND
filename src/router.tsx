import { Typography } from "@mui/material";
import { createBrowserRouter, type RouteObject } from "react-router";
import { AppLayout } from "./screens/common/AppLayout";
import { LoginScreen } from "./screens/common/LoginScreen";
import { PASSWORD_PATH } from "./screens/common/paths";
import { PasswordScreen } from "./screens/common/PasswordScreen";

// 라우트 id = 화면 ID(S-01 등). 화면은 묶음마다 더한다 (docs/screens/screen-list.md).
export const routes: RouteObject[] = [
  { id: "S-01", path: "/login", element: <LoginScreen /> },
  {
    element: <AppLayout />,
    children: [
      // 홈(S-10)을 만들기 전까지 빈 첫 화면을 둔다.
      { index: true, element: <Typography>자산관리</Typography> },
      { id: "S-02", path: PASSWORD_PATH, element: <PasswordScreen /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
