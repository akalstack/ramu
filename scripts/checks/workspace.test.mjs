import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import {
  cacheFolder,
  changedFiles,
  filesToCheck,
  namedFiles,
  projectFiles,
  relatedTests,
  shardOf,
  suiteOf,
} from './workspace.mjs'

const made = []
const folder = () => {
  const root = mkdtempSync(join(tmpdir(), 'ramu-checks-'))
  made.push(root)
  return root
}
afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true })
})

test('a change is what differs from where the branch left the base, and settings widen what is read', () => {
  const root = folder()
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
    })
  const write = (name, text = name) => writeFileSync(join(root, name), text)
  git('init', '-q')
  for (const name of ['same.ts', 'edited.ts', 'gone.ts']) write(name)
  git('add', '.')
  git('commit', '-qm', 'base')
  git('branch', 'base')
  write('committed.ts')
  git('add', '.')
  git('commit', '-qm', 'work')
  write('edited.ts', 'changed')
  write('new file.ts')
  rmSync(join(root, 'gone.ts'))
  const { files } = changedFiles(root, 'base')
  assert.deepEqual(files, ['committed.ts', 'edited.ts', 'gone.ts', 'new file.ts'])
  assert.deepEqual(filesToCheck(files, root), ['committed.ts', 'edited.ts', 'new file.ts'])
  assert.deepEqual(filesToCheck([...files, 'eslint.config.mjs'], root), ['.'])
})

test('what the tools remember goes when their settings or the installed packages change', () => {
  const root = folder()
  const first = cacheFolder(root)
  assert.equal(cacheFolder(root), first)
  for (const file of ['eslint.config.mjs', 'pnpm-lock.yaml', '.prettierrc.json']) {
    const before = cacheFolder(root)
    writeFileSync(join(root, file), 'changed')
    assert.notEqual(cacheFolder(root), before, file)
    assert.equal(readdirSync(join(root, 'node_modules/.cache/ramu-check')).length, 1)
  }
  mkdirSync(join(root, 'node_modules/.pnpm'), { recursive: true })
  const before = cacheFolder(root)
  writeFileSync(join(root, 'node_modules/.modules.yaml'), 'another install')
  assert.notEqual(cacheFolder(root), before)
})

const PROJECT = {
  'packages/shared/src/chat/a.ts': '',
  'packages/shared/src/chat/deep.ts': "import { a } from './a'",
  'apps/web/src/lib/b.ts': "import { deep } from '@ramu/shared/chat/deep'",
  'apps/web/src/components/c.tsx': "import { b } from '@/lib/b'",
  'apps/web/test/c.test.ts': "import { c } from '../src/components/c'",
  'apps/web/test/mocked.test.ts': "vi.mock('../src/lib/b', () => ({}))",
  'packages/shared/test/a.test.ts': "import { a } from '../src/chat/a'",
  'apps/mobile/test/d.test.mjs': "readFileSync(new URL('../src/runtime/d.ts', import.meta.url))",
  'apps/mobile/src/runtime/d.ts': '',
  'scripts/e.mjs': '',
  'scripts/e.test.mjs': "import { e } from './e.mjs'",
}
const related = (changed, options) =>
  relatedTests(changed, Object.keys(PROJECT), { read: (file) => PROJECT[file], ...options })

test('names are followed through relative paths, the app alias and the shared packages', () => {
  const exists = (file) => file in PROJECT
  assert.deepEqual(
    [...namedFiles('apps/web/src/lib/b.ts', PROJECT['apps/web/src/lib/b.ts'], exists)],
    ['packages/shared/src/chat/deep.ts'],
  )
  assert.deepEqual(
    [...namedFiles('apps/web/src/components/c.tsx', PROJECT['apps/web/src/components/c.tsx'], exists)],
    ['apps/web/src/lib/b.ts'],
  )
})

test('a change brings the tests that name it, else those of the nearest files that use it', () => {
  assert.deepEqual(related(['packages/shared/src/chat/a.ts']).tests, ['packages/shared/test/a.test.ts'])
  assert.deepEqual(related(['packages/shared/src/chat/deep.ts']).tests, ['apps/web/test/mocked.test.ts'])
  assert.deepEqual(related(['apps/web/src/components/c.tsx']).tests, ['apps/web/test/c.test.ts'])
  assert.deepEqual(related(['apps/mobile/src/runtime/d.ts']).tests, ['apps/mobile/test/d.test.mjs'])
  assert.deepEqual(related(['scripts/e.mjs']).tests, ['scripts/e.test.mjs'])
  assert.deepEqual(related(['docs/guide.md']), { tests: [], left: 0 })
})

test('changed tests always run, and what goes past the limit is counted', () => {
  const { tests, left } = related(['apps/web/test/c.test.ts', 'packages/shared/src/chat/a.ts'], { max: 1 })
  assert.deepEqual(tests, ['apps/web/test/c.test.ts'])
  assert.equal(left, 1)
})

test('parts of the tests hold every file once and take about as long as each other', () => {
  const files = projectFiles().filter(suiteOf)
  for (const count of [1, 3, 4]) {
    const parts = Array.from({ length: count }, (_, at) => shardOf(files, at + 1, count))
    assert.deepEqual(parts.flat().sort(), [...files].sort())
    assert.ok(parts.every((part) => part.length))
  }
  // A package is cut only where a part ends.
  const folders = [1, 2, 3].flatMap((part) => [...new Set(shardOf(files, part, 3).map((file) => suiteOf(file).folder))])
  assert.ok(folders.length <= new Set(folders).size + 2)
})
