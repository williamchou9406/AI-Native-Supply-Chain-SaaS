import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'apps/api/src/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**', '**/._*', '**/.DS_Store'],
    environment: 'node',
    env: { DATABASE_URL: 'file:./test.db', DB_DRIVER: 'sqlite', NODE_ENV: 'test' },
    globalSetup: ['./vitest.globalSetup.ts'],
    server: {
      deps: {
        external: ['node:sqlite'],
      },
    },
  },
})
