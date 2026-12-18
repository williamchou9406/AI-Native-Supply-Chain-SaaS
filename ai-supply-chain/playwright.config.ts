import { defineConfig, devices } from '@playwright/test'

// E2E 使用独立端口与独立数据库（3101 API + 5174 前端 + e2e.db），
// 避免与本机开发服务（3001/5173）冲突，也不触发开发环境的登录限流。
const E2E_API = 'http://localhost:3101'
const E2E_WEB = 'http://localhost:5174'

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/._*'],
  fullyParallel: true,
  // 2 workers: 避免 4 个页面同时冷启动 Vite/WebGL 造成内容页交互用例偶发超时。
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: E2E_WEB,
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: `RATE_LIMIT_GLOBAL_MAX=10000 RATE_LIMIT_LOGIN_MAX=1000 RATE_LIMIT_REGISTER_MAX=1000 RATE_LIMIT_AGENT_MAX=1000 RATE_LIMIT_AI_MAX=1000 API_PORT=3101 CORS_ORIGIN=${E2E_WEB} DATABASE_URL=file:./e2e.db npm run api:e2e`,
      url: `${E2E_API}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `VITE_API_BASE=${E2E_API} npm run dev -- --port 5174 --strictPort`,
      url: E2E_WEB,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
})
