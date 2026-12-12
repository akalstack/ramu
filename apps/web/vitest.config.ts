import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Several agents often run tests at once on one machine; half the cores each keeps it responsive. CI keeps Vitest's default.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { maxWorkers: process.env.CI ? undefined : '50%', include: ['test/**/*.test.ts'], testTimeout: 30_000 },
})
