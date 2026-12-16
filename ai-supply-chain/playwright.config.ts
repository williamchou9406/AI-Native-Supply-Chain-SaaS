import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/._*'],
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'RATE_LIMIT_LOGIN_MAX=1000 RATE_LIMIT_REGISTER_MAX=1000 RATE_LIMIT_AGENT_MAX=1000 RATE_LIMIT_AI_MAX=1000 npm run api:e2e',
      url: 'http://localhost:3001/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm run dev -- --port 5173',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
})
