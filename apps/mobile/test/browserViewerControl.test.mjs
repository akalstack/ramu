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
function harness(tab, { dialog = null, status = 'running', answers = {}, drafts = {} } = {}) {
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
    drafts,
    isOnline: () => true,
    mayUse: () => true,
    retry() {},
    setDraft() {},
    invoke: async (_host, method, ...args) => {
      calls.push(method)
      if (method in answers) return answers[method](...args.slice(2))
      if (method === 'hostBrowser.list') return [{ ...state.tab }]
      if (method === 'hostBrowser.dialog') return dialog
      if (method === 'hostBrowser.open') {
        state.opened = args.slice(1)
        state.tab = { ...state.tab, id: 'new', url: args[1], generation: 1 }
        return { tab: { ...state.tab } }
      }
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
  const said = []
  const marks = []
  const jsx = { jsx: element, jsxs: element, Fragment: 'Fragment' }
  const bar = load('../src/components/ControlBar.tsx', {
    ...shared,
    react,
    'react/jsx-runtime': jsx,
    'react-native': named({ AccessibilityInfo: { announceForAccessibility: (text) => said.push(text) } }),
    '../theme': { font: numbers, space: numbers, radius: numbers, useTheme: () => ({ c: numbers }) },
  })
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
        state.show = options.show
        options.show({ mimeType: 'image/png', data: 'AA', width: 400, height: 300, page: state.page })
        options.ready(true)
        return () => {}
      },
    },
    '@ramu/shared/closedBrowserTabs': closedBrowserTabs,
    '@ramu/shared/i18n': {
      translate: (_language, text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]),
    },
    '../runtime/store': { useStore: () => store },
    '../runtime/browserViewerState': viewerState,
    '../theme': { font: numbers, space: numbers, radius: numbers, useTheme: () => ({ c: numbers }) },
    './ControlBar': bar,
    './TapMarks': { useTapMarks: () => ({ mark: (x, y) => marks.push([x, y]), marks: null }) },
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
      tree = BrowserViewer({ chat: { computerId: 'host', taskId: 'task', status }, onClose() {}, hostManaged: true })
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
    node: (type, title) =>
      nodes(tree).find((node) => node.type === type && (title === undefined || node.props.title === title)),
    button: (label) => nodes(tree).find((node) => node.props.label === label),
    /** Every control button on screen: the bar's own, and any other that would offer the same step. */
    controls: () => {
      const all = nodes(tree)
      const drawn = all
        .filter((node) => node.type === bar.ControlBar)
        .flatMap((node) => nodes(bar.ControlBar(node.props)))
      return [...all, ...drawn].filter((node) =>
        ['Take over', 'Let agent continue'].includes(node.props.title ?? node.props.label),
      )
    },
    bar: () => nodes(tree).find((node) => node.type === bar.ControlBar)?.props,
    /** What the bar draws, and what a screen reader hears of it. */
    status: () => {
      const props = nodes(tree).find((node) => node.type === bar.ControlBar)?.props
      const drawn = props ? nodes(bar.ControlBar(props)) : []
      return {
        heard: drawn.find((node) => node.props.accessibilityLiveRegion)?.props.accessibilityLabel,
        seen: drawn.filter((node) => node.props.numberOfLines).flatMap((node) => node.children),
      }
    },
    said,
    marks,
    /** Lets what waits for the viewer to settle run. */
    settled: async () => {
      for (const timer of timers.filter((entry) => entry.ms === 150 && !entry.done)) {
        timer.done = true
        timer.run()
      }
      await settle()
    },
    /** The phone's keyboard, as the viewer raises it. */
    keyboard: () => {
      const { handle, onFocusChange } = nodes(tree).find((node) => node.type === 'RemoteKeyboard').props
      const raised = []
      let open = false
      handle.current = {
        open: (kind) => (raised.push(kind), (open = true), onFocusChange(true)),
        close: () => (open = false),
        isOpen: () => open,
      }
      return raised
    },
    /** Where the page's picture is drawn. */
    frame: () => {
      const holds = (node) => node.type === 'View' && node.children.some((child) => child?.type === 'SmoothImage')
      return nodes(tree).find(holds).props.style
    },
    /** A tap during which something else happens before the finger is up. */
    tapWhile: async (x, y, meanwhile) => {
      const gesture = { dx: 0, dy: 0, numberActiveTouches: 1 }
      responder.onPanResponderGrant(at([x, y]), gesture)
      await meanwhile()
      responder.onPanResponderRelease(at([x, y]), gesture)
      await settle()
    },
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
    layoutPage: (height = 300) => {
      for (const node of nodes(tree)) node.props.onLayout?.({ nativeEvent: { layout: { width: 400, height } } })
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
  viewer.controls()[0].props.onPress()
  await viewer.draw()
  assert.equal(viewer.count('hostBrowser.release'), 1)
  assert.equal(viewer.count('hostBrowser.take'), 0)
  // Nobody uses the page now, so there is nothing to take over: a tap uses it.
  assert.deepEqual(viewer.controls(), [])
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
  assert.deepEqual(viewer.controls(), [])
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

test('one control, in the bar, with a page dialog open and a tap on a page the agent has', async () => {
  const viewer = harness(
    { controller: 'agent', generation: 1 },
    { dialog: { id: 'd', type: 'confirm', message: 'Leave this page?' } },
  )
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.tapPage()
  // Said once, and the bar stands out; no second notice or button.
  assert.deepEqual(viewer.said, ['Agent is using this page'])
  await viewer.draw()
  assert.equal(viewer.controls().length, 1)
  assert.equal(viewer.controls()[0].props.title, 'Take over')
  // A small button, as beside any words: its touch area reaches 44pt by its slop.
  assert.equal(viewer.controls()[0].props.size, 'sm')
  assert.ok(viewer.says('To answer it yourself, take over in the toolbar first.'))
  assert.equal(viewer.count('hostBrowser.take'), 0)
  assert.equal(viewer.count('hostBrowser.input'), 0)
})

test('the bar keeps its place through an agent’s turn, and is gone without one', async () => {
  const open = harness({ controller: 'none', free: true, generation: 1 })
  await open.draw()
  assert.equal(open.bar().turn, true)
  assert.equal(open.bar().bar.status, null)
  const held = harness({ controller: 'human', controlledHere: true, generation: 1 }, { status: 'idle' })
  await held.draw()
  assert.equal(held.bar().bar.status, null)
  assert.deepEqual(held.controls(), [])
})

test('a new tab is the start page, runs nothing, and opens its first address in place', async () => {
  const viewer = harness({ controller: 'agent', generation: 1 })
  await viewer.draw()
  assert.equal(viewer.node('BrowserStart'), undefined)
  viewer.node('SheetOption', 'New tab').props.onPress()
  await viewer.draw()
  const start = viewer.node('BrowserStart')
  assert.ok(start)
  assert.equal(viewer.node('TextInput').props.autoFocus, undefined)
  assert.equal(viewer.count('hostBrowser.open'), 0)
  start.props.onProfile('work')
  await viewer.draw()
  viewer.node('BrowserStart').props.onOpen('http://localhost:3000')
  await viewer.draw()
  assert.deepEqual(viewer.state.opened, ['http://localhost:3000', 'work'])
  assert.equal(viewer.count('hostBrowser.navigate'), 0)
  assert.equal(viewer.node('BrowserStart'), undefined)
})

test('the bar shows what the agent does, tells a screen reader who has the page, and the picture is outlined', async () => {
  const viewer = harness({ controller: 'agent', generation: 1, doing: { kind: 'press', name: 'Sign in' } })
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  assert.deepEqual(viewer.status(), { heard: 'Agent is using this page', seen: ['Agent is clicking Sign in'] })
  assert.ok(viewer.mounted('AgentOutline'))
  const free = harness({ controller: 'none', free: true, generation: 1 })
  await free.draw()
  free.layoutPage()
  await free.draw()
  assert.deepEqual(free.status(), { heard: undefined, seen: [] })
  assert.ok(!free.mounted('AgentOutline'))
})

const page = (layout, width, height) => ({ layout, width, height })
const picture = (of) => ({ mimeType: 'image/png', data: 'AA', width: of.width, height: of.height, page: of })
const fitted = { 'hostBrowser.fit': () => ({ fitted: true }) }

test('a tap is placed on the picture the finger came down on, even when another arrives meanwhile', async () => {
  const viewer = harness({ controller: 'human', controlledHere: true, generation: 1 }, { answers: fitted })
  await viewer.draw()
  viewer.layoutPage()
  viewer.state.show(picture(page(4, 400, 300)))
  await viewer.draw()
  await viewer.settled()
  await viewer.tapWhile(300, 75, async () => {
    viewer.state.show(picture(page(5, 400, 600)))
    await viewer.draw()
  })
  const { x, y, on, touch } = viewer.state.input
  assert.deepEqual([x, y, touch], [0.75, 0.25, true])
  assert.deepEqual({ ...on }, page(4, 400, 300))
  assert.deepEqual(viewer.marks, [[300, 75]])
})

test('a host that numbers no layouts gets no tap made on an older picture', async () => {
  const viewer = await shown({ controller: 'human', controlledHere: true, generation: 1 })
  await viewer.tapWhile(300, 75, async () => {
    viewer.state.show({ mimeType: 'image/png', data: 'AA', width: 400, height: 600 })
    await viewer.draw()
  })
  assert.equal(viewer.state.input, undefined)
})

test('a free page is laid out for the phone before its first tap, without taking it', async () => {
  const sizes = []
  const viewer = harness(
    { controller: 'none', free: true, generation: 1 },
    { answers: { 'hostBrowser.fit': (size) => (sizes.push({ ...size }), { fitted: true }) } },
  )
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.settled()
  assert.deepEqual(sizes, [{ width: 400, height: 300 }])
  assert.equal(viewer.count('hostBrowser.take'), 0)
  // Asked again with the click until the host reports the page as laid out: it lets a free page's size go at times.
  await viewer.tapPage()
  assert.deepEqual({ ...viewer.state.input.fit }, { width: 400, height: 300 })
})

test('a page the host would not lay out yet is laid out by the first tap itself', async () => {
  const viewer = harness(
    { controller: 'agent', free: true, generation: 1 },
    { answers: { 'hostBrowser.fit': () => ({ fitted: false }) } },
  )
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.settled()
  await viewer.tapPage()
  assert.deepEqual({ ...viewer.state.input.fit }, { width: 400, height: 300 })
})

test('Desktop layout sends a mouse click and never lays the page out', async () => {
  const viewer = harness(
    { controller: 'human', controlledHere: true, generation: 1 },
    { drafts: { 'pref-device:browserLayout': 'desktop' } },
  )
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.settled()
  await viewer.tapPage()
  assert.equal(viewer.count('hostBrowser.fit'), 0)
  assert.equal(viewer.state.input.touch, undefined)
  assert.equal(viewer.state.input.fit, undefined)
})

test('the keyboard rises with the tap on a field, and the host is not asked to move the page a second time', async () => {
  const viewer = harness(
    { controller: 'human', controlledHere: true, generation: 1 },
    { answers: { ...fitted, 'hostBrowser.probe': () => ({ editable: true, kind: 'email' }) } },
  )
  await viewer.draw()
  viewer.layoutPage()
  await viewer.draw()
  await viewer.settled()
  const raised = viewer.keyboard()
  await viewer.tapPage()
  assert.equal(raised[0], 'email')
  await viewer.draw()
  const asked = viewer.count('hostBrowser.focus')
  viewer.layoutPage(200)
  await viewer.draw()
  await viewer.settled()
  assert.equal(viewer.count('hostBrowser.fit'), 2)
  assert.equal(viewer.count('hostBrowser.focus'), asked)
  assert.equal(viewer.button('Fit screen'), undefined)
})

test('in Desktop layout the page goes once to where the host says the field is, not to where the finger was', async () => {
  const box = { x: 0.1, y: 0.8, width: 0.2, height: 0.05 }
  const viewer = harness(
    { controller: 'human', controlledHere: true, generation: 1 },
    {
      drafts: { 'pref-device:browserLayout': 'desktop' },
      answers: { 'hostBrowser.focus': () => ({ editable: true, kind: 'text', box }) },
    },
  )
  await viewer.draw()
  viewer.layoutPage()
  viewer.state.show(picture(page(1, 1200, 900)))
  await viewer.draw()
  viewer.keyboard()
  await viewer.tapPage(300, 50)
  await viewer.draw()
  // The keyboard is on its way: nothing moves until the viewer has its new size.
  assert.equal(viewer.button('Fit screen'), undefined)
  viewer.layoutPage(160)
  await viewer.draw()
  await viewer.settled()
  await viewer.draw()
  assert.ok(viewer.button('Fit screen'))
  const { left, top, width, height } = viewer.frame()
  const [x, y] = [left + 0.2 * width, top + 0.825 * height]
  assert.ok(x > 0 && x < 400 && y > 0 && y < 160, `the field is at ${x}, ${y}`)
})

test('a failed action’s message goes once a page loads, and Retry repeats that action', async () => {
  const moves = []
  const viewer = harness(
    { controller: 'human', controlledHere: true, generation: 1, loads: 1 },
    {
      answers: {
        'hostBrowser.history': (move) => {
          moves.push(move)
          throw new Error('Nothing answers at a.test:4399. Is the server running?')
        },
      },
    },
  )
  await viewer.draw()
  viewer.button('Back').props.onPress()
  await viewer.draw()
  assert.ok(viewer.says('Nothing answers at a.test:4399. Is the server running?'))
  viewer.node('Button', 'Retry').props.onPress()
  await viewer.draw()
  assert.deepEqual(moves, ['back', 'back'])
  assert.ok(viewer.node('Button', 'Retry'))
  viewer.state.tab = { ...viewer.state.tab, loads: 2 }
  await viewer.draw()
  assert.equal(viewer.node('Button', 'Retry'), undefined)
})
