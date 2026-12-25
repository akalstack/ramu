import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { recordSetup, testWorkers } from '../../scripts/test-workers.mjs'

// Several threads and the lander test on one machine; a run takes only the cores idle now. CI keeps Vitest's default.
export default defineConfig({
  resolve: {
    alias: [
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      { find: /^cn$/, replacement: fileURLToPath(new URL('./src/lib/cn.ts', import.meta.url)) },
    ],
  },
  test: {
    maxWorkers: process.env.CI ? undefined : testWorkers(),
    include: ['test/**/*.test.ts'],
    setupFiles: recordSetup(),
    testTimeout: 30_000,
  },
})
