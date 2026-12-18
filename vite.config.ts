import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// 개발 중에는 /api 요청을 로컬 백엔드로 넘긴다. 화면과 API가 같은 주소가 되어
// 로그인 쿠키(SESSION, XSRF-TOKEN)가 그대로 따라간다 (docs/dev/tech-stack.md 4절).
// 여러 작업 폴더를 함께 띄울 때는 BACKEND_URL로 폴더마다 다른 백엔드를 쓴다.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": process.env.BACKEND_URL ?? "http://localhost:8080",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test-setup.ts"],
    // 화면 테스트는 여러 번 기다린다(한 번에 5초까지, test-setup.ts). 함께 돌려 느려져도 테스트 시간이 먼저 끝나지 않게 한다.
    testTimeout: 30000,
    // e2e/는 Playwright가 돌린다.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
