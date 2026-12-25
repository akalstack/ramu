import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scopeOf } from './ci-scope.mjs'

test('only documents skip the tests, and anything unknown runs everything', () => {
  assert.deepEqual(scopeOf(['docs/guide/git.md', 'README.md', '.github/ISSUE_TEMPLATE/bug.yml']), {
    tests: false,
    app: false,
  })
  assert.deepEqual(scopeOf([]), { tests: true, app: true })
  for (const file of [
    'package.json',
    'pnpm-lock.yaml',
    '.github/workflows/ci.yml',
    'scripts/test.mjs',
    'apps/web/src/main.tsx',
    'packages/shared/src/index.ts',
    // Read by the app itself, unlike the documents at the top.
    'apps/server/skills/ramu/SKILL.md',
  ])
    assert.deepEqual(scopeOf(['docs/roadmap.md', file]), { tests: true, app: true }, file)
})

test('the phone app, the site and tests are not in the desktop app, so they never build it', () => {
  const outside = [
    'apps/mobile/src/app/index.tsx',
    'apps/site/src/pages/index.astro',
    'apps/web/test/endFollow.test.ts',
  ]
  assert.deepEqual(scopeOf(outside), { tests: true, app: false })
  assert.deepEqual(scopeOf([...outside, 'apps/web/src/chat/endFollow.ts']), { tests: true, app: true })
})
