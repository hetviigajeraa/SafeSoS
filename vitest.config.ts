import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/ui/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 15_000, hookTimeout: 60_000, maxWorkers: 3,       // each integration file starts its own Postgres
    env: { NODE_ENV: 'test', LOG_LEVEL: 'error', AI_PROVIDER: 'none', DATABASE_URL: '', GEMINI_API_KEY: '', DATA_GOV_API_KEY: '' },
  },
})
