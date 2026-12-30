import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as backgroundCommands from '../../../packages/shared/src/chat/backgroundCommands.ts'
import * as commandRead from '../../../packages/shared/src/chat/commandRead.ts'
import * as toolLog from '../../../packages/shared/src/chat/toolLog.ts'
import * as presentation from '../../../packages/shared/src/chat/helperPresentation.ts'

/** The sheet and its output reading over one host, with hooks that keep their values between draws. */
function harness({ task, answer, access = 'owner', terminal }) {
  const slots = []
  let cursor = 0
  let effects = []
  const timers = []
  const listeners = []
  const alerts = []
  const calls = []
  const AppState = {
    currentState: 'active',
    addEventListener: (_event, listener) => {
      listeners.push(listener)
      return { remove: () => listeners.splice(listeners.indexOf(listener), 1) }
    },
  }
  const state = { online: true, task, access, answer }
  const call = {
    kind: 'tool-use',
    toolUseId: 't1',
    name: 'Bash',
    summary: 'x',
    input: '{"command":"cd app\\npnpm test","run_in_background":true}',
  }
  const store = {
    language: 'en',
    get computers() {
      return [{ id: 'host', status: 'online', access: state.access }]
    },
    isOnline: () => state.online,
    eventsOf: () => [call],
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] === 'agent.commandOutput' || args[1] === 'term.background.inspect') return state.answer()
    },
  }
  const same = (a, b) => a?.length === b?.length && a?.every((value, index) => Object.is(value, b[index]))
  const react = {
    useState: (initial) => {
      const slot = (slots[cursor++] ??= { value: initial })
      return [slot.value, (next) => (slot.value = typeof next === 'function' ? next(slot.value) : next)]
    },
    useMemo: (make) => make(),
    useEffect: (effect, deps) => {
      const index = cursor++
      if (slots[index] && same(slots[index].deps, deps)) return
      slots[index]?.cleanup?.()
      const slot = (slots[index] = { deps })
      effects.push(() => (slot.cleanup = effect()))
    },
  }
  const numbers = new Proxy({}, { get: () => 8 })
  const named = (given = {}) => new Proxy(given, { get: (target, name) => (name in target ? target[name] : name) })
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const latest = () => store
  const commands = { liveCommand: ({ state }) => state === 'running' || state === 'stopping' }
  const load = (path, mocks) => {
    const module = { exports: {} }
    runInNewContext(
      ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      }).outputText,
      {
        module,
        exports: module.exports,
        setTimeout: (run, ms) => timers.push({ run, ms }),
        clearTimeout: (id) => id && (timers[id - 1].cancelled = true),
        require: (id) =>
          ({
            react,
            'react/jsx-runtime': { jsx: element, jsxs: element },
            'react-native': named({ AppState, Alert: { alert: (...args) => alerts.push(args) } }),
            '@ramu/shared/chat/backgroundCommands': backgroundCommands,
            '@ramu/shared/chat/commandRead': commandRead,
            '../runtime/openFile': { useOpenTerminalLink: () => () => {} },
            '@ramu/shared/chat/toolLog': toolLog,
            '@ramu/shared/chat/helperPresentation': presentation,
            '@ramu/shared/chat/agentTasks': { latestTasks: () => (state.task ? [state.task] : []) },
            '../i18n': { useSay: () => (text) => text },
            '../theme': { font: numbers, space: numbers },
            './useThreadCommands': commands,
            '../runtime/useThreadCommands': commands,
            './store': { useLatestStore: () => latest },
            '../runtime/store': { useStore: () => store },
            '../runtime/viewerAccess': { canWriteHost: (host) => host?.access !== 'viewer' },
            './Helpers': { HelperTime: 'HelperTime' },
            './ToolLog': { LogBody: 'LogBody', LogAction: 'LogAction' },
            './ui': named(),
            ...mocks,
          })[id],
      },
    )
    return module.exports
  }
  const { CommandSheet } = load('../src/components/CommandSheet.tsx', {
    '../runtime/useCommandOutput': load('../src/runtime/useCommandOutput.ts', {}),
    '../runtime/useEarlierRead': { useEarlierRead: () => {} },
  })
  let open = true
  const render = () => {
    cursor = 0
    const tree = CommandSheet({
      command: { id: 'b1', name: 'Run the tests', ...(terminal ? { terminal } : {}) },
      open,
      onClose() {},
      chat: { computerId: 'host', taskId: 'task', sessionId: 's', items: [] },
    })
    for (const effect of effects.splice(0)) effect()
    return { sheet: tree, log: tree.children[0] }
  }
  const waiting = () => timers.filter((timer) => !timer.cancelled && !timer.done)
  return {
    state,
    calls,
    alerts,
    AppState,
    render,
    waiting,
    reads: () => calls.filter(([, method]) => method === 'agent.commandOutput').length,
    setOpen: (value) => (open = value),
    foreground: (value) => {
      AppState.currentState = value
      for (const listener of [...listeners]) listener(value)
    },
    tick: async () => {
      for (const timer of waiting()) {
        timer.done = true
        timer.run()
      }
      await settle()
    },
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve))
const running = {
  agentId: 'b1',
  toolUseId: 't1',
  taskType: 'local_bash',
  name: 'Run the tests',
  status: 'running',
  background: true,
  canStop: true,
}
const words = (node) =>
  !node || typeof node !== 'object'
    ? typeof node === 'string'
      ? [node]
      : []
    : [...(node.children ?? []), node.props?.label, node.props?.title].flatMap(words)

test('a running command shows the command, its state and its output as it prints, by ids alone', async () => {
  let output = 'one\n'
  const view = harness({ task: running, answer: () => ({ output, truncated: false }) })
  assert.ok(words(view.render().log.props.notice).includes('Loading output…'))
  await settle()
  let { sheet, log } = view.render()
  assert.deepEqual(Array.from(view.calls[0]), ['host', 'agent.commandOutput', 's', 'b1'])
  assert.equal(sheet.props.title, 'Run the tests')
  assert.equal(log.props.input, 'cd app\npnpm test\n\nrun_in_background: true')
  assert.equal(log.props.output, 'one\n')
  assert.equal(log.props.follow, true)
  assert.equal(log.props.notice, null)
  assert.ok(words(log.props.header).includes('Running'))
  output = 'one\ntwo\n'
  assert.deepEqual(
    view.waiting().map((timer) => timer.ms),
    [2000],
  )
  await view.tick()
  assert.equal(view.render().log.props.output, 'one\ntwo\n')
})

test('it reads once more when the command ends, then stops, and keeps the output on screen', async () => {
  let output = 'one\n'
  const view = harness({ task: running, answer: () => ({ output, truncated: false }) })
  view.render()
  await settle()
  output = 'one\ndone\n'
  view.state.task = { ...running, status: 'completed', canStop: false }
  view.render()
  await settle()
  const { log } = view.render()
  assert.equal(log.props.output, 'one\ndone\n')
  assert.equal(log.props.follow, false)
  assert.equal(log.children[0], null)
  assert.ok(words(log.props.header).includes('Completed'))
  assert.equal(view.waiting().length, 0)
})

test('nothing is read while it is closed or the app is in the background', async () => {
  const view = harness({ task: running, answer: () => ({ output: 'one', truncated: false }) })
  view.setOpen(false)
  view.render()
  await settle()
  assert.equal(view.reads(), 0)
  view.setOpen(true)
  view.render()
  await settle()
  assert.equal(view.reads(), 1)
  view.foreground('background')
  assert.equal(view.waiting().length, 0)
  view.foreground('active')
  await settle()
  assert.equal(view.reads(), 2)
  view.setOpen(false)
  view.render()
  assert.equal(view.waiting().length, 0)
})

test('a failed read, a missing output and a lost connection each say so, never an empty screen', async () => {
  let fail = true
  const flaky = harness({
    task: { ...running, status: 'completed' },
    answer: () => {
      if (fail) throw new Error('Timed out')
      return { output: 'done', truncated: true }
    },
  })
  flaky.render()
  await settle()
  const { log } = flaky.render()
  assert.ok(words(log.props.notice).includes('The output could not be loaded.'))
  fail = false
  log.props.notice.children.find((child) => child?.type === 'LogAction').props.onPress()
  flaky.render()
  await settle()
  assert.equal(flaky.render().log.props.output, 'done')
  assert.ok(words(flaky.render().log.props.notice).some((word) => word.includes('Earlier output is left out')))
  flaky.state.online = false
  assert.ok(words(flaky.render().log.props.notice).includes('Reconnect to see the latest output.'))
  assert.equal(flaky.render().log.props.output, 'done')

  const gone = harness({ task: { ...running, status: 'completed' }, answer: () => null })
  gone.render()
  await settle()
  assert.ok(words(gone.render().log.props.notice).some((word) => word.includes('not on the host any more')))
})

test('Stop asks first, stops only this command, and is not offered to a view-only device', async () => {
  const view = harness({ task: running, answer: () => ({ output: '', truncated: false }) })
  const { log } = view.render()
  log.children[0].props.onPress()
  assert.equal(
    view.calls.some(([, method]) => method === 'agent.stopTask'),
    false,
  )
  view.alerts[0][2].find((button) => button.style === 'destructive').onPress()
  await settle()
  assert.deepEqual(Array.from(view.calls.find(([, method]) => method === 'agent.stopTask')), [
    'host',
    'agent.stopTask',
    's',
    'b1',
  ])
  view.state.access = 'viewer'
  assert.equal(view.render().log.children[0], null)
})

test('a command Ramu runs keeps its output and how it ended once it leaves the Running chip', async () => {
  const info = { id: 'b1', taskId: 'task', command: 'pnpm dev', cursor: 3, output: 'one' }
  const view = harness({ terminal: true, answer: () => ({ ...info, state: 'running' }) })
  view.render()
  await settle()
  assert.equal(view.render().log.props.follow, true)
  assert.deepEqual(Array.from(view.calls[0]), ['host', 'term.background.inspect', 'task', 'b1'])

  view.state.answer = () => ({ ...info, state: 'failed', cursor: 900, output: 'one\ntwo' })
  await view.tick()
  const { log } = view.render()
  assert.equal(log.props.output, 'one\ntwo')
  assert.equal(log.props.follow, false)
  assert.ok(words(log.props.header).includes('Failed'))
  assert.ok(words(log.props.notice).some((word) => word.includes('Earlier output is left out')))
  assert.equal(view.waiting().length, 0, 'nothing is read again once it ended')
})
