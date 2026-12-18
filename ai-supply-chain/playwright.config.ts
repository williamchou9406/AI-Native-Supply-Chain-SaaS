import { defineConfig, devices } from '@playwright/test'

// E2E 使用独立端口与独立数据库（3101 API + 5174 前端 + e2e.db），
// 避免与本机开发服务（3001/5173）冲突，也不触发开发环境的登录限流。
const E2E_API = 'http://localhost:3101'
const E2E_WEB = 'http://localhost:5174'

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/._*'],
  // 有状态写用例共享同一个 e2e.db，并行执行会互相污染。关闭完全并行并单 worker 串行，牺牲速度换稳定。
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: E2E_WEB,
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: `DB_DRIVER=sqlite RATE_LIMIT_GLOBAL_MAX=10000 RATE_LIMIT_LOGIN_MAX=1000 RATE_LIMIT_REGISTER_MAX=1000 RATE_LIMIT_AGENT_MAX=1000 RATE_LIMIT_AI_MAX=1000 API_PORT=3101 CORS_ORIGIN=${E2E_WEB} DATABASE_URL=file:./e2e.db npm run api:e2e`,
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
