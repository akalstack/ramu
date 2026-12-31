/**
 * Message rows laid out by the engine React Native uses (Yoga, with the old behaviour React Native keeps on), from the
 * app's own components: what a row holds must end where the row does, or it is drawn over the row below.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInThisContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import ts from 'typescript'
import Yoga, { Align, Direction, Edge, Errata, FlexDirection, Gutter, Overflow, PositionType } from 'yoga-layout'

const require = createRequire(import.meta.url)
const source = new URL('../src/', import.meta.url)
const shared = new URL('../../../packages/shared/src/', import.meta.url)
const SCREEN = 393

const dom = new JSDOM('')
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
const React = require('react')
const { createRoot } = require('react-dom/client')
const h = React.createElement

// ---- React Native's views: elements that keep their props for the layout below.
const given = new WeakMap()
const native = (kind) =>
  function Native({ children, ref: _ref, ...props }) {
    return h('div', { ref: (node) => void (node && given.set(node, { kind, ...props })) }, children)
  }
const View = native('view')
const Text = native('text')
const ScrollBody = native('scroll')
const ScrollView = ({ children, style, horizontal, contentContainerStyle, ...props }) =>
  h(
    ScrollBody,
    {
      ...props,
      style: [{ flexGrow: 1, flexShrink: 1, flexDirection: horizontal ? 'row' : 'column', overflow: 'scroll' }, style],
    },
    h(View, { style: [horizontal && { flexDirection: 'row' }, contentContainerStyle] }, children),
  )
const Pressable = ({ children, style, ...props }) =>
  h(
    View,
    { ...props, style: typeof style === 'function' ? style({ pressed: false }) : style },
    typeof children === 'function' ? children({ pressed: false }) : children,
  )

// ---- The app's own files, with only what needs a phone stood in for.
let scale = { textSize: 'default', fontScale: 1 }
const colors = new Proxy({}, { get: () => '#000000' })
const T = ({ size = 16, style, ...props }) => h(Text, { ...props, style: [{ fontSize: size }, style] })
const Button = ({ title }) => h(View, { style: { height: 32, paddingHorizontal: 8 } }, h(T, { size: 14 }, title))
const nothing = () => null
const theme = {
  font: new Proxy({}, { get: (_, name) => ({ caption: 13, control: 15, body: 17, mono: 'mono' })[name] ?? 15 }),
  TEXT_SCALE: { default: 1, large: 1.12, larger: 1.25 },
  useTheme: () => ({ c: colors, textSize: scale.textSize }),
}
const stubs = {
  'react-native': {
    View,
    Text,
    TextInput: Text,
    ScrollView,
    Pressable,
    Image: View,
    Platform: { OS: 'ios', select: (options) => options.ios ?? options.default },
    StyleSheet: { hairlineWidth: 1 / 3, create: (styles) => styles },
    useWindowDimensions: () => ({ width: SCREEN, height: 852, fontScale: scale.fontScale }),
  },
  'expo-clipboard': {},
  icons: new Proxy({}, { get: () => nothing }),
  i18n: { useSay: () => (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]) },
  'components/ui': { T, Button, tap() {} },
  'components/NativeMarkdown': {
    nativeMarkdown: true,
    TextMarkContext: React.createContext(null),
    NativeMarkdown: ({ source, markdown, text }) => h(T, null, source ?? markdown ?? text),
  },
  'components/ImageGallery': { GalleryItem: React.createContext(undefined) },
  'components/TranscriptRow': { RowTime: () => h(T, { size: 12 }, '12:30') },
  'components/OverflowRow': { clearOf: String, gradientStyle: () => ({}) },
  'components/FindTarget': { useFindTarget: () => null, useFindLine: () => ({}) },
  'components/Motion': {
    Arrive: ({ children }) => children,
    Disclosure: ({ size }) => h(View, { style: { width: size, height: size } }),
  },
  'components/useRowResize': { useRowResize() {} },
  'components/FileIcon': { FileIcon: nothing },
  'components/LinkMenu': { linkHold: () => ({}) },
  'components/ReferenceChip': { ReferenceBadge: nothing },
  'components/ImagePreview': {},
  'components/SmoothImage': {},
  'runtime/feedback': {},
  'runtime/linkMenu': {},
  'runtime/runCommand': { useRunCommand: () => null },
}
const modules = new Map()
function loadFrom(from, id) {
  if (stubs[id]) return stubs[id]
  if (!id.startsWith('.') && !id.startsWith('@ramu/shared/')) return require(id)
  const at = id.startsWith('.') ? new URL(id, from) : new URL(id.slice('@ramu/shared/'.length), shared)
  const name = at.href.startsWith(source.href) && at.href.slice(source.href.length)
  return stubs[name] ?? load(at)
}
function load(at) {
  if (modules.has(at.href)) return modules.get(at.href)
  const file = ['.tsx', '.ts', '/index.ts']
    .map((end) => new URL(at.href + end))
    .find((url) => {
      try {
        return readFileSync(url)
      } catch {
        return false
      }
    })
  assert.ok(file, `No module at ${at.href}`)
  const exports = {}
  modules.set(at.href, exports)
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  runInThisContext(`(function (exports, require) {${outputText}\n})`, { filename: file.pathname })(exports, (id) =>
    loadFrom(file, id),
  )
  return exports
}
Object.assign(theme, load(new URL('theme/scale', source)))
stubs.theme = theme
const component = (name) => load(new URL(`components/${name}`, source))[name]

// ---- The layout.
const config = Yoga.Config.create()
config.setErrata(Errata.All)
config.setPointScaleFactor(3)
const EDGES = { Top: Edge.Top, Bottom: Edge.Bottom, Left: Edge.Left, Right: Edge.Right }
const SIDES = { ...EDGES, Horizontal: Edge.Horizontal, Vertical: Edge.Vertical, '': Edge.All }
const ALIGN = { 'flex-end': Align.FlexEnd, center: Align.Center, stretch: Align.Stretch, 'flex-start': Align.FlexStart }
const styleOf = (element) => Object.assign({}, ...[given.get(element)?.style].flat(Infinity).filter(Boolean))

/** Words as tall as their lines, half as wide a letter as it is high. */
function words(element) {
  const style = Object.assign({}, ...[element, ...element.querySelectorAll('div')].reverse().map(styleOf))
  const size = (style.fontSize ?? 16) * scale.fontScale
  const line = (style.lineHeight ?? size * 1.3) * (style.lineHeight ? scale.fontScale : 1)
  const { numberOfLines } = given.get(element)
  const lines = element.textContent.split('\n').map((text) => text.length * size * 0.5)
  return (width, mode) => {
    const most = mode === 0 ? Infinity : width
    const count = lines.reduce((sum, each) => sum + Math.max(1, Math.ceil(each / most)), 0)
    return {
      width: mode === 1 ? width : Math.min(most, Math.max(...lines)),
      height: Math.min(count, numberOfLines ?? Infinity) * line,
    }
  }
}

function build(element, boxes) {
  const node = Yoga.Node.create(config)
  const style = styleOf(element)
  const set = (name, value) => value !== undefined && node[`set${name}`](value)
  for (const name of ['Width', 'Height', 'MinWidth', 'MinHeight', 'MaxWidth', 'MaxHeight'])
    set(name, style[name[0].toLowerCase() + name.slice(1)])
  for (const name of ['Flex', 'FlexGrow', 'FlexShrink']) set(name, style[name[0].toLowerCase() + name.slice(1)])
  for (const [side, edge] of Object.entries(SIDES)) {
    if (style[`padding${side}`] !== undefined) node.setPadding(edge, style[`padding${side}`])
    if (style[`margin${side}`] !== undefined) node.setMargin(edge, style[`margin${side}`])
    if (style[`border${side}Width`] !== undefined) node.setBorder(edge, style[`border${side}Width`])
  }
  for (const [side, edge] of Object.entries(EDGES)) {
    const value = style[side.toLowerCase()]
    if (value !== undefined) node.setPosition(edge, value)
  }
  if (style.gap !== undefined) node.setGap(Gutter.All, style.gap)
  if (style.alignSelf) node.setAlignSelf(ALIGN[style.alignSelf])
  if (style.alignItems) node.setAlignItems(ALIGN[style.alignItems])
  if (style.flexDirection === 'row') node.setFlexDirection(FlexDirection.Row)
  if (style.position === 'absolute') node.setPositionType(PositionType.Absolute)
  if (style.overflow) node.setOverflow(style.overflow === 'scroll' ? Overflow.Scroll : Overflow.Hidden)
  boxes.push({ element, node, style })
  if (given.get(element).kind === 'text') node.setMeasureFunc(words(element))
  else [...element.children].forEach((child, index) => node.insertChild(build(child, boxes), index))
  return node
}

/** Lays the row out as the list holds it, as wide as the screen and as high as it comes out. */
function layout(host) {
  const boxes = []
  const row = Yoga.Node.create(config)
  row.setPositionType(PositionType.Absolute)
  row.setPosition(Edge.Left, 0)
  row.setPosition(Edge.Right, 0)
  row.insertChild(build(host.firstElementChild, boxes), 0)
  const list = Yoga.Node.create(config)
  list.setHeight(90_000)
  list.insertChild(row, 0)
  const screen = Yoga.Node.create(config)
  screen.setOverflow(Overflow.Scroll)
  screen.insertChild(list, 0)
  screen.calculateLayout(SCREEN, 852, Direction.LTR)
  const measured = boxes.map(({ element, node, style }) => ({
    element,
    clips: style.overflow === 'scroll' && 'maxHeight' in style,
    ...node.getComputedLayout(),
    inner: node.getComputedPadding(Edge.Bottom) + node.getComputedBorder(Edge.Bottom),
    margin: node.getComputedMargin(Edge.Bottom),
    out: style.position === 'absolute',
  }))
  const result = { height: row.getComputedHeight(), boxes: measured }
  screen.freeRecursive()
  return result
}

async function drawn(t, element) {
  const host = dom.window.document.createElement('div')
  const root = createRoot(host)
  t.after(() => React.act(() => root.unmount()))
  await React.act(() => root.render(element))
  const heights = new Map()
  /** The row once every size it asked to be told has reached it. */
  const settled = async () => {
    for (let round = 0; round < 10; round++) {
      const result = layout(host)
      const news = result.boxes.filter(
        (box) => given.get(box.element).onLayout && heights.get(box.element) !== box.height,
      )
      if (!news.length) return result
      await React.act(() => {
        for (const box of news) {
          heights.set(box.element, box.height)
          given.get(box.element).onLayout({ nativeEvent: { layout: box } })
        }
      })
    }
    assert.fail('The row never settled')
  }
  return {
    text: () => host.textContent,
    settled,
    press: async (label) => {
      const control = [...host.querySelectorAll('div')].find(
        (node) => given.get(node)?.onPress && (given.get(node).accessibilityLabel ?? node.textContent) === label,
      )
      assert.ok(control, `Nothing to press says "${label}"`)
      await React.act(() => given.get(control).onPress())
    },
  }
}

/** Every box is as high as what it holds needs, and the row ends below all of it. */
function holds({ height, boxes }, what) {
  const by = new Map(boxes.map((box) => [box.element, box]))
  for (const box of boxes) {
    if (box.clips) continue
    for (const child of box.element.children) {
      const inside = by.get(child)
      if (!inside || inside.out) continue
      const over = inside.top + inside.height + inside.margin + box.inner - box.height
      assert.ok(
        over < 1.5,
        `${what}: a box ends ${Math.round(over)} points above the end of what it holds: ${child.textContent.slice(0, 40)}`,
      )
    }
  }
  assert.ok(boxes[0].height <= height + 1, `${what}: ${boxes[0].height} points drawn in a row of ${height}`)
}

const lines = (count) => Array.from({ length: count }, (_, at) => `line ${at}: ${'x'.repeat(at % 90)}`).join('\n')
const CHECK = `The check failed.\n\n\`\`\`text\n${lines(171)}\n\`\`\`\n\n${'Fix it and push again. '.repeat(30)}`

for (const [size, set] of [
  ['usual', { textSize: 'default', fontScale: 1 }],
  ['large', { textSize: 'larger', fontScale: 1.6 }],
])
  test(`a message with code from Ramu keeps its row through every way of opening it, ${size} text`, async (t) => {
    scale = set
    const row = await drawn(
      t,
      h(component('IncomingMessage'), { label: 'Ramu', icon: null, name: 'Ramu', text: CHECK }),
    )
    const closed = await row.settled()
    holds(closed, 'closed')
    await row.press('Show more')
    const open = await row.settled()
    holds(open, 'opened')
    assert.ok(open.height > closed.height)
    await row.press('Show all 171 lines')
    const all = await row.settled()
    holds(all, 'all its code shown')
    assert.ok(all.height > open.height + 1000)
    await row.press('Show fewer lines')
    const fewer = await row.settled()
    holds(fewer, 'its code folded again')
    assert.equal(fewer.height, open.height)
    await row.press('Show less')
    const again = await row.settled()
    holds(again, 'closed again')
    assert.equal(again.height, closed.height)
  })

test('what the agent read, code and all, opens inside the row', async (t) => {
  scale = { textSize: 'default', fontScale: 1 }
  const row = await drawn(
    t,
    h(component('IncomingMessage'), { label: 'Ramu', icon: null, name: 'Ramu', text: 'A check failed.', read: CHECK }),
  )
  await row.press('Show more')
  holds(await row.settled(), 'opened')
})

test('the control under a folded message has a full touch target and takes one line of the bubble', async (t) => {
  scale = { textSize: 'default', fontScale: 1 }
  const bubble = (child) => h(View, { style: { padding: 10 } }, h(T, null, 'Words'), child)
  const bare = await (await drawn(t, bubble(null))).settled()
  const row = await (await drawn(t, bubble(h(component('ShowMore'), { open: false, onToggle() {} })))).settled()
  const control = row.boxes.find((box) => given.get(box.element).accessibilityLabel === 'Show more')
  assert.deepEqual([control.width, control.height], [44, 44])
  assert.equal(Math.round(row.height - bare.height), 18)
  // All of it is inside the bubble, where a touch counts on every phone.
  assert.ok(control.top + control.height <= row.height + 0.5)
})

test('a sideways scroller is as high as its content in any box that only fits it', async (t) => {
  scale = { textSize: 'default', fontScale: 1 }
  const Sideways = component('SidewaysScroll')
  const bubble = (inside) =>
    h(
      View,
      { style: { alignSelf: 'flex-end', maxWidth: '86%', alignItems: 'flex-end' } },
      h(View, { style: { padding: 10, maxWidth: '100%' } }, h(T, null, 'Before'), inside, h(T, null, 'After')),
    )
  const table = h(View, { style: { width: 900, height: 400 } })
  const row = await drawn(t, bubble(h(View, { style: { overflow: 'hidden' } }, h(Sideways, null, table))))
  holds(await row.settled(), 'a table')
  // React Native's own does not, which is what makes the shared one needed.
  const plain = await drawn(
    t,
    bubble(h(View, { style: { overflow: 'hidden' } }, h(ScrollView, { horizontal: true }, table))),
  )
  const result = await plain.settled()
  assert.throws(() => holds(result, 'a table'), /points/)
})

test('nothing in a conversation uses React Native’s own sideways scroller', () => {
  // Bars and full-screen views, which have a height of their own.
  const bars = new Set([
    'FolderCrumbs.tsx',
    'NeedsYouParts.tsx',
    'OverflowRow.tsx',
    'PullRequestList.tsx',
    'Screen.tsx',
    'SidewaysScroll.tsx',
    'TerminalDock.tsx',
    'TerminalTabs.tsx',
    'WorkPinned.tsx',
    'WorkThreads.tsx',
  ])
  const own = readdirSync(new URL('components/', source)).filter((name) => {
    if (!name.endsWith('.tsx') || bars.has(name)) return false
    const text = readFileSync(new URL(`components/${name}`, source), 'utf8')
    // The full-screen log fills its page, and its list needs that height.
    return /<\w*Scroll(View)?\b(?:(?!=>|key=\{showing\})[^>])*\shorizontal\b(?! key=\{showing\})/.test(text)
  })
  assert.deepEqual(own, [])
})
