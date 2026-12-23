// 화면 모듈이 Zod 스키마를 만들기 전에 설정해야 해서 맨 먼저 불러온다
import "./zodConfig";
import "@fontsource-variable/noto-sans-kr";
import "./fonts.css";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { createQueryClient } from "./queryClient";
import { router } from "./router";
import { preloadScreens } from "./screens/common/lazyScreen";
import { theme } from "./theme";

const queryClient = createQueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);

// 첫 화면이 쓰는 파일과 조회를 먼저 받게 조금 뒤에 시작한다.
window.addEventListener("load", () => setTimeout(() => void preloadScreens(), 3000));
