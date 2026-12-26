import { defineConfig } from 'vitest/config'
import { recordSetup, testWorkers } from '../../scripts/test-workers.mjs'

// Several threads and the lander test on one machine; a run takes only the cores idle now. CI keeps Vitest's default.
export default defineConfig({
  test: {
    maxWorkers: process.env.CI ? undefined : testWorkers(),
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    globalSetup: ['../../scripts/test-temp.mjs'],
    setupFiles: [...recordSetup(), 'test/vitestSetup.ts'],
  },
})
