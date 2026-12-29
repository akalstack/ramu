// A button in a sheet must not open a screen, another sheet or a picker until iOS has let the sheet go: it shows nothing
// then, or an invisible layer that takes every touch until the app is restarted.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { actionPlaceStep, stepLeavesSheet } from '../src/runtime/actionPlace.ts'

const clock = () => {
  let now = 0
  const timers = new Map()
  let next = 0
  return {
    setTimeout: (run, ms = 0) => (timers.set(++next, { run, at: now + ms }), next),
    clearTimeout: (id) => void timers.delete(id),
    tick(ms) {
      const until = now + ms
      for (;;) {
        const [id, due] = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0] ?? []
        if (!due) break
        timers.delete(id)
        now = due.at
        due.run()
      }
      now = until
    },
  }
}
const load = (path, time, mocks = {}) => {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      setTimeout: time.setTimeout,
      clearTimeout: time.clearTimeout,
      requestAnimationFrame: (run) => time.setTimeout(run, 16),
      cancelAnimationFrame: time.clearTimeout,
      require: (id) => mocks[id] ?? new Proxy({}, { get: (_, name) => name }),
    },
  )
  return module.exports
}

/** One component drawn by hand: state and refs keep their values, effects run after each draw. */
function mount(time, path, name, mocks) {
  const slots = []
  let cursor = 0
  let effects = []
  const slot = (make) => (slots[cursor++] ??= make())
  const same = (a, b) => a?.length === b?.length && a?.every((value, index) => Object.is(value, b[index]))
  const react = {
    createContext: (value) => ({ value }),
    useContext: (context) => context.value,
    useState: (initial) => {
      const held = slot(() => ({ value: initial }))
      return [held.value, (next) => (held.value = next)]
    },
    useRef: (initial) => slot(() => ({ current: initial })),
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
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const presentation = load('../src/runtime/presentation.ts', time)
  const exports = load(path, time, {
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    '../runtime/presentation': presentation,
    '../runtime/usePresentation': load('../src/runtime/usePresentation.ts', time, {
      react,
      'react-native': { Platform: { OS: 'ios' } },
      './presentation': presentation,
    }),
    ...mocks,
  })
  return {
    presentation,
    exports,
    draw(props) {
      cursor = 0
      effects = []
      const tree = exports[name](props)
      this.flush()
      return tree
    },
    /** Effects of anything else drawn by hand since the last draw. */
    flush() {
      for (const effect of effects.splice(0)) effect()
    },
  }
}
const find = (node, type) =>
  !node || typeof node !== 'object'
    ? undefined
    : node.type === type
      ? node
      : (node.children ?? []).map((child) => find(child, type)).find(Boolean)

const button = (time, place, { viewerHere = true } = {}) => {
  const opened = []
  const alerts = []
  const visits = []
  const view = mount(time, '../src/components/ActionPlaceButton.tsx', 'ActionPlaceButton', {
    '../runtime/actionPlace': { actionPlaceStep, stepLeavesSheet },
    '../runtime/settingsModel': { settingsRouteFor: () => ({ kind: 'section' }) },
    'react-native': { Alert: { alert: (text) => alerts.push(text) }, Linking: {}, View: 'View' },
    'expo-router': { useRouter: () => ({ push: (to) => opened.push(to), navigate: (to) => opened.push(to) }) },
    '../i18n': { useSay: () => (text) => text },
    '../runtime/store': { useStore: () => ({}) },
    '../runtime/hostSettingsLink': { hostSettingsLink: (_store, host, section) => ({ host, section }) },
    './ui': { Button: 'Button', T: 'T', tap() {} },
  })
  if (viewerHere) view.exports.OpenThreadViewer.value = (viewer, tabId) => opened.push({ viewer, tabId })
  const press = (props, leave) => {
    view.exports.LeaveSheet.value = leave
    find(view.draw({ onOpened: () => visits.push(props.place.kind), ...props }), 'Button').props.onPress()
  }
  return { view, opened, alerts, visits, press }
}

for (const place of [
  { kind: 'browser', tabId: 'tab-7', label: 'Open sign-in' },
  { kind: 'computer', label: 'Open' },
  { kind: 'device', label: 'Open' },
  { kind: 'settings', section: 'git', label: 'Open' },
])
  test(`${place.kind}: a button in a sheet opens only once the sheet has really gone`, () => {
    const time = clock()
    const { view, opened, press } = button(time, place)
    const sheet = view.presentation.presentSurface('sheet')
    let closed = false
    const onLeave = () => {
      closed = true
      sheet.closing(1500)
    }
    press({ place }, onLeave)
    assert.equal(closed, true)
    // Longer than the old fixed wait, with the sheet still on screen.
    time.tick(1000)
    assert.equal(opened.length, 0)
    sheet.dismissed()
    time.tick(1)
    assert.equal(opened.length, 1)
  })

test('a Settings place opens for the host of the thread that asks', () => {
  const place = { kind: 'settings', section: 'git', label: 'Open' }
  const { opened, press } = button(clock(), place)
  press({ place, computerId: 'server' })
  assert.deepEqual(opened, [{ host: 'server', section: 'git' }])
})

test('a press still opens when the system never reports the sheet gone', () => {
  const time = clock()
  const place = { kind: 'browser', label: 'Open' }
  const { view, opened, press } = button(time, place)
  const sheet = view.presentation.presentSurface('sheet')
  press({ place }, () => sheet.closing(10_000))
  time.tick(3000)
  assert.equal(opened.length, 1)
})

test('a press that cannot open anything says why where it can be seen over a sheet', () => {
  const place = { kind: 'browser', label: 'Open' }
  const { alerts, visits, press } = button(clock(), place, { viewerHere: false })
  press({ place }, () => assert.fail('the sheet stays'))
  assert.deepEqual(alerts, ['Open this thread to continue.'])
  // Nobody went anywhere, so going there is still the next step.
  assert.deepEqual(visits, [])
})

test('a viewer asked for while a sheet is leaving is not presented until it has gone', () => {
  const time = clock()
  const view = mount(time, '../src/components/ViewerChrome.tsx', 'ViewerScreen', {
    'react-native': { Modal: 'Modal', Platform: { OS: 'ios' }, StyleSheet: {} },
    '../theme': { useTheme: () => ({ c: {} }) },
  })
  const sheet = view.presentation.presentSurface('sheet')
  const props = { open: true, onClose() {}, children: null }
  view.draw(props)
  sheet.closing(1500)
  time.tick(500)
  assert.equal(find(view.draw(props), 'Modal').props.visible, false)
  sheet.dismissed()
  time.tick(1)
  assert.equal(find(view.draw(props), 'Modal').props.visible, true)
})

test('a sheet that stays open does not hold up what opens from the one above it', () => {
  const time = clock()
  const { presentSurface, afterDismissals } = load('../src/runtime/presentation.ts', time)
  presentSurface('sheet')
  const child = presentSurface('sheet')
  let ran = 0
  afterDismissals(() => ran++)
  child.closing(1500)
  time.tick(100)
  assert.equal(ran, 0)
  child.dismissed()
  assert.equal(ran, 1)
})

test('a sheet that takes over from another appears only after that one has gone', () => {
  const time = clock()
  const view = mount(time, '../src/components/ui.tsx', 'Sheet', {
    'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: (styles) => styles, hairlineWidth: 1 } },
    './NativeSheet': { NativeSheet: 'NativeSheet' },
    './SheetSlot': { KEEP_CLOSED_SHEET_MS: 700, useSheetContent: (props) => props },
  })
  const previous = view.presentation.presentSurface('sheet')
  const props = { open: true, onClose() {}, children: null }
  // The app's Sheet picks the iOS one, which is drawn with it.
  const draw = () => {
    const sheet = view.draw(props)
    const native = sheet.type(sheet.props)
    view.flush()
    return native
  }
  draw()
  previous.closing(1500)
  draw()
  time.tick(500)
  assert.equal(draw()?.props.open, false)
  previous.dismissed()
  time.tick(20)
  assert.equal(draw().props.open, true)
})

test('what opens by itself waits until nothing is over the app, and never races a press', () => {
  const time = clock()
  const { presentSurface, whenUncovered } = load('../src/runtime/presentation.ts', time)
  const viewer = presentSurface('screen')
  let opened = 0
  whenUncovered(() => opened++, 400)
  time.tick(5000)
  assert.equal(opened, 0)
  viewer.closing(1500)
  viewer.dismissed()
  time.tick(200)
  // Something the person asked for came up in the meantime.
  const sheet = presentSurface('sheet')
  time.tick(1000)
  assert.equal(opened, 0)
  sheet.closing(1500)
  sheet.dismissed()
  time.tick(400)
  assert.equal(opened, 1)
})

test('a notification tap closes what covers the app before going anywhere', () => {
  const time = clock()
  const { presentSurface, closeSurfaces, afterDismissals } = load('../src/runtime/presentation.ts', time)
  const surface = presentSurface('screen', () => surface.closing(1500))
  let went = false
  closeSurfaces()
  afterDismissals(() => (went = true))
  time.tick(100)
  assert.equal(went, false)
  surface.dismissed()
  assert.equal(went, true)
})
