import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as review from '@ramu/shared/workspace/repositoryRemoval'
import { lacksMethod } from '../src/runtime/renameDraft.ts'

const { outputText } = ts.transpileModule(
  readFileSync(new URL('../src/components/confirmDisconnect.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
)
/** The confirmation with every alert answered by the button `answers` names, in turn. */
function load(...answers) {
  const alerts = []
  const mocks = {
    'react-native': {
      Alert: {
        alert: (title, message, buttons) => {
          alerts.push({ title, message, buttons: buttons.map((button) => button.text) })
          const chosen = answers.shift()
          buttons.find((button) => button.text === chosen).onPress()
        },
      },
    },
    '@ramu/shared/workspace/repositoryRemoval': review,
    '../runtime/renameDraft': { lacksMethod },
  }
  const module = { exports: {} }
  runInNewContext(outputText, { module, exports: module.exports, require: (id) => mocks[id] })
  return { alerts, ...module.exports }
}
const say = (text, values = {}) => text.replace('{0}', values[0] ?? '{0}')
const use = (id, hold = null) => ({
  id,
  name: id,
  threads: [{ id: `t-${id}`, title: `Thread ${id}` }],
  branch: `ramu/${id}`,
  hold,
})

test('a repository nothing uses is disconnected without asking', async () => {
  const f = load()
  assert.equal(
    (
      await f.confirmDisconnect(
        async () => [],
        say,
        'backend',
        () => {},
      )
    ).length,
    0,
  )
  assert.equal(f.alerts.length, 0)
})

test('the threads are named, and agreeing returns exactly the copies shown', async () => {
  const f = load('Disconnect')
  const detach = await f.confirmDisconnect(
    async () => [use('a'), use('b')],
    say,
    'backend',
    () => {},
  )
  assert.deepEqual([...detach], ['a', 'b'])
  assert.match(f.alerts[0].title, /backend/)
  assert.match(f.alerts[0].message, /Thread a: Branch ramu\/a stays/)
})

test('a held thread offers itself and another look, never the removal', async () => {
  const reads = [[use('a'), use('b', 'changes')], [use('a')]]
  const f = load('Check again', 'Cancel')
  assert.equal(
    await f.confirmDisconnect(
      async () => reads.shift(),
      say,
      'backend',
      () => {},
    ),
    null,
  )
  assert.deepEqual([...f.alerts[0].buttons], ['Cancel', 'Open thread', 'Check again'])
  assert.deepEqual([...f.alerts[1].buttons], ['Cancel', 'Disconnect'])

  const opened = []
  const g = load('Open thread')
  await g.confirmDisconnect(
    async () => [use('a'), use('b', 'working')],
    say,
    'backend',
    (id) => opened.push(id),
  )
  assert.deepEqual(opened, ['t-b'])
})

test('a host too old to review answers with nothing to show; other failures are passed on', async () => {
  const { readRepositoryUses } = load()
  const old = () => Promise.reject(new Error('Unknown method repos.removalReview'))
  assert.equal((await readRepositoryUses(old, 'mini', 'r1')).length, 0)
  await assert.rejects(
    readRepositoryUses(() => Promise.reject(new Error('Timed out')), 'mini', 'r1'),
    /Timed out/,
  )
})
