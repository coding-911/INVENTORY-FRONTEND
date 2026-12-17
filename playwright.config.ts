import { defineConfig } from "@playwright/test";

// 로컬 백엔드(localhost:8080, admin / 1234)에 대고 도는 화면 스모크. 백엔드는 먼저 띄워 둔다.
// 브라우저는 PC에 깔린 Edge를 쓴다(Playwright 브라우저를 따로 받지 않는다).
// 여러 작업 폴더를 함께 돌릴 때는 폴더마다 E2E_PORT(화면)와 BACKEND_URL(vite.config.ts)을 다르게 준다.
const port = process.env.E2E_PORT ?? "5173";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "msedge",
    locale: "ko-KR",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
  },
});
