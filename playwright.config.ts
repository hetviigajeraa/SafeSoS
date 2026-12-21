import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

// The tests get their own API, database and password, so they never touch the development data. Workers inherit these values.
const password = (process.env.E2E_ADMIN_PASSWORD ??= randomBytes(16).toString('hex'))
const data = (process.env.E2E_DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'safesos-e2e-')))
const WEB = 'http://localhost:8793'

export default defineConfig({
  testDir: 'tests/e2e', timeout: 45_000, expect: { timeout: 12_000 }, workers: 1, reporter: 'list',
  use: { baseURL: WEB, geolocation: { latitude: 19.0601, longitude: 72.8478 }, permissions: ['geolocation'], trace: 'retain-on-failure' },
  // One server hosts the API and the production build, exactly as it runs online.
  webServer: {
    command: 'npm run build -w @safesos/web && npm run start -w @safesos/api', url: `${WEB}/api/v1/health`, timeout: 120_000, reuseExistingServer: false,
    // Empty values win over apps/api/.env: no Supabase, no AI key, no background feeds.
    env: { SERVE_WEB: '1', PORT: '8793', DATA_DIR: data, ADMIN_EMAIL: 'admin@safesos.test', ADMIN_PASSWORD: password, WEB_ORIGIN: WEB, WORKERS: '0', AI_PROVIDER: 'none', GEMINI_API_KEY: '', DATABASE_URL: '', SUPABASE_URL: '', SUPABASE_ANON_KEY: '' },
  },
})
