/**
 * The phone's chat list on a pretend iPhone: the real list library and the real keyboard scroll view, with the parts of
 * iOS that move a scroll view written out (what a new content size, a new inset and a scroll command do to the offset).
 * Time stands still between frames, so a test reads where the conversation is on every one.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { runInThisContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import ts from 'typescript'

const root = createRequire(import.meta.url)
const here = path.dirname(new URL(import.meta.url).pathname)
const FRAME = 16
const LIST_PARTS = {
  '@legendapp/list/react-native': 'react-native.js',
  '@legendapp/list/reanimated': 'reanimated.js',
  '@legendapp/list/keyboard': 'keyboard.js',
}

export async function phoneList({
  viewport = 800,
  keyboardHeight = 336,
  slack = 26,
  box = () => 0,
  /** Frames until JS hears what the UI thread tells it, as while it draws a long reply. */
  busy = () => 0,
} = {}) {
  const dom = new JSDOM('<div id="root"></div>')
  const saved = {}
  let now = 1_000
  let order = 0
  let timers = []
  const jsQueue = []
  const uiQueue = []
  const later = (fn, ms, args = []) => {
    const timer = { at: now + Math.max(0, ms ?? 0), order: order++, fn: () => fn(...args) }
    timers.push(timer)
    return timer
  }
  const cancel = (timer) => (timers = timers.filter((entry) => entry !== timer))
  const globals = {
    window: dom.window,
    document: dom.window.document,
    nativeFabricUIManager: {},
    IS_REACT_ACT_ENVIRONMENT: true,
    __DEV__: false,
    requestAnimationFrame: (fn) => later(() => fn(now), FRAME - (now % FRAME) || FRAME),
    cancelAnimationFrame: cancel,
    setTimeout: (fn, ms, ...args) => later(fn, ms, args),
    clearTimeout: cancel,
  }
  for (const [key, value] of Object.entries(globals)) {
    saved[key] = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  const realNow = Date.now
  Date.now = () => now
  const close = () => {
    for (const [key, had] of Object.entries(saved))
      if (had) Object.defineProperty(globalThis, key, had)
      else delete globalThis[key]
    Date.now = realNow
  }

  const React = root('react')
  const { createRoot } = root('react-dom/client')
  const h = React.createElement

  // ---- Layout: columns, absolute rows and padding, which is all a list has.
  const props = new WeakMap()
  const styleOf = (node) => Object.assign({}, ...[props.get(node)?.style].flat(Infinity).filter(Boolean))
  const kids = (node) => [...node.children]
  function height(node) {
    const style = styleOf(node)
    if (typeof style.height === 'number') return style.height
    const flow = kids(node).filter((child) => styleOf(child).position !== 'absolute')
    const padding = style.paddingVertical ?? style.padding ?? 0
    const inner =
      flow.reduce((sum, child) => sum + height(child), 0) +
      Math.max(0, flow.length - 1) * (style.rowGap ?? style.gap ?? 0)
    return Math.max(style.minHeight ?? 0, inner + (style.paddingTop ?? padding) + (style.paddingBottom ?? padding))
  }
  function top(node) {
    const style = styleOf(node)
    if (style.position === 'absolute') return style.top ?? 0
    const parent = styleOf(node.parentElement)
    let at = parent.paddingTop ?? parent.paddingVertical ?? parent.padding ?? 0
    for (const child of kids(node.parentElement)) {
      if (child === node) return at
      if (styleOf(child).position !== 'absolute') at += height(child) + (parent.rowGap ?? parent.gap ?? 0)
    }
    return at
  }
  const Host = React.forwardRef(function Host({ children, ...rest }, ref) {
    const own = React.useRef(null)
    const attach = React.useCallback((node) => {
      own.current = node
      if (node) {
        props.set(node, rest)
        node.measure = (done) => done(0, 0, 400, height(node), 0, 0)
        node.measureInWindow = (done) => done(0, 0, 400, height(node))
      }
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }, [])
    if (own.current) props.set(own.current, rest)
    React.useInsertionEffect(() => {
      if (own.current) props.set(own.current, rest)
      updates.push(mount)
    })
    return h('div', { ref: attach }, children)
  })

  // ---- The scroll view as iOS keeps it.
  const native = { offset: 0, content: 0, inset: 0, node: null, body: null, props: {}, events: [], frames: new Map() }
  const scrollWatchers = new Set()
  const scrolled = () => native.events.push('scroll')
  const setOffset = (y) => {
    if (Math.abs(y - native.offset) < 0.01) return
    native.offset = y
    scrolled()
  }
  /** What a React commit does on the main thread: new sizes, then the first visible view held in place. */
  function mount() {
    if (!native.body) return
    const views = kids(native.body)
    const was = native.frames
    const anchor = [...was].find(([, frame]) => frame.top + frame.height > native.offset)
    native.frames = new Map(views.map((view) => [view, { top: top(view), height: height(view) }]))
    const content = height(native.body)
    if (content !== native.content) {
      native.content = content
      native.events.push('content')
    }
    if (anchor && native.props.maintainVisibleContentPosition && native.frames.has(anchor[0])) {
      const moved = native.frames.get(anchor[0]).top - anchor[1].top
      if (Math.abs(moved) > 0.5) {
        setOffset(native.offset + moved)
      }
    }
  }
  /** What a turn asks of the main thread, in order. */
  const updates = []
  const ScrollView = React.forwardRef(function ScrollView(
    { children, contentContainerStyle, animatedProps, refreshControl: _refresh, ...rest },
    ref,
  ) {
    const handle = React.useMemo(
      () => ({
        scrollTo: ({ y, animated }) => {
          native.commands.push({ y, animated: !!animated })
          // A turn's last layout goes on screen where its first commit stands among its commands, as Fabric's scheduler has it.
          updates.push(() => {
            if (Math.abs(y - native.offset) < 0.01) return
            riding = null
            if (animated) glide(y)
            else setOffset(y)
          })
        },
        getNode: () => native.node,
        measure: (done) => done(0, 0, 400, viewport, 0, 0),
      }),
      [],
    )
    React.useImperativeHandle(ref, () => handle)
    native.props = rest
    React.useLayoutEffect(() => {
      native.animatedProps = animatedProps
      if (rest.contentOffset) native.offset = rest.contentOffset.y
    }, [])
    return h(
      Host,
      { ref: (node) => (native.node = node), style: { height: viewport } },
      h(Host, { ref: (node) => (native.body = node), style: contentContainerStyle }, children),
    )
  })
  native.commands = []
  let gliding = null
  let riding = null
  let keysStarting = false
  function glide(y) {
    gliding = { from: native.offset, to: y, start: now }
  }

  // ---- The UI thread: shared values, and what watches them.
  const watchers = new Set()
  /** Set while JS runs: what it gives a shared value reaches that after the turn, and it reads the old one until then. */
  let inJs = false
  const shared = (initial) => {
    const value = { current: initial }
    const give = (next) => {
      const set = () => (value.current = typeof next === 'function' ? next(value.current) : next)
      if (inJs) uiQueue.push(set)
      else set()
    }
    return {
      get value() {
        return value.current
      },
      set value(next) {
        give(next)
      },
      get: () => value.current,
      set: give,
    }
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  function ui() {
    for (let round = 0; round < 20; round++) {
      let changed = uiQueue.length > 0
      for (const work of uiQueue.splice(0)) work()
      for (const watcher of [...watchers]) changed = watcher() || changed
      if (!changed) {
        keysStarting = false
        return
      }
    }
    throw new Error('The UI thread never settled')
  }
  const useWatcher = (make, deps) =>
    React.useLayoutEffect(() => {
      const watcher = make()
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    }, deps)
  const scrollOffsets = []
  const reanimated = {
    makeMutable: shared,
    useSharedValue: (initial) => React.useState(() => shared(initial))[0],
    useDerivedValue: (derive, deps) => {
      const value = React.useState(() => shared(derive()))[0]
      useWatcher(
        () => () => {
          const next = derive()
          if (same(next, value.value)) return false
          value.value = next
          return true
        },
        deps ?? [],
      )
      return value
    },
    useAnimatedReaction: (prepare, react, deps) => {
      const last = React.useRef(null)
      useWatcher(
        () => () => {
          const next = prepare()
          if (last.current && same(next, last.current.value)) return false
          const previous = last.current ? last.current.value : null
          last.current = { value: next }
          react(next, previous)
          return true
        },
        deps ?? [],
      )
    },
    useAnimatedProps: (make, deps) => {
      const held = React.useState(() => ({ last: undefined }))[0]
      useWatcher(
        () => () => {
          const next = make()
          if (same(next, held.last)) return false
          held.last = next
          if (next.contentInset && next.contentInset.bottom !== native.inset) {
            native.inset = next.contentInset.bottom
            scrolled()
          }
          if (next.contentOffset) {
            // Set while iOS starts to move the keys, it counts at once and is drawn moving with them.
            if (keysStarting) riding = { by: native.offset - next.contentOffset.y, start: now }
            setOffset(next.contentOffset.y)
          }
          return true
        },
        deps ?? [],
      )
      return held
    },
    useEvent: (handler) => handler,
    useAnimatedStyle: () => ({}),
    useAnimatedRef: () =>
      React.useState(() => {
        const ref = (value) => {
          ref.current = value
          return value
        }
        ref.current = null
        return ref
      })[0],
    useScrollViewOffset: () => {
      const value = React.useState(() => shared(0))[0]
      React.useState(() => scrollOffsets.push(value))
      return value
    },
    useAnimatedScrollHandler: () => () => {},
    scrollTo: (_ref, _x, y, animated) => (animated ? glide(y) : setOffset(y)),
    runOnUI:
      (work) =>
      (...args) =>
        void uiQueue.push(() => work(...args)),
    runOnJS:
      (work) =>
      (...args) =>
        void jsQueue.push({ at: now + busy() * FRAME, run: () => work(...args) }),
    interpolate: (value, [a, b], [from, to]) => from + ((value - a) / (b - a)) * (to - from),
    withTiming: (value) => value,
  }
  reanimated.__esModule = true
  reanimated.default = { View: Host, ScrollView, createAnimatedComponent: (Component) => Component }

  // ---- The keyboard.
  const keyboard = { height: 0, handlers: new Set(), move: null }
  const keys = (name, height) => {
    const event = { height, progress: height / keyboardHeight, duration: 250, target: 1 }
    for (const handler of [...keyboard.handlers]) handler[name]?.(event)
  }
  const moveKeys = (to) =>
    new Promise((done) => {
      if (keyboard.height === to) return done()
      keyboard.move = { from: keyboard.height, to, start: now, done }
      uiQueue.push(() => {
        keysStarting = true
        keys('onStart', to)
      })
    })
  const useKeyboardHandler = (handlers, deps) =>
    React.useLayoutEffect(() => {
      keyboard.handlers.add(handlers)
      return () => keyboard.handlers.delete(handlers)
    }, deps ?? [])

  // ---- The libraries, loaded from their own files over the parts above.
  const nothing = () => null
  const reactNative = {
    View: Host,
    Text: Host,
    Animated: {
      View: Host,
      ScrollView,
      Value: class {
        constructor(v) {
          this.v = v
        }
        setValue(v) {
          this.v = v
        }
      },
      createAnimatedComponent: (C) => C,
      event: () => () => {},
    },
    Platform: { OS: 'ios', select: (options) => options.ios ?? options.default },
    StyleSheet: {
      create: (styles) => styles,
      flatten: (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)),
    },
    Dimensions: { get: () => ({ width: 400, height: viewport }) },
    PixelRatio: { get: () => 3 },
    I18nManager: { isRTL: false },
    AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isScreenReaderEnabled: async () => false },
    RefreshControl: nothing,
    unstable_batchedUpdates: (fn) => fn(),
  }
  const keyboardController = {
    useKeyboardHandler,
    KeyboardController: {
      state: () => ({ height: keyboard.height }),
      dismiss: () => moveKeys(0),
      isVisible: () => keyboard.height > 0,
    },
  }
  const lib = path.dirname(root.resolve('@legendapp/list/keyboard'))
  const keyboardPackage = path.dirname(root.resolve('react-native-keyboard-controller/package.json'))
  const cache = new Map()
  const require = (id, from) => {
    if (id === 'react-native') return reactNative
    if (id === 'react-native-reanimated') return reanimated
    if (id === 'react-native-keyboard-controller') return keyboardController
    if (LIST_PARTS[id]) return file(path.join(lib, LIST_PARTS[id]))
    if (!id.startsWith('.')) return root(id)
    const at = path.resolve(path.dirname(from), id)
    if (/\/bindings$/.test(at)) return { ClippingScrollView: ({ children }) => children }
    if (/keyboard-controller\/src\/hooks$/.test(at)) return { useKeyboardHandler, useResizeMode() {} }
    if (/keyboard-controller\/src\/internal$/.test(at))
      return {
        useEventHandlerRegistration: () => (handler) => (
          scrollWatchers.add(handler),
          () => scrollWatchers.delete(handler)
        ),
      }
    if (/keyboard-controller\/src\/architecture$/.test(at)) return { IS_FABRIC: true }
    if (/keyboard-controller\/src\/reanimated$/.test(at)) return reanimated
    const found = ['.ios.ts', '.ts', '.tsx', '/index.ios.ts', '/index.ts', '/index.tsx', '']
      .map((end) => at + end)
      .find((name) => existsSync(name) && statSync(name).isFile())
    return file(found)
  }
  function file(name) {
    if (cache.has(name)) return cache.get(name).exports
    const module = { exports: {} }
    cache.set(name, module)
    let code = readFileSync(name, 'utf8')
    if (/\.tsx?$/.test(name))
      code = ts.transpileModule(code, {
        fileName: name,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText
    runInThisContext(`(function (exports, module, require) {${code}\n})`, { filename: name })(
      module.exports,
      module,
      (id) => require(id, name),
    )
    return module.exports
  }
  keyboardController.KeyboardChatScrollView = file(
    path.join(keyboardPackage, 'src/components/KeyboardChatScrollView/index.tsx'),
  ).default
  const load = (id) => require(id, path.join(here, 'x'))

  // ---- Frames.
  const page = createRoot(dom.window.document.getElementById('root'))
  const act = React.act
  const event = () => ({
    nativeEvent: {
      contentOffset: { x: 0, y: native.offset },
      contentSize: { width: 400, height: native.content },
      layoutMeasurement: { width: 400, height: viewport },
      contentInset: { top: 0, left: 0, right: 0, bottom: native.inset },
    },
  })
  let laidOut = false
  const layouts = new WeakMap()
  /** onLayout, onContentSizeChange and onScroll reach JS after the frame that caused them. */
  function deliver() {
    if (!laidOut && native.node) {
      laidOut = true
      native.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: viewport } } })
    }
    for (const node of native.body?.querySelectorAll('div') ?? []) {
      const { onLayout } = props.get(node) ?? {}
      const layout = { x: 0, y: top(node), width: 400, height: height(node) }
      if (!onLayout || same(layouts.get(node), layout)) continue
      layouts.set(node, layout)
      onLayout({ nativeEvent: { layout } })
    }
    const events = new Set(native.events.splice(0))
    if (events.has('content')) native.props.onContentSizeChange?.(400, native.content)
    if (events.has('scroll')) {
      const scroll = event()
      jsScroll(scroll)
    }
  }
  const jsScroll = (scroll) => native.props.onScroll?.(scroll)
  async function turn(work) {
    inJs = true
    await act(async () => {
      work?.()
      const due = jsQueue.filter((job) => job.at <= now)
      jsQueue.splice(0, jsQueue.length, ...jsQueue.filter((job) => job.at > now))
      for (const job of due) job.run()
    })
    inJs = false
    // A shared value set in the turn reaches the UI thread ahead of the turn's layout and commands.
    ui()
    for (const update of updates.splice(0)) update()
    seen()
  }
  /** The UI thread hears of a scroll at once; JS a turn later. */
  let heard = ''
  const seen = () => {
    for (const value of scrollOffsets) value.value = native.offset
    const { nativeEvent } = event()
    const key = JSON.stringify(nativeEvent)
    if (key === heard) return
    heard = key
    for (const watch of scrollWatchers) watch(nativeEvent)
  }
  const recorded = []
  /**
   * What stands on the screen now. `past` is how far the conversation's end is from the top of what covers it, the
   * message box over the keys as they are in this frame: above zero blank shows there, below zero the end is hidden.
   */
  const look = () => {
    const covered = box() + Math.max(0, keyboard.height - (keyboard.height / keyboardHeight) * slack)
    const end = Math.max(0, native.content - viewport + covered)
    const left = riding ? Math.max(0, 1 - (now - riding.start) / 250) : 0
    const offset = native.offset + (riding ? riding.by * left : 0)
    return { offset, content: native.content, inset: native.inset, keyboard: keyboard.height, past: offset - end }
  }
  async function frame() {
    now += FRAME
    if (gliding) {
      const part = Math.min(1, (now - gliding.start) / 300)
      setOffset(gliding.from + (gliding.to - gliding.from) * part)
      if (part === 1) gliding = null
    }
    if (keyboard.move) {
      const { from, to, start, done } = keyboard.move
      const part = Math.min(1, (now - start) / 250)
      keyboard.height = from + (to - from) * part
      keys('onMove', keyboard.height)
      if (part === 1) {
        keyboard.move = null
        keys('onEnd', to)
        done()
      }
    }
    seen()
    ui()
    const due = timers.filter((timer) => timer.at <= now).sort((a, b) => a.at - b.at || a.order - b.order)
    timers = timers.filter((timer) => timer.at > now)
    await turn(() => {
      for (const timer of due) timer.fn()
      deliver()
    })
    seen()
    ui()
    recorded.push(look())
  }
  return {
    React,
    h,
    View: Host,
    load,
    file,
    native,
    /** Where a view stands from the top of the screen, and how high it is. */
    place(node) {
      let at = -native.offset
      for (let each = node; each !== native.node; each = each.parentElement) at += top(each)
      return { top: Math.round(at), height: height(node) }
    },
    keyboard: {
      show: () => moveKeys(keyboardHeight),
      hide: () => moveKeys(0),
      get height() {
        return keyboard.height
      },
    },
    shared,
    turn,
    render: (element) => turn(() => page.render(element)),
    look,
    async frames(count = 1) {
      recorded.length = 0
      for (let at = 0; at < count; at++) await frame()
      return [...recorded]
    },
    async close() {
      await act(async () => page.unmount())
      close()
    },
  }
}
