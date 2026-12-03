import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// 개발 중에는 /api 요청을 로컬 백엔드로 넘긴다. 화면과 API가 같은 주소가 되어
// 로그인 쿠키(SESSION, XSRF-TOKEN)가 그대로 따라간다 (docs/dev/tech-stack.md 4절).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:8080",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test-setup.ts"],
    // e2e/는 Playwright가 돌린다.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
