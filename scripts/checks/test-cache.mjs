// Remembers which test files passed and everything each of them read, so a run can leave out those whose files are all
// as they were. A result is used only when the tools, the installed packages, the settings, the environment tests see
// and every recorded file are the same, and for a week at most, since a test may depend on the date.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { CACHE, ROOT, SUITES, sha, contentOf, toolsKey } from './workspace.mjs'

const WEEK = 7 * 24 * 60 * 60_000

const SEEN_BY_TESTS = /^(CI|TZ|LANG|LC_.*|NODE_.*|VITEST.*|RAMU_.*|TERM|FORCE_COLOR|NO_COLOR|PATH|SHELL)$/
/** Set by these scripts for how a run goes, not for what tests see. */
const OURS = /^RAMU_(TEST_RECORD|TEST_WORKERS|TEST_EXPLAIN|CHECK_.*)$/

export function testKey(root = ROOT, env = process.env) {
  const settings = [
    ...SUITES.flatMap(({ folder }) =>
      ['package.json', 'tsconfig.json', 'vitest.config.ts'].map((file) => `${folder}/${file}`),
    ),
    'apps/server/test/vitestSetup.ts',
    'scripts/test-workers.mjs',
    'scripts/test-temp.mjs',
    'scripts/node-test.mjs',
    'scripts/test.mjs',
    ...readdirSync(join(root, 'scripts/checks')).map((file) => `scripts/checks/${file}`),
  ]
  return sha(
    toolsKey(root),
    ...settings.map((file) => contentOf(root, file)),
    ...Object.keys(env)
      .filter((name) => SEEN_BY_TESTS.test(name) && !OURS.test(name))
      .sort()
      .map((name) => `${name}=${env[name]}`),
  )
}

/** What is at each path now: a file's content, a folder's names, or nothing. Asked once per path and run. */
export function stateReader(root = ROOT) {
  const known = new Map()
  return (path) => {
    let state = known.get(path)
    if (state === undefined) {
      const full = join(root, path)
      try {
        state = statSync(full).isDirectory()
          ? `d${sha(
              ...readdirSync(full)
                .filter((name) => name !== '.DS_Store')
                .sort(),
            )}`
          : `f${sha(readFileSync(full))}`
      } catch {
        state = '-'
      }
      known.set(path, state)
    }
    return state
  }
}

const fileOf = (root) => join(root, CACHE, 'tests.json')

/** `{ key, paths, tests: { [test]: { at, ms, inputs: [index into paths], state } } }`, or an empty one. */
export function readResults(key, root = ROOT) {
  try {
    const saved = JSON.parse(readFileSync(fileOf(root), 'utf8'))
    if (saved.key === key) return saved
  } catch {
    // None yet, or a half-made one: nothing is known.
  }
  return { key, paths: [], tests: {} }
}

const stateOf = (inputs, read) => sha(...inputs.map((path) => `${path}\0${read(path)}`))

/** Which of `tests` passed before with everything they read as it is now. */
export function knownPasses(tests, saved, read = stateReader(), now = Date.now()) {
  return tests.filter((test) => {
    const entry = saved.tests[test]
    if (!entry || now - entry.at > WEEK) return false
    return (
      entry.state ===
      stateOf(
        entry.inputs.map((index) => saved.paths[index]),
        read,
      )
    )
  })
}

export const recordFolder = () => mkdtempSync(join(tmpdir(), 'ramu-test-record-'))

/** Keeps what this run's tests read, for those that passed. Files that changed while it ran are not trusted. */
export function saveResults({ key, folder, began, root = ROOT, now = Date.now() }) {
  const passed = new Set()
  const records = []
  for (const name of readdirSync(folder)) {
    const entry = JSON.parse(readFileSync(join(folder, name), 'utf8'))
    if (name.startsWith('passed-')) for (const file of entry) passed.add(relative(root, file).replaceAll('\\', '/'))
    else records.push(entry)
  }
  const read = stateReader(root)
  const changedSince = new Map()
  const changed = (path) => {
    if (!changedSince.has(path)) {
      try {
        const info = statSync(join(root, path))
        changedSince.set(path, info.isFile() && Math.max(info.mtimeMs, info.ctimeMs) >= began)
      } catch {
        changedSince.set(path, false)
      }
    }
    return changedSince.get(path)
  }
  // Read again: another run may have saved its own results meanwhile.
  const saved = readResults(key, root)
  const all = new Map(
    Object.entries(saved.tests).map(([test, entry]) => [
      test,
      { ...entry, inputs: entry.inputs.map((index) => saved.paths[index]) },
    ]),
  )
  const kept = []
  for (const { test, ok, always, inputs } of records) {
    all.delete(test)
    if (!(ok ?? passed.has(test)) || always) continue
    const names = [...new Set(inputs)].sort()
    if (names.some(changed)) continue
    all.set(test, { at: now, inputs: names, state: stateOf(names, read) })
    kept.push(test)
  }
  const index = new Map()
  const tests = {}
  for (const [test, entry] of all) {
    if (now - entry.at > WEEK) continue
    tests[test] = {
      ...entry,
      inputs: entry.inputs.map((path) => {
        if (!index.has(path)) index.set(path, index.size)
        return index.get(path)
      }),
    }
  }
  const file = fileOf(root)
  mkdirSync(join(root, CACHE), { recursive: true })
  // Renamed into place, so a run beside this one never reads half of it.
  writeFileSync(`${file}.${process.pid}`, JSON.stringify({ key, paths: [...index.keys()], tests }))
  renameSync(`${file}.${process.pid}`, file)
  rmSync(folder, { recursive: true, force: true })
  return { kept, everyTime: records.filter((record) => record.always) }
}
