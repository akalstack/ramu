import { resolve } from 'node:path'
import { build, type Rolldown } from 'vite'
import { expect, it } from 'vitest'
import { earlyUses } from '../../../scripts/check-bundle-order.mjs'

// Tests run the source, where each module has its own scope. The shipped server has one, and a value built there from a
// module placed later is `undefined`: GitHub's pull request page asked for a field of that name.
it('assigns every module-level value of the built server before it is used', async () => {
  const root = resolve(__dirname, '..')
  const built = (await build({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false },
  })) as Rolldown.RolldownOutput
  const early = built.output.flatMap((file) =>
    file.type === 'chunk'
      ? earlyUses(file.code, file.fileName).map((use) => `${file.fileName}:${use.line} uses ${use.name}`)
      : [],
  )
  expect(early).toEqual([])
}, 120_000)
