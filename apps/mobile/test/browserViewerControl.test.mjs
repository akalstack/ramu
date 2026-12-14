import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as browserBridge from '../../../packages/shared/src/browserBridge.ts'
import * as browserLinks from '../../../packages/shared/src/browserLinks.ts'
import * as browserViewerProblem from '../../../packages/shared/src/browserViewerProblem.ts'
import * as closedBrowserTabs from '../../../packages/shared/src/closedBrowserTabs.ts'

const settle = () => new Promise((resolve) => setImmediate(resolve))
const nodes = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(nodes)
      : [node, ...(node.children ?? []).flatMap(nodes)]

/** The viewer over one host tab, with hooks that keep their values between draws. */
function harness(tab) {
  const slots = []
  let cursor = 0
  let effects = []
  const calls = []
  const state = { tab: { id: 'tab', url: 'https://a.test/', paused: false, inputReady: true, ...tab } }
  let responder
  let timers = []
  const store = {
    language: 'en',
    computers: [{ id: 'host', access: 'owner', address: 'http://host.test' }],
    drafts: {},
    isOnline: () => true,
    mayUse: () => true,
    retry() {},
    setDraft() {},
    invoke: async (_host, method, ...args) => {
      calls.push(method)
      if (method === 'hostBrowser.list') return [{ ...state.tab }]
      if (method === 'hostBrowser.input') state.input = args[3]
      if (method === 'hostBrowser.take')
        state.tab = { ...state.tab, controller: 'human', controlledHere: true, free: false, generation: 9 }
      if (method === 'hostBrowser.release')
        state.tab = { ...state.tab, controller: 'none', controlledHere: false, free: true, generation: 10 }
      return method === 'hostBrowser.take' || method === 'hostBrowser.release' ? { ...state.tab } : null
    },
  }
  const same = (a, b) => a?.length === b?.length && a?.every((value, index) => Object.is(value, b[index]))
  const slot = (make) => (slots[cursor++] ??= make())
  const react = {
    useState: (initial) => {
      const held = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      return [held.value, (next) => (held.value = typeof next === 'function' ? next(held.value) : next)]
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useCallback: (run, deps) => {
      const held = slot(() => ({}))
      if (!same(held.deps, deps)) Object.assign(held, { deps, run })
      return held.run
    },
    useEffect: (effect, deps) => {
      const held = slot(() => ({}))
      if (held.deps && same(held.deps, deps)) return
      held.deps = deps ?? null
      effects.push(() => {
        held.cleanup?.()
        held.cleanup = effect()
      })
    },
  }
  const numbers = new Proxy({}, { get: () => 8 })
  const named = (given = {}) => new Proxy(given, { get: (target, name) => (name in target ? target[name] : name) })
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const load = (path, mocks) => {
    const module = { exports: {} }
    runInNewContext(
      ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      }).outputText,
      {
        module,
        exports: module.exports,
        URL,
        setTimeout: (run, ms) => timers.push({ run, ms }),
        clearTimeout: (id) => id && timers[id - 1] && (timers[id - 1].done = true),
        require: (id) => mocks[id] ?? named(),
      },
    )
    return module.exports
  }
  const shared = {
    '@ramu/shared/browserBridge': browserBridge,
    '@ramu/shared/browserViewerProblem': browserViewerProblem,
  }
  const browserLiveViewer = load('../../../packages/shared/src/browserLiveViewer.ts', {})
  const viewerState = load('../src/runtime/browserViewerState.ts', shared)
  const { BrowserViewer } = load('../src/components/BrowserViewer.tsx', {
    ...shared,
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': named({
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      PanResponder: { create: (handlers) => ((responder = handlers), { panHandlers: {} }) },
      Platform: { OS: 'ios' },
      StyleSheet: { hairlineWidth: 1 },
    }),
    'react-native-safe-area-context': { useSafeAreaInsets: () => numbers },
    '@ramu/shared/browserLinks': browserLinks,
    '@ramu/shared/browserLiveViewer': {
      ...browserLiveViewer,
      watchBrowserFrames: (options) => {
        options.show({ mimeType: 'image/png', data: 'AA', width: 400, height: 300 })
        options.ready(true)
        return () => {}
      },
    },
    '@ramu/shared/closedBrowserTabs': closedBrowserTabs,
    '@ramu/shared/i18n': { translate: (_language, text) => text },
    '../runtime/store': { useStore: () => store },
    '../runtime/browserViewerState': viewerState,
    '../theme': { font: numbers, space: numbers, radius: numbers, useTheme: () => ({ c: numbers }) },
    './ViewerChrome': named({ useViewerMenu: () => ({ anchor: null, open() {} }) }),
  })
  let tree
  const draw = async () => {
    for (let round = 0; round < 4; round++) {
      // The viewer's next read of the tabs.
      for (const timer of timers.filter((entry) => entry.ms === 750 && !entry.done)) {
        timer.done = true
        timer.run()
      }
      await settle()
      cursor = 0
      tree = BrowserViewer({ chat: { computerId: 'host', taskId: 'task' }, onClose() {}, hostManaged: true })
      for (const effect of effects.splice(0)) effect()
      await settle()
    }
  }
  return {
    state,
    calls,
    draw,
    count: (method) => calls.filter((entry) => entry === method).length,
    says: (text) => nodes(tree).some((node) => node.children?.includes(text)),
    control: () => nodes(tree).find((node) => ['Take over', 'Let the agent continue'].includes(node.props.label)),
    /** A short touch in the middle of the page picture. */
    tapPage: async () => {
      const event = { nativeEvent: { locationX: 100, locationY: 100 } }
      const gesture = { dx: 0, dy: 0 }
      if (!responder.onStartShouldSetPanResponder(event, gesture)) return
      responder.onPanResponderGrant(event, gesture)
      responder.onPanResponderRelease(event, gesture)
      await settle()
    },
    layoutPage: () => {
      for (const node of nodes(tree)) node.props.onLayout?.({ nativeEvent: { layout: { width: 400, height: 300 } } })
    },
  }
}

test('opening the viewer on a free tab takes nothing until the person acts', async () => {
  const viewer = harness({ controller: 'none', free: true, generation: 1 })
  await viewer.draw()
  assert.equal(viewer.count('hostBrowser.take'), 0)
})

test('releasing control stays released while the viewer stays open', async () => {
  const viewer = harness({ controller: 'human', controlledHere: true, generation: 1 })
  await viewer.draw()
  viewer.control().props.onPress()
  await viewer.draw()
  assert.equal(viewer.count('hostBrowser.release'), 1)
  assert.equal(viewer.count('hostBrowser.take'), 0)
  assert.equal(viewer.control().props.label, 'Take over')
})

test('a tap on a free page is sent to the host, which decides whether it takes the tab', async () => {
  const viewer = harness({ controller: 'none', free: true, generation: 1 })
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.tapPage()
  assert.equal(viewer.state.input?.kind, 'click')
})

test('a tap on a page the person handed back says why and takes nothing', async () => {
  const viewer = harness({ controller: 'none', released: true, generation: 1 })
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.tapPage()
  await viewer.draw()
  assert.equal(viewer.state.input, undefined)
  assert.equal(viewer.count('hostBrowser.take'), 0)
  assert.ok(viewer.says('You handed this page back. Take over to use it yourself.'))
})
