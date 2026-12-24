import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'

// Runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { transcript } = await import('../src/runtime/transcript.ts')
const { updateThreadMetadata } = await import('../src/runtime/transcriptChanges.ts')
const changeCards = await import('../src/runtime/changeCards.ts')
const learningLines = await import('../src/runtime/learningLines.ts')
const toolCallRows = await import('../src/runtime/toolCallRows.ts')
const turns = await import('../src/runtime/turns.ts')
const eventRows = await import('../src/runtime/eventRows.ts')

// Sending from the phone while the agent is idle, one frame at a time. The host says the thread is running before the
// phone has the sent message's row, and nothing already on screen may leave or unfold in between.

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/runtime/threadRows.ts', import.meta.url), 'utf8')
const loaded = { exports: {} }
const deps = {
  './eventRows': eventRows,
  './changeCards': changeCards,
  './learningLines': learningLines,
  './toolCallRows': toolCallRows,
}
vm.runInNewContext(
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
    .outputText,
  { exports: loaded.exports, require: (name) => deps[name] ?? (name === './turns' ? turns : require(name)) },
)
const { threadRows } = loaded.exports

const step = (at) => [
  { kind: 'tool-use', toolUseId: `t${at}`, name: 'Bash', title: 'run', summary: 't', toolKind: 'execute', at },
  { kind: 'tool-result', toolUseId: `t${at}`, summary: 'ok', isError: false, at: at + 10 },
]
const asked = [{ kind: 'user', text: 'ask', at: 1_000 }, ...step(1_010), { kind: 'text', text: 'answer', at: 1_100 }]
const finished = [...asked, { kind: 'result', isError: false, text: '', costUsd: null, at: 1_200 }]
const stopped = [...asked, { kind: 'state', state: 'stopped', at: 1_200 }]
const next = { kind: 'user', text: 'next', messageId: 'out-1', at: 30_000 }
const file = { id: 'f', repoId: 'p', path: 'a.ts', addedLines: 1, removedLines: 0, binary: false }
const review = { id: 'r', sessionId: 's', taskId: 't', state: 'ready', startSeq: 0, endSeq: 3, files: [file] }

const items = (events) =>
  transcript(events).map((item, index) => (item.kind === 'user' ? { ...item, seq: index ? 10 : 1 } : item))
const draw = (chat, nextSent) =>
  [...threadRows(chat, nextSent, [review], [], 'shown', (text) => text)].map((row) => row.kind)
const busy = (chat) => updateThreadMetadata(chat, { kind: 'state', state: 'running' })

for (const [name, history, state] of [
  ['finished', finished, 'idle'],
  ['stopped', stopped, 'stopped'],
])
  test(`a ${name} turn and its Changes card stay as they are while a sent message is on its way`, () => {
    const idle = { items: items(history), status: 'ready-for-review', executionState: state, sessionId: 's' }
    const before = draw(idle, false)
    assert.ok(before.includes('changes') && !before.includes('tool'), before.join(' '))
    assert.deepEqual(draw(idle, true), before)
    assert.deepEqual(draw(busy(idle), true), before)
    const echoed = draw({ ...busy(idle), items: items([...history, next]) }, false)
    assert.deepEqual(echoed, [...before, 'user', 'summary'])
  })

test('work the agent carries on by itself stays open while a queued message is on its way', () => {
  const carried = [...finished, ...step(2_000)]
  const chat = { items: items(carried), status: 'running', executionState: 'running', sessionId: 's' }
  assert.deepEqual(draw(chat, true), draw(chat, false))
})
