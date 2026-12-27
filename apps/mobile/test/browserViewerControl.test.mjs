import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as browserBridge from '../../../packages/shared/src/browserBridge.ts'
import * as browserLinks from '../../../packages/shared/src/browserLinks.ts'
import * as browserViewerProblem from '../../../packages/shared/src/browserViewerProblem.ts'
import * as controlStatus from '../../../packages/shared/src/control/status.ts'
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
  const state = { inputs: [], tab: { id: 'tab', url: 'https://a.test/', paused: false, inputReady: true, ...tab } }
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
      if (method === 'hostBrowser.input') state.inputs.push((state.input = args[3]))
      if (method === 'hostBrowser.take')
        state.tab = { ...state.tab, controller: 'human', controlledHere: true, free: false, generation: 9 }
      if (method === 'hostBrowser.release')
        state.tab = { ...state.tab, controller: 'none', controlledHere: false, free: true, generation: 10 }
      return method === 'hostBrowser.take' || method === 'hostBrowser.release' ? { ...state.tab } : null
    },
  }
  const at = (...fingers) => {
    const touches = fingers.map(([x, y]) => ({ pageX: x, pageY: y + 80, locationX: x, locationY: y }))
    return { nativeEvent: { ...touches[0], touches } }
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
    '@ramu/shared/control/status': controlStatus,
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
    './TapMarks': { useTapMarks: () => ({ mark() {}, marks: null }) },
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
    button: (label) => nodes(tree).find((node) => node.props.label === label),
    control: () => nodes(tree).find((node) => ['Take over', 'Let the agent continue'].includes(node.props.label)),
    /** A short touch on the page area. */
    tapPage: async (x = 100, y = 100) => {
      const event = at([x, y])
      const gesture = { dx: 0, dy: 0, numberActiveTouches: 1 }
      if (!responder.onStartShouldSetPanResponder(event, gesture)) return
      responder.onPanResponderGrant(event, gesture)
      responder.onPanResponderRelease(event, gesture)
      await settle()
    },
    /** One finger moved across the page area. */
    dragPage: async (from, dx, dy) => {
      const gesture = { dx: 0, dy: 0, numberActiveTouches: 1 }
      responder.onPanResponderGrant(at(from), gesture)
      const moved = { dx, dy, numberActiveTouches: 1 }
      responder.onPanResponderMove(at([from[0] + dx, from[1] + dy]), moved)
      responder.onPanResponderRelease(at([from[0] + dx, from[1] + dy]), moved)
      await settle()
    },
    /** Two fingers spread around the middle of the page area. */
    pinchPage: async (spread) => {
      const fingers = (half) => at([200 - half, 150], [200 + half, 150])
      const gesture = { dx: 20, dy: 0, numberActiveTouches: 2 }
      responder.onPanResponderGrant(at([150, 150]), { dx: 0, dy: 0, numberActiveTouches: 1 })
      responder.onPanResponderMove(fingers(50), gesture)
      responder.onPanResponderMove(fingers(50 * spread), gesture)
      responder.onPanResponderRelease(fingers(50 * spread), gesture)
      await settle()
    },
    mounted: (type) => nodes(tree).some((node) => node.type === type),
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
  // Nobody uses the page now, so there is nothing to take over: a tap uses it.
  assert.equal(viewer.control(), undefined)
})

test('a tap on a free page is sent to the host, which decides whether it takes the tab', async () => {
  const viewer = harness({ controller: 'none', free: true, generation: 1 })
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.tapPage()
  assert.equal(viewer.state.input?.kind, 'click')
})

test('a tap that arrives just after the person handed the page back takes nothing', async () => {
  const viewer = harness({ controller: 'none', released: true, generation: 1 })
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.tapPage()
  await viewer.draw()
  assert.equal(viewer.state.input, undefined)
  assert.equal(viewer.count('hostBrowser.take'), 0)
  assert.equal(viewer.control(), undefined)
})

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.005, `${actual} is not ${expected}`)

async function shown(tab) {
  const viewer = harness(tab)
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  return viewer
}

test('two fingers zoom the picture without control and send the website nothing', async () => {
  const viewer = await shown({ controller: 'agent', generation: 1 })
  await viewer.pinchPage(2)
  await viewer.draw()
  assert.deepEqual(viewer.state.inputs, [])
  assert.equal(viewer.count('hostBrowser.take'), 0)
  assert.ok(viewer.mounted('ControlPill'))
  assert.ok(viewer.button('Fit screen'))
})

test('a tap on a zoomed page lands on the point under the finger, and Fit screen undoes the zoom', async () => {
  const viewer = await shown({ controller: 'human', controlledHere: true, generation: 1 })
  await viewer.pinchPage(2)
  await viewer.draw()
  await viewer.tapPage(100, 100)
  // Twice the size around the middle: the page starts 200 left of and 150 above the area.
  close(viewer.state.input.x, 300 / 800)
  close(viewer.state.input.y, 250 / 600)
  viewer.button('Fit screen').props.onPress()
  await viewer.draw()
  await viewer.tapPage(100, 100)
  close(viewer.state.input.x, 0.25)
  close(viewer.state.input.y, 1 / 3)
})

test('one finger moves a zoomed page first and scrolls the website with what is left', async () => {
  const viewer = await shown({ controller: 'human', controlledHere: true, generation: 1 })
  await viewer.pinchPage(2)
  await viewer.draw()
  await viewer.dragPage([100, 100], 120, 0)
  assert.deepEqual(viewer.state.inputs, [])
  await viewer.draw()
  // 80 points of picture remain to the left edge; the other 40 scroll the page, in its own pixels.
  await viewer.dragPage([100, 100], 120, 0)
  assert.equal(viewer.state.input.kind, 'scroll')
  assert.equal(viewer.state.input.x, -20)
})

test('the keyboard can rise on the first tap of a free page', async () => {
  const viewer = await shown({ controller: 'none', free: true, generation: 1 })
  assert.ok(viewer.mounted('RemoteKeyboard'))
})
