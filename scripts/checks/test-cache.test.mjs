import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { knownPasses, readResults, saveResults, stateReader, testKey } from './test-cache.mjs'

// A project of its own with these scripts in it, so the recorder sees its files as the project's.
let root
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-test-cache-')))
  cpSync(import.meta.dirname, join(root, 'scripts/checks'), { recursive: true })
  mkdirSync(join(root, 'apps/mobile/test'), { recursive: true })
  mkdirSync(join(root, 'apps/web/test'), { recursive: true })
  mkdirSync(join(root, 'node_modules'))
  symlinkSync(resolve(import.meta.dirname, '../../node_modules/vitest'), join(root, 'node_modules/vitest'))
  put('apps/mobile/src.mjs', 'export const one = 1')
  put('apps/mobile/data.txt', 'data')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Written as if long ago: only what changes during a run is newer than its start. */
const put = (file, text) => {
  writeFileSync(join(root, file), text)
  const before = new Date(Date.now() - 60_000)
  utimesSync(join(root, file), before, before)
}
const TEST = 'apps/mobile/test/a.test.mjs'

/** Runs the node test file `code` as `pnpm test` does and answers what is remembered of it. */
function run(code, { meanwhile, key = 'k' } = {}) {
  put(TEST, `import assert from 'node:assert/strict'\nimport { test } from 'node:test'\n${code}`)
  const folder = mkdtempSync(join(tmpdir(), 'ramu-test-record-'))
  const env = { ...process.env, RAMU_TEST_RECORD: folder }
  delete env.NODE_TEST_CONTEXT
  const { status } = spawnSync(
    process.execPath,
    ['--test', `--import=${join(root, 'scripts/checks/record-reads.mjs')}`, TEST],
    { cwd: root, env },
  )
  meanwhile?.()
  // The files were made a moment ago, and making them is not a change during the run.
  const saved = saveResults({ key, folder, began: Date.now() + (meanwhile ? -5_000 : 5_000), root: root })
  return { status, ...saved }
}
const known = (key = 'k') => knownPasses([TEST], readResults(key, root), stateReader(root))

test('a pass is remembered until a file the test loaded or read changes', () => {
  const code = `import { one } from '../src.mjs'\nimport { readFileSync, existsSync } from 'node:fs'
test('a', () => { assert.equal(one, 1); assert.equal(readFileSync(new URL('../data.txt', import.meta.url), 'utf8'), 'data'); assert.equal(existsSync('apps/mobile/later.txt'), false) })`
  assert.equal(run(code).status, 0)
  assert.deepEqual(known(), [TEST])
  for (const [file, text, back] of [
    ['apps/mobile/src.mjs', 'export const one = 2', 'export const one = 1'],
    ['apps/mobile/data.txt', 'other', 'data'],
    ['apps/mobile/later.txt', 'now there', null],
    [TEST, 'throw new Error()', undefined],
  ]) {
    put(file, text)
    assert.deepEqual(known(), [], file)
    if (back === null) rmSync(join(root, file))
    else if (back) put(file, back)
    if (back !== undefined) assert.deepEqual(known(), [TEST], `${file} as it was`)
  }
})

test('a failure is never remembered, and forgets the pass before it', () => {
  assert.equal(run(`test('a', () => {})`).status, 0)
  assert.deepEqual(known(), [TEST])
  assert.equal(run(`test('a', () => assert.fail())`).status, 1)
  put(TEST, `import assert from 'node:assert/strict'\nimport { test } from 'node:test'\ntest('a', () => {})`)
  assert.deepEqual(known(), [])
})

for (const [why, code] of [
  [
    'a program started in the project',
    `import { execFileSync } from 'node:child_process'\ntest('a', () => { execFileSync('ls') })`,
  ],
  ['a glob', `import { globSync } from 'node:fs'\ntest('a', () => { globSync('*.md') })`],
  [
    'a walk through folders',
    `import { readdirSync } from 'node:fs'\ntest('a', () => { readdirSync('apps', { recursive: true }) })`,
  ],
  [
    'a worker',
    `import { Worker } from 'node:worker_threads'\ntest('a', () => new Promise((done) => new Worker('1', { eval: true }).on('exit', done)))`,
  ],
  [
    'a write',
    `import { writeFileSync } from 'node:fs'\ntest('a', () => { writeFileSync('apps/mobile/made.txt', '') })`,
  ],
])
  test(`a test with ${why} runs every time`, () => {
    const { status, everyTime } = run(code)
    assert.equal(status, 0)
    assert.equal(everyTime.length, 1)
    assert.deepEqual(known(), [])
  })

test('a program that works elsewhere, such as Git in a temporary folder, does not stop a pass from being kept', () => {
  run(
    `import { execFileSync } from 'node:child_process'\nimport { tmpdir } from 'node:os'\ntest('a', () => { execFileSync('ls', { cwd: tmpdir() }) })`,
  )
  assert.deepEqual(known(), [TEST])
})

test('a file that changed while the tests ran is not trusted', () => {
  run(`import '../src.mjs'\ntest('a', () => {})`, {
    meanwhile: () => writeFileSync(join(root, 'apps/mobile/src.mjs'), 'export const one = 3'),
  })
  assert.deepEqual(known(), [])
})

test('results end with a week, another key, and anything unreadable', () => {
  run(`test('a', () => {})`)
  assert.deepEqual(knownPasses([TEST], readResults('k', root), stateReader(root), Date.now() + 8 * 24 * 3600_000), [])
  assert.deepEqual(known('another'), [])
  writeFileSync(join(root, 'node_modules/.cache/ramu-check/tests.json'), '{"key":')
  assert.deepEqual(known(), [])
})

test('the key follows the settings, the installed packages and what tests see of the environment', () => {
  const key = (env = {}) => testKey(root, env)
  const first = key()
  assert.equal(key({ RAMU_TEST_WORKERS: '3', HOME: '/elsewhere' }), first)
  assert.notEqual(key({ CI: '1' }), first)
  for (const file of [
    'pnpm-lock.yaml',
    'apps/web/vitest.config.ts',
    'node_modules/.modules.yaml',
    'scripts/test.mjs',
  ]) {
    const before = key()
    put(file, 'changed')
    assert.notEqual(key(), before, file)
  }
})

test('Vitest runs are remembered the same way, with the modules a test loaded on the way', () => {
  put('apps/web/deep.ts', 'export const deep = 1')
  put('apps/web/near.ts', "export const near = async () => (await import('./deep')).deep")
  put(
    'apps/web/vitest.config.ts',
    `export default { test: { setupFiles: [${JSON.stringify(join(root, 'scripts/checks/record-reads.mjs'))}] } }`,
  )
  const file = 'apps/web/test/v.test.ts'
  const vitest = (code) => {
    put(file, `import { expect, it } from 'vitest'\nimport { near } from '../near'\n${code}`)
    const folder = mkdtempSync(join(tmpdir(), 'ramu-test-record-'))
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        '--root=apps/web',
        '--reporter=default',
        `--reporter=${join(root, 'scripts/checks/passed-reporter.mjs')}`,
      ],
      { cwd: root, env: { ...process.env, RAMU_TEST_RECORD: folder }, encoding: 'utf8' },
    )
    saveResults({ key: 'k', folder, began: Date.now() + 5_000, root })
    return { status, output: stdout + stderr }
  }
  const remembered = () => knownPasses([file], readResults('k', root), stateReader(root))
  const { status, output } = vitest("it('a', async () => expect(await near()).toBe(1))")
  assert.equal(status, 0, output)
  assert.deepEqual(remembered(), [file])
  put('apps/web/deep.ts', 'export const deep = 2')
  assert.deepEqual(remembered(), [])
  assert.equal(vitest("it('a', async () => expect(await near()).toBe(1))").status, 1)
  put('apps/web/deep.ts', 'export const deep = 1')
  assert.deepEqual(remembered(), [])
})
