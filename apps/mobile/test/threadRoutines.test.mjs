import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const compile = (path, modules) => {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', source)(
    (id) => modules[id] ?? assert.fail(`unexpected import ${id}`),
    module,
    module.exports,
  )
  return module.exports
}
const shared = compile('../../../packages/shared/src/chat/threadRoutines.ts', {
  './deviceClock': { deviceClock: () => ({ locale: 'en-US', time: () => '09:00' }) },
})

/** The phone's questions with their alerts, and hosts that each know some routines. */
function setup(hosts) {
  const alerts = []
  const calls = []
  const store = {
    language: 'en',
    invoke: async (host, method, ...args) => {
      calls.push([host, method, ...args])
      return method === 'routines.ofThreads' ? { routines: hosts[host], reminders: 0 } : undefined
    },
  }
  const phone = compile('../src/components/threadRoutines.ts', {
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    '@ramu/shared/i18n': {
      translate: (_language, text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key])),
    },
    '@ramu/shared/chat/threadRoutines': shared,
    '../runtime/toast': { showError() {} },
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
  const press = async (label) => {
    alerts
      .pop()[2]
      .find((button) => button.text === label)
      .onPress()
    await settle()
  }
  return { ...phone, alerts, calls, latest: () => store, press, settle }
}
const routine = (name, taskId, extra = {}) => ({ id: name, name, taskId, nextRunAt: null, ...extra })

test('archiving threads on two hosts asks once, and Undo restores what was paused', async () => {
  const f = setup({ a: [routine('Brief', 'one')], b: [routine('Tests', 'two')] })
  const threads = [
    { computerId: 'a', taskId: 'one' },
    { computerId: 'a', taskId: 'plain' },
    { computerId: 'b', taskId: 'two' },
  ]
  const asked = f.confirmArchive(f.latest, threads)
  await f.settle()
  assert.equal(f.alerts.length, 1)
  assert.match(f.alerts[0][1], /Routines that pause: Brief, Tests\./)
  await f.press('Archive and pause')
  const archiving = await asked
  assert.deepEqual(f.calls.splice(0), [
    ['a', 'routines.ofThreads', ['one', 'plain']],
    ['b', 'routines.ofThreads', ['two']],
  ])
  for (const thread of threads) await archiving.archive(thread)
  await archiving.undo(threads[0])
  assert.deepEqual(f.calls, [
    ['a', 'tasks.archivePausing', 'one'],
    ['a', 'tasks.archive', 'plain', true],
    ['b', 'tasks.archivePausing', 'two'],
    ['a', 'tasks.undoArchive', 'one'],
  ])
})

test('Cancel, or dismissing the question, keeps the thread', async () => {
  const f = setup({ a: [routine('Brief', 'one')] })
  for (const leave of [() => f.press('Cancel'), () => f.alerts.pop()[3].onDismiss()]) {
    const asked = f.confirmArchive(f.latest, [{ computerId: 'a', taskId: 'one' }])
    await f.settle()
    await leave()
    assert.equal(await asked, null)
  }
})

test('unarchiving offers to resume, and Keep paused leaves the routines alone', async () => {
  const f = setup({ a: [routine('Brief', 'one', { pausedByArchive: true })] })
  const thread = [{ computerId: 'a', taskId: 'one' }]
  f.offerRoutines(f.latest, thread)
  await f.settle()
  await f.press('Keep paused')
  assert.equal(f.calls.length, 1)
  f.offerRoutines(f.latest, thread)
  await f.settle()
  await f.press('Resume')
  assert.deepEqual(f.calls.at(-1), ['a', 'routines.pause', 'Brief', false])
})

test('the Undo toast says when a routine reopens a done thread', async () => {
  const one = [{ computerId: 'a', taskId: 'one' }]
  const f = setup({ a: [routine('Brief', 'one', { nextRunAt: Date.now() + 60_000 })] })
  assert.match(await f.doneWords(f.latest, one), /^Marked done\. Reopens \w+day 09:00 for “Brief”$/)
  const quiet = setup({ a: [] })
  assert.equal(await quiet.doneWords(quiet.latest, one), 'Marked done')
})
