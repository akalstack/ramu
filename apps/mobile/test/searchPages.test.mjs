import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as paging from '../../../packages/shared/src/paging.ts'
import * as archivedThreads from '../src/runtime/archivedThreads.ts'
import { sharedModule } from './tsModule.mjs'

const doneThreads = sharedModule('doneThreads')

/** The hook over state that lasts between draws, with timers run at once and no screen. */
function harness() {
  const code = ts.transpileModule(readFileSync(new URL('../src/runtime/searchPages.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const slots = []
  let at = 0
  let effects = []
  const react = {
    useState: (initial) => {
      const index = at++
      slots[index] ??= { value: initial }
      const slot = slots[index]
      return [slot.value, (next) => (slot.value = typeof next === 'function' ? next(slot.value) : next)]
    },
    useEffect: (effect, deps) => {
      const index = at++
      if (slots[index]?.deps.every((value, n) => value === deps[n])) return
      slots[index]?.cleanup?.()
      const slot = (slots[index] = { deps })
      effects.push(() => (slot.cleanup = effect()))
    },
  }
  const modules = {
    react,
    '@ramu/shared/doneThreads': doneThreads,
    '@ramu/shared/paging': paging,
    './archivedThreads': archivedThreads,
  }
  const module = { exports: {} }
  runInNewContext(code, {
    module,
    exports: module.exports,
    require: (id) => modules[id],
    setTimeout: (run) => setTimeout(run),
    clearTimeout,
  })
  const draw = (...args) => {
    at = 0
    const drawn = module.exports.useSearchPages(...args)
    for (const effect of effects.splice(0)) effect()
    return drawn
  }
  return { ...module.exports, draw }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const thread = (id, doneAt) => ({ id, title: `Deploy ${id}`, status: 'idle', doneAt, lastActiveAt: 1 })
/** Hosts with finished threads that answer two at a time, as the real call does. */
const hosts = {
  a: [thread('a1', 100), thread('a2', 90), thread('a3', 80), thread('a4', 10)],
  b: [thread('b1', 95), thread('b2', 20), thread('b3', 5)],
}
const titles = (rows) => Array.from(rows, (row) => row.task.id)

test('every matching finished thread of every host is reached, newest first, with no gap on the way', async () => {
  const { draw, doneRows, nextDoneCursor } = harness()
  const read = async (hostId, held) => {
    const { page, remaining } = doneThreads.olderDoneThreads(hosts[hostId], nextDoneCursor(held), 2)
    return { tasks: page, remaining }
  }
  const all = titles(Object.entries(hosts).flatMap(([, tasks]) => tasks.map((task) => ({ task })))).sort(
    (x, y) =>
      [...hosts.a, ...hosts.b].find((t) => t.id === y).doneAt - [...hosts.a, ...hosts.b].find((t) => t.id === x).doneAt,
  )
  draw('deploy', 'a,b', read)
  await settle()
  let search = draw('deploy', 'a,b', read)
  for (let press = 0; search.more; press++) {
    const shown = titles(doneRows(search.pages, () => false))
    assert.deepEqual(shown, all.slice(0, shown.length))
    assert.ok(press < 5)
    search.loadMore()
    await settle()
    search = draw('deploy', 'a,b', read)
  }
  assert.deepEqual(titles(doneRows(search.pages, () => false)), all)
  // One this phone holds is in the search's own list already.
  assert.ok(!titles(doneRows(search.pages, (_host, id) => id === 'a3')).includes('a3'))
})

test('a host that cannot answer leaves the others, and an earlier search never shows under a newer one', async () => {
  const { draw } = harness()
  const read = async (hostId) => {
    if (hostId === 'b') throw new Error('Unknown method tasks.donePage')
    return { tasks: hosts.a.slice(0, 1), remaining: 0 }
  }
  draw('deploy', 'a,b', read)
  await settle()
  assert.deepEqual(Object.keys(draw('deploy', 'a,b', read).pages), ['a'])
  assert.deepEqual(Object.keys(draw('other', 'a,b', read).pages), [])
  assert.deepEqual(Object.keys(draw('', 'a,b', read).pages), [])
})
