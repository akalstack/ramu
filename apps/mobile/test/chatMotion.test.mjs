import * as chatPresentation from '../../../packages/shared/src/chat/presentation.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'
import * as tokens from '../../../packages/shared/src/tokens.ts'

const require = createRequire(import.meta.url)
// Exercise the native animation boundary without a simulator or animation timers.
function harness(reduced = false) {
  const screen = { covered: false, now: 1_797_000_000_300 }
  const loops = []
  // The shared clocks Motion.tsx keeps, such as the working label's pulse phase.
  const clocks = []
  const slots = []
  let cursor = 0
  let effects = []
  const timings = []
  const completions = []
  // How often a row asked the list to measure it, as the list's own hook would be called.
  const measures = []
  const listSync = () => measures.push(true)
  const react = {
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [
        slots[index],
        (next) => {
          slots[index] = typeof next === 'function' ? next(slots[index]) : next
        },
      ]
    },
    useRef(initial) {
      const index = cursor++
      return (slots[index] ??= { current: initial })
    },
    useLayoutEffect: (effect, deps) => react.useEffect(effect, deps),
    createContext: (value) => ({ value }),
    useContext: (context) => context.value,
    useEffect(effect, deps) {
      const index = cursor++
      const previous = slots[index]
      if (!previous || deps.some((value, at) => !Object.is(value, previous.deps[at]))) {
        effects.push(() => {
          previous?.cleanup?.()
          slots[index] = { deps, cleanup: effect() }
        })
      }
    },
  }
  class Value {
    constructor(value) {
      this.value = value
    }
    setValue(value) {
      this.value = value
    }
    interpolate() {
      return this
    }
  }
  const animation = () => ({
    start: (callback) => {
      if (callback) completions.push(callback)
    },
    stop() {},
  })
  const native = {
    AccessibilityInfo: {
      isReduceMotionEnabled: () => Promise.resolve(reduced),
      addEventListener: () => ({ remove() {} }),
    },
    Animated: {
      Value,
      View: 'AnimatedView',
      timing(value, config) {
        timings.push({ value, ...config })
        return animation()
      },
      parallel: () => animation(),
    },
    Easing: { bezier: (...values) => values, out: (value) => value, quad: 'quad', cubic: 'cubic' },
    View: 'View',
  }
  // Collapse and the finish sweep run on the UI thread through Reanimated; record their timings like Animated's.
  const reanimated = {
    default: { View: 'ReanimatedView' },
    LinearTransition: { duration: () => null },
    Easing: {
      linear: 'linear',
      out: (value) => value,
      inOut: (value) => value,
      cubic: 'cubic',
      quad: 'quad',
      sin: 'sin',
      bezier: (...values) => values,
    },
    useSharedValue: (value) =>
      react.useRef({
        value,
        set(next) {
          this.value = typeof next === 'function' ? next(this.value) : next
        },
      }).current,
    makeMutable: (value) => {
      const clock = { value }
      clocks.push(clock)
      return clock
    },
    withRepeat: (value) => {
      loops.push(value)
      return value
    },
    useAnimatedStyle: (style) => style(),
    interpolate: (value) => value,
    Extrapolation: { CLAMP: 'clamp' },
    withTiming(toValue, config, callback) {
      timings.push({ toValue, ...config })
      if (callback) completions.push(() => callback(true))
      return toValue
    },
    withDelay: (_delay, value) => value,
    cancelAnimation() {},
  }
  // The hook as it ships, over the list's own, which counts here what it was asked.
  const rowResize = {}
  runInNewContext(
    ts.transpileModule(readFileSync(new URL('../src/components/useRowResize.ts', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports: rowResize, require: (id) => (id === 'react' ? react : { useSyncLayout: () => listSync }) },
  )
  // Set while the thread is being put in place.
  const settling = { value: false }
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL('../src/components/Motion.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, {
    exports: module.exports,
    Date: { now: () => screen.now },
    setTimeout: () => 0,
    clearTimeout() {},
    require: (id) =>
      id === '@ramu/shared/chat/presentation'
        ? chatPresentation
        : id === '@ramu/shared/pulse'
          ? sharedModule('pulse')
          : id === '@ramu/shared/tokens'
            ? tokens
            : id === '../runtime/motionPhysics'
              ? appModule('runtime/motionPhysics')
              : id === 'react'
                ? react
                : id === 'react-native'
                  ? native
                  : id === 'react-native-reanimated'
                    ? reanimated
                    : id === 'react-native-worklets'
                      ? { scheduleOnRN: (run, ...args) => run(...args) }
                      : id === './screenCovered'
                        ? { useScreenCovered: () => screen.covered }
                        : id === './settling'
                          ? { SettlingContext: settling }
                          : id === './ui'
                            ? { T: 'T' }
                            : id === './useRowResize'
                              ? rowResize
                              : id === '../theme'
                                ? { font: {} }
                                : id === 'react/jsx-runtime'
                                  ? require(id)
                                  : {},
  })
  return {
    ...module.exports,
    measures,
    screen,
    settling,
    loops,
    clocks,
    timings,
    finish() {
      for (const callback of completions.splice(0)) callback({ finished: true })
    },
    /** Starts the next render as a new instance, as a view the list mounts in place of another. */
    remount() {
      slots.length = 0
    },
    render(component, props) {
      cursor = 0
      effects = []
      const tree = component(props)
      for (const effect of effects) effect()
      return tree
    },
  }
}

test('a disclosure unmounts when closed, opens at natural height with a fade, and toggles cleanly', () => {
  const h = harness()
  const draw = (open) => h.render(h.Collapse, { open, children: 'Details' })
  assert.equal(draw(false), null)
  const opened = draw(true)
  assert.ok(opened)
  assert.equal(opened.props.children, 'Details')
  assert.equal(opened.props.style.height, undefined)
  assert.ok(h.timings.some((timing) => timing.toValue === 1 && timing.duration === 120))
  // Rerendering while open does not replay the fade.
  h.timings.length = 0
  assert.equal(draw(true).props.children, 'Details')
  assert.equal(h.timings.length, 0)
  // Closing unmounts immediately with no lingering height animation.
  assert.equal(draw(false), null)
  assert.equal(h.timings.length, 0)
  // Reopening fades in cleanly again.
  const reopened = draw(true)
  assert.equal(reopened.props.children, 'Details')
  assert.ok(h.timings.some((timing) => timing.toValue === 1 && timing.duration === 120))
})

test('a disclosure tells the list it is in as it opens and as it closes, so both are placed in one commit', () => {
  const h = harness()
  const draw = (open) => h.render(h.Collapse, { open, children: 'Details' })
  draw(false)
  draw(false)
  assert.equal(h.measures.length, 0)
  draw(true)
  assert.equal(h.measures.length, 1)
  // Streaming rows render again and again; only a change of what is open is measured.
  draw(true)
  assert.equal(h.measures.length, 1)
  draw(false)
  assert.equal(h.measures.length, 2)
})

test('a disclosure that starts open renders immediately without replaying its entrance', () => {
  const h = harness()
  const tree = h.render(h.Collapse, { open: true, children: 'Details' })
  assert.equal(tree.props.style.opacity, 1)
  assert.equal(h.timings.length, 0)
})

test('reduced motion reveals disclosures immediately instead of animating', async () => {
  const h = harness(true)
  h.render(h.Collapse, { open: false, children: 'Details' })
  await Promise.resolve()
  const tree = h.render(h.Collapse, { open: true, children: 'Details' })
  assert.equal(tree.props.style.opacity, 1)
  assert.equal(h.timings.length, 0)
})

test('streaming rerenders do not restart or cancel a new block’s arrival', () => {
  const h = harness()
  h.render(h.Arrive, { animate: true, children: 'First words' })
  assert.equal(h.timings.length, 1)
  h.render(h.Arrive, { animate: false, children: 'More words' })
  assert.equal(h.timings.length, 1)
})

test('recycled history blocks remain fully visible without replaying arrival motion', () => {
  const h = harness()
  const tree = h.render(h.Arrive, { animate: false, children: 'History' })
  assert.equal(tree.props.style.opacity, 1)
  assert.equal(h.timings.length, 0)
})

test('Starting, Working and tool status changes fade once each without replaying elapsed updates', () => {
  const h = harness()
  h.render(h.Arrive, { animate: true, identity: 'Starting…', children: 'Starting…' })
  assert.equal(h.timings.length, 1)
  assert.equal(h.timings[0].duration, chatPresentation.CHAT_MOTION.durationMs)
  h.render(h.Arrive, { animate: true, identity: 'Working', children: 'On it · 1s' })
  assert.equal(h.timings.length, 2)
  h.render(h.Arrive, { animate: true, identity: 'Working', children: 'On it · 2s' })
  assert.equal(h.timings.length, 2)
  h.render(h.Arrive, { animate: true, identity: 'Writing…', children: 'Writing…' })
  assert.equal(h.timings.length, 3)
})

test('existing tool rows reveal immediately but fade their changed state', () => {
  const h = harness()
  h.render(h.Arrive, { animate: false, identity: 'running', children: 'Reading' })
  assert.equal(h.timings.length, 0)
  h.render(h.Arrive, { animate: false, identity: 'completed', children: 'Read' })
  assert.equal(h.timings.length, 1)
})

test('reduced motion skips both status entrances and state changes', async () => {
  const h = harness(true)
  h.render(h.Arrive, { animate: false, identity: 'Starting…', children: 'Starting…' })
  await Promise.resolve()
  h.timings.length = 0
  const tree = h.render(h.Arrive, { animate: true, identity: 'Working', children: 'Working' })
  assert.equal(tree.props.style.opacity, 1)
  assert.equal(h.timings.length, 0)
})

test('the host’s copy of a sent message keeps the bubble’s height until its own text has measured as tall', () => {
  const h = harness()
  const sent = h.render(h.SentArrive, { identity: 'pending:1', start: true, children: 'Bubble' })
  sent.props.children.props.onLayout({ nativeEvent: { layout: { height: 64 } } })
  h.remount()
  let copy = h.render(h.SentArrive, { identity: 'pending:1', start: false, children: 'Copy' })
  assert.equal(copy.props.style[1]?.minHeight, 64)
  // Its text first measures a line short; the hold covers that frame.
  copy.props.children.props.onLayout({ nativeEvent: { layout: { height: 43 } } })
  copy = h.render(h.SentArrive, { identity: 'pending:1', start: false, children: 'Copy' })
  assert.equal(copy.props.style[1]?.minHeight, 64)
  copy.props.children.props.onLayout({ nativeEvent: { layout: { height: 64 } } })
  copy = h.render(h.SentArrive, { identity: 'pending:1', start: false, children: 'Copy' })
  assert.equal(copy.props.style[1], null)
  // A message that arrived from elsewhere has nothing to hold.
  h.remount()
  const other = h.render(h.SentArrive, { identity: 'pending:2', start: false, children: 'Other' })
  assert.equal(other.props.style[1], null)
})

test('a working label under another screen rests on its plain text', () => {
  const h = harness()
  h.screen.covered = true
  const lit = () => h.render(h.Shimmer, { children: 'Working' }).props.children[1].props.style[1].opacity
  assert.equal(lit(), 0)
  assert.equal(h.loops.length, 0)
  h.screen.covered = false
  lit()
  assert.equal(h.loops.length, 1)
  // Uncovered, it follows the clock: brightest halfway through a breath.
  h.clocks[1].value = 0.5
  assert.equal(lit(), tokens.WORKING_PULSE.peak)
})

test('a working label crossfades its muted text with the bright copy, so it never looks bold', () => {
  const h = harness()
  const parts = () => h.render(h.Shimmer, { children: 'Working' }).props.children
  const [base, copy] = parts()
  // Muted and bright always add up to one copy of the text.
  assert.equal(base.props.style.opacity + copy.props.style[1].opacity, 1)
  h.screen.covered = true
  assert.equal(parts()[0].props.style.opacity, 1)
})

test('one pulse starts at the wall clock’s phase, and later marks and re-renders neither restart nor move it', () => {
  const h = harness()
  const use = () => h.render(() => h.usePulse(), {})
  const first = use()
  const { pulsePhase } = sharedModule('pulse')
  // The ramp runs whole passes from the clock's phase, so its repeat lands on the same phase.
  assert.ok(Math.abs((first.clock.value % 1) - pulsePhase(h.screen.now)) < 1e-6)
  assert.equal(h.timings.at(-1).duration, Math.round(first.clock.value - 0.15) * tokens.PULSE.periodMs)
  h.screen.now += 730
  use()
  h.remount()
  const second = use()
  assert.equal(second.clock, first.clock)
  assert.equal(h.loops.length, 1)
})

test('working words breathe on their own slower cycle, which new words leave running', () => {
  const h = harness()
  const draw = (children) => h.render(h.Shimmer, { children })
  draw('Reading a.ts')
  const passes = Math.round(h.clocks[1].value - 0.15)
  assert.equal(h.timings.at(-1).duration, passes * tokens.WORKING_PULSE.periodMs)
  h.screen.now += 900
  draw('Running pnpm test')
  assert.equal(h.loops.length, 1)
})

test('Reduce Motion never starts the pulse', async () => {
  const h = harness(true)
  await Promise.resolve()
  assert.equal(h.render(() => h.usePulse(), {}).moving, false)
  assert.equal(h.loops.length, 0)
})

test('a floating control fades in at the shared enter time and leaves a little quicker, from where it is', () => {
  const h = harness()
  const draw = (visible) => h.render(h.Presence, { visible, children: 'Button' })
  assert.equal(draw(false), null)
  h.timings.length = 0
  draw(true)
  assert.equal(h.timings.at(-1).toValue, 1)
  assert.equal(h.timings.at(-1).duration, tokens.MOTION.enterMs)
  // Mounted by the effect that starts the fade, so the next frame draws it.
  assert.ok(draw(true))
  // Leaving, it stays mounted and stops taking touches until the fade ends, still showing what it showed even when
  // the caller has already dropped it.
  const leaving = h.render(h.Presence, { visible: false, children: null })
  assert.equal(leaving.props.pointerEvents, 'none')
  assert.equal(leaving.props.children.props.children, 'Button')
  assert.equal(h.timings.at(-1).toValue, 0)
  assert.ok(h.timings.at(-1).duration < tokens.MOTION.enterMs)
  h.finish()
  assert.equal(draw(false), null)
})

test('reduced motion shows and hides a floating control at once', async () => {
  const h = harness(true)
  h.render(h.Presence, { visible: false, children: 'Button' })
  await Promise.resolve()
  h.render(h.Presence, { visible: true, children: 'Button' })
  assert.equal(h.timings.at(-1).duration, 0)
})

test('nothing drawn while a thread is being put in place arrives or fades for a change', () => {
  const h = harness()
  h.settling.value = true
  h.render(h.Arrive, { animate: true, identity: 'first', children: 'Written while away' })
  h.render(h.Arrive, { animate: true, identity: 'second', children: 'Caught up' })
  assert.equal(h.timings.length, 0)
  h.settling.value = false
  h.render(h.Arrive, { animate: true, identity: 'second', children: 'Caught up' })
  assert.equal(h.timings.length, 0)
  h.render(h.Arrive, { animate: true, identity: 'third', children: 'Live' })
  assert.equal(h.timings.length, 1)
})
