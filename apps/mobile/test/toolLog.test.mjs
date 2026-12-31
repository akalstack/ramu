import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as terminalLinks from '../../../packages/shared/src/workspace/terminalLinks.ts'
import * as toolLog from '../../../packages/shared/src/chat/toolLog.ts'
import * as toolLanguage from '../../../packages/shared/src/chat/toolLanguage.ts'
import * as highlight from '../src/runtime/highlight.ts'
import { transcript } from '../src/runtime/transcript.ts'

const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
const run = (code, require) => {
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, require, setTimeout })
  return module.exports
}
const reader = run(compile('../src/runtime/toolLog.ts'), () => toolLog)

/** The component with its elements as plain objects, over hooks that keep their values between draws. */
function load(saved = { wrap: false }) {
  let slots = []
  let cursor = 0
  let effects = []
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]))
  const react = {
    useState: (initial) => {
      const index = cursor++
      slots[index] ??= { value: initial }
      const slot = slots[index]
      return [slot.value, (next) => (slot.value = typeof next === 'function' ? next(slot.value) : next)]
    },
    Children: { toArray: (children) => [children].flat(Infinity).filter((child) => child && child !== true) },
    useMemo: (make, deps) => {
      const index = cursor++
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: make() }
      return slots[index].value
    },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useRef: (current) => (slots[cursor++] ??= { current }),
    useEffect: (effect, deps) => {
      const index = cursor++
      if (same(slots[index]?.deps, deps)) return
      slots[index]?.cleanup?.()
      slots[index] = { deps }
      const slot = slots[index]
      effects.push(() => (slot.cleanup = effect()))
    },
  }
  const flags = run(compile('../src/runtime/deviceFlag.ts'), () => react)
  const logWrap = run(compile('../src/runtime/logWrap.ts'), (id) =>
    id === './deviceFlag' ? flags : { readLogWrap: () => saved.wrap, saveLogWrap: (wrap) => (saved.wrap = wrap) },
  )
  const copied = []
  const numbers = new Proxy({}, { get: () => 8 })
  const named = (given = {}) => new Proxy(given, { get: (target, name) => (name in target ? target[name] : name) })
  const element = (type, { children, ...props }) => ({ type, props, children: [children].flat(Infinity) })
  const component = run(
    compile('../src/components/ToolLog.tsx'),
    (id) =>
      ({
        react,
        'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
        'react-native': named({ useWindowDimensions: () => ({ width: 390, height: 800, fontScale: 1 }) }),
        '@ramu/shared/chat/toolLog': toolLog,
        '@ramu/shared/workspace/terminalLinks': terminalLinks,
        '../i18n': {
          useSay:
            () =>
            (text, values = {}) =>
              text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
        },
        '../runtime/feedback': { copyText: async (text) => copied.push(text) },
        '../runtime/logWrap': logWrap,
        '../runtime/toolLog': reader,
        '@ramu/shared/chat/toolLanguage': toolLanguage,
        '../runtime/highlight': highlight,
        './Code': { CodeTokens: 'CodeTokens' },
        './SidewaysScroll': { SidewaysScroll: 'SidewaysScroll' },
        '../theme': {
          font: numbers,
          radius: numbers,
          space: numbers,
          TEXT_SCALE: { default: 1 },
          useTheme: () => ({ c: {}, textSize: 'default' }),
        },
        './ui': named({ tap() {} }),
      })[id],
  )
  const draw = (Component, props) => {
    cursor = 0
    const tree = Component(props)
    // The sheet's log is a component of its own, drawn here in its place.
    if (tree.children[0]?.type === component.LogBody) tree.children[0] = component.LogBody(tree.children[0].props)
    for (const effect of effects.splice(0)) effect()
    return tree
  }
  /** Draws from here on are of something newly opened, which has kept nothing. */
  const reopen = () => (slots = [])
  return { ...component, draw, copied, reopen }
}
const all = (node, match) =>
  !node || typeof node !== 'object'
    ? []
    : [...(match(node) ? [node] : []), ...(node.children ?? []).flatMap((child) => all(child, match))]
const one = (tree, type) => all(tree, (node) => node.type === type || node.type?.name === type)[0]
const action = (tree, label) => all(tree, (node) => node.props?.label === label && node.props.onPress)[0]
const words = (tree) =>
  all(tree, () => true)
    .flatMap((node) => node.children)
    .filter((child) => typeof child === 'string')
const settle = () => new Promise((resolve) => setTimeout(resolve))

const whole = Array.from({ length: 2000 }, (_, index) => `line ${index + 1}`).join('\n')
const brief = { parts: [{ text: whole.slice(0, 1000), more: 'ref', lines: 2000 }] }
const sheet = (props) => ({
  tab: 'output',
  onTab() {},
  onClose() {},
  title: 'Ran tests',
  input: 'pnpm test',
  output: brief,
  failed: false,
  read: async () => whole,
  ...props,
})

test('the full log is the whole saved output, read from the host when it opens, not the short summary', async () => {
  const { ToolLogSheet, draw, copied } = load()
  const asked = []
  const props = sheet({ read: async (reference) => (asked.push(reference), whole) })
  draw(ToolLogSheet, { ...props, tab: null })
  assert.deepEqual(asked, [], 'nothing is read while it is closed')
  let tree = draw(ToolLogSheet, props)
  // Its start shows at once, saying there is more, and cannot be copied as if it were everything.
  assert.ok(one(tree, 'FlatList').props.data.length > 10)
  assert.ok(words(tree).includes('Loading the rest…'))
  assert.equal(action(tree, 'Copy').props.disabled, true)
  await settle()
  tree = draw(ToolLogSheet, props)
  assert.deepEqual(asked, ['ref'])
  assert.equal(one(tree, 'FlatList').props.data.length, 2000)
  assert.equal(one(tree, 'FlatList').props.data.at(-1).text, 'line 2000')
  assert.ok(words(tree).includes('2000 lines'))
  assert.ok(!words(tree).includes('Loading the rest…'))
  action(tree, 'Copy').props.onPress()
  assert.deepEqual(copied, [whole])
  // Another draw of the same output, as while the thread updates, does not read it again.
  draw(ToolLogSheet, { ...props, output: { parts: [...brief.parts] } })
  await settle()
  assert.deepEqual(asked, ['ref'])
})

test('an unreachable host keeps the start, says so, and Try again reads it', async () => {
  for (const unreadable of [() => Promise.reject(new Error('offline')), () => Promise.resolve(null)]) {
    const { ToolLogSheet, draw } = load()
    let online = false
    const props = sheet({ read: () => (online ? Promise.resolve(whole) : unreadable()) })
    draw(ToolLogSheet, props)
    await settle()
    let tree = draw(ToolLogSheet, props)
    assert.ok(words(tree).includes('The rest of this output could not be loaded.'))
    assert.ok(one(tree, 'FlatList').props.data.length > 10)
    assert.equal(action(tree, 'Copy').props.disabled, true)
    online = true
    action(tree, 'Try again').props.onPress()
    draw(ToolLogSheet, props)
    await settle()
    tree = draw(ToolLogSheet, props)
    assert.equal(one(tree, 'FlatList').props.data.length, 2000)
    assert.equal(action(tree, 'Try again'), undefined)
  }
})

test('Output and Input are tabs of one sheet; input opens whole without the host, and Wrap drops the sideways scroll', async () => {
  const { ToolLogSheet, draw, copied } = load()
  const picked = []
  const input = Array.from({ length: 40 }, (_, index) => `step ${index}`).join('\n')
  const props = sheet({ input, onTab: (tab) => picked.push(tab), read: () => Promise.reject(new Error('offline')) })
  let tree = draw(ToolLogSheet, props)
  one(tree, 'Segmented').props.onChange('input')
  assert.deepEqual(picked, ['input'])
  tree = draw(ToolLogSheet, { ...props, tab: 'input' })
  assert.equal(one(tree, 'Segmented').props.value, 'input')
  assert.equal(one(tree, 'FlatList').props.data.length, 40)
  action(tree, 'Copy').props.onPress()
  assert.deepEqual(copied, [input])
  assert.equal(one(tree, 'ScrollView').props.horizontal, true)
  action(tree, 'Wrap').props.onPress()
  tree = draw(ToolLogSheet, { ...props, tab: 'input' })
  assert.equal(one(tree, 'ScrollView'), undefined)
  assert.equal(action(tree, 'Wrap').props.selected, true)
  // A call with no input has one thing to show, so no tabs.
  assert.equal(one(draw(ToolLogSheet, sheet({ input: undefined })), 'Segmented'), undefined)
})

test('Wrap is one choice for every log, and is still on after the app restarts', () => {
  const saved = { wrap: false }
  const app = load(saved)
  const log = (draw, LogBody, props) =>
    draw((given) => ({ children: [LogBody(given)] }), {
      tab: 'output',
      onTab() {},
      output: 'one',
      complete: true,
      failed: false,
      empty: '',
      ...props,
    })
  const wraps = (tree) => action(tree, 'Wrap').props.selected && !one(tree, 'ScrollView')
  action(app.draw(app.ToolLogSheet, sheet({ title: 'First tool' })), 'Wrap').props.onPress()
  assert.equal(saved.wrap, true)
  // A background command's log, newly opened in the running app, then after a restart.
  app.reopen()
  for (const { draw, LogBody } of [app, load(saved)]) {
    assert.ok(wraps(log(draw, LogBody, { output: 'another log', follow: true })))
  }
  const restarted = load(saved)
  action(restarted.draw(restarted.ToolLogSheet, sheet()), 'Wrap').props.onPress()
  assert.equal(saved.wrap, false)
  assert.ok(!wraps(restarted.draw(restarted.ToolLogSheet, sheet())))
})

test('a shared choice tells everything showing it, until that closes', () => {
  let subscribe
  const { deviceFlag } = run(compile('../src/runtime/deviceFlag.ts'), () => ({
    useSyncExternalStore: (listen, snapshot) => ((subscribe = listen), snapshot()),
  }))
  const flag = deviceFlag(
    () => false,
    () => {},
  )
  assert.equal(flag.useValue(), false)
  const told = []
  const close = subscribe(() => told.push('first'))
  subscribe(() => told.push('second'))
  flag.set(true)
  assert.equal(flag.useValue(), true)
  close()
  flag.set(false)
  assert.deepEqual(told, ['first', 'second', 'second'])
})

test('a shortened copy says that it is one', () => {
  const { ToolLogSheet, draw } = load()
  const tree = draw(ToolLogSheet, sheet({ output: { parts: [{ text: 'start…' }], shortened: true } }))
  assert.ok(words(tree).includes('Only a shortened copy of this output was saved.'))
})

/** An opened call's parts, each drawn, with what a tap opened and a long press copied. */
function opened(props) {
  const { ToolBlock, toolLogParts, draw } = load()
  const calls = []
  const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_all, key) => values[key])
  const parts = Array.from(
    toolLogParts({
      output: { parts: [] },
      failed: false,
      say,
      onOpen: (tab) => calls.push(`open ${tab}`),
      onCopy: (tab) => calls.push(`copy ${tab}`),
      ...props,
    }),
  ).filter(Boolean)
  const block = draw(ToolBlock, { empty: 'No output', children: parts })
  return { block, calls, parts: parts.map((part) => ({ ...part.props, tree: draw(part.type, part.props) })) }
}
const showAll = (tree) => one(tree, 'ShowAll')

test('an opened call shows the start of each part, with one control for the rest only where lines are hidden', () => {
  const { parts, calls } = opened({ ask: { command: 'a\nb\nc\nd', fields: [] }, output: brief, summary: 'line 1…' })
  assert.deepEqual(
    [...parts.map((part) => showAll(part.tree).props.label)],
    ['Show all 4 lines', 'Show all 2000 lines'],
  )
  assert.equal(parts[0].preview.text, 'a\nb\nc')
  assert.equal(parts[1].preview.text.split('\n').length, 6)
  for (const part of parts) showAll(part.tree).props.onPress()
  // Copy has no button on screen: a long press, or a screen reader's action, copies the whole.
  const text = all(parts[1].tree, (node) => node.props?.onLongPress)[0]
  text.props.onLongPress()
  text.props.onAccessibilityAction()
  assert.deepEqual(calls, ['open input', 'open output', 'copy output', 'copy output'])
  const short = opened({ ask: { command: 'ls', fields: [] }, output: { parts: [{ text: 'a\nb' }] } })
  assert.deepEqual(
    short.parts.map((part) => showAll(part.tree)),
    [undefined, undefined],
  )
})

test('code keeps its lines and scrolls sideways, sentences wrap, and a command never does', () => {
  const sentence = 'The server it started is still running in the background, and it will stop by itself in a while.'
  const { parts } = opened({
    ask: { command: `echo ${sentence}`, fields: [] },
    output: { parts: [{ text: sentence }] },
  })
  assert.ok(one(parts[0].tree, 'SidewaysScroll'))
  assert.equal(one(parts[1].tree, 'SidewaysScroll'), undefined)
  const code = opened({ output: { parts: [{ text: 'const a = 1' }] } }).parts[0]
  assert.ok(one(code.tree, 'SidewaysScroll').props.directionalLockEnabled)
})

test('a failure shows how it ended first, in plain colour, and its whole output still opens', () => {
  const { parts } = opened({
    output: { parts: [{ text: 'start\nmiddle\nend' }] },
    summary: 'Exit code 1\nend',
    failed: true,
  })
  assert.equal(parts[0].preview.text, 'Exit code 1\nend')
  assert.equal(all(parts[0].tree, (node) => node.type === 'T' && node.props.tone === 'bad').length, 0)
  assert.ok(showAll(parts[0].tree))
})

test('a call that printed nothing has no empty part; one with nothing at all says so', () => {
  assert.equal(opened({ ask: { command: 'true', fields: [] } }).parts.length, 1)
  const { parts, block } = opened({})
  assert.equal(parts.length, 0)
  assert.ok(words(block).includes('No output'))
})

test("a call's fields are named on their own lines, with Show all only when some are cut", () => {
  const few = opened({ ask: { fields: [{ name: 'File path', value: 'a.ts' }] } }).parts[0]
  assert.ok(words(few.tree).includes('File path'))
  assert.equal(showAll(few.tree), undefined)
  const many = opened({ ask: { fields: Array.from({ length: 9 }, (_, at) => ({ name: `F${at}`, value: 'x' })) } })
  showAll(many.parts[0].tree).props.onPress()
  assert.deepEqual(many.calls, ['open input'])
})

test('a thread row carries the command as it ran and everything the call saved', () => {
  const text = `${'x'.repeat(900)}\nlast`
  const rows = transcript([
    {
      kind: 'tool-use',
      toolUseId: 'b1',
      name: 'Bash',
      summary: 'cd app',
      input: '{"command":"cd app\\npnpm test","description":"Run tests"}',
    },
    {
      kind: 'tool-result',
      toolUseId: 'b1',
      isError: false,
      summary: `${'x'.repeat(400)}…`,
      content: [{ type: 'text', text }],
    },
  ])
  const row = rows.find((item) => item.kind === 'tool')
  assert.equal(row.input, 'cd app\npnpm test')
  assert.deepEqual({ ...row.ask, fields: [...row.ask.fields] }, { command: 'cd app\npnpm test', fields: [] })
  assert.deepEqual(row.output, { parts: [{ text }] })
})

test('a log still being written opens at its end and follows it, until the person scrolls up', () => {
  const { LogBody, draw } = load()
  const props = {
    tab: 'output',
    onTab() {},
    output: 'one\ntwo',
    complete: true,
    failed: false,
    empty: '',
    follow: true,
  }
  const wrapped = (more = {}) => draw((given) => ({ children: [LogBody(given)] }), { ...props, ...more })
  const list = (more) => one(wrapped(more), 'FlatList')
  const moved = []
  const view = list()
  view.props.ref.current = { scrollToEnd: (options) => moved.push(options.animated) }
  const at = (y) => ({
    nativeEvent: { contentOffset: { y }, contentSize: { height: 1000 }, layoutMeasurement: { height: 400 } },
  })
  view.props.onContentSizeChange()
  assert.deepEqual(moved, [false])
  view.props.onScroll(at(100))
  list({ output: 'one\ntwo\nthree' }).props.onContentSizeChange()
  assert.equal(moved.length, 1, 'reading earlier output is not interrupted')
  view.props.onScroll(at(590))
  list().props.onContentSizeChange()
  assert.equal(moved.length, 2)
  // A finished log opens at its start and stays where it is.
  list({ follow: false }).props.onContentSizeChange()
  assert.equal(moved.length, 2)
})

test('addresses and file paths in a command’s output open when tapped, and its Stop sits under the log', () => {
  const { LogBody, draw } = load()
  const opened = []
  const tree = draw((given) => ({ children: [LogBody(given)] }), {
    tab: 'output',
    onTab() {},
    output: 'Local: http://localhost:3000/ ready',
    complete: true,
    failed: false,
    empty: '',
    onLink: (kind, text) => opened.push([kind, text]),
    children: { type: 'Stop', props: {}, children: [] },
  })
  const row = one(tree, 'FlatList').props.renderItem({ item: { text: 'Local: http://localhost:3000/ ready', line: 1 } })
  const link = all(row, (node) => node.props?.accessibilityRole === 'link')[0]
  assert.deepEqual(link.children, ['http://localhost:3000/'])
  link.props.onPress()
  assert.deepEqual(opened, [['url', 'http://localhost:3000/']])
  assert.ok(words(row).join('').includes('Local: '))
  assert.ok(one(tree, 'Stop'))
})

/** Each coloured row of a drawn tree, its text and whether any of it has a colour. */
const colored = (tree) =>
  all(tree, (node) => node.type === 'CodeTokens').map(({ props }) => ({
    text: props.tokens.map((token) => token.text).join(''),
    colored: props.tokens.some((token) => token.scope),
  }))
/** Draws the parts of a call and the components in them. */
const drawParts = (component, props) => {
  const expand = (node) => {
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return expand(node.type(node.props.children ? node.props : { ...node.props }))
    if (Array.isArray(node)) return { type: 'list', props: {}, children: node.map(expand) }
    return { ...node, children: (node.children ?? []).map(expand) }
  }
  const say = (text) => text
  return component.draw(() => ({
    type: 'parts',
    props: {},
    children: component
      .toolLogParts({ output: { parts: [] }, failed: false, say, onCopy() {}, onOpen() {}, ...props })
      .map(expand),
  }))
}

test('an opened call colours a command, JSON, code its file names, a file it read and a diff, and leaves words plain', () => {
  const parts = (props) => {
    const component = load()
    return colored(drawParts(component, props)).filter((row) => row.colored)
  }
  const output = (text) => ({ parts: [{ text }] })
  assert.equal(parts({ ask: { command: 'echo "a"', fields: [] } })[0].text, 'echo "a"')
  assert.ok(parts({ ask: toolLog.toolAsk('[{"a":1}]', false) }).length)
  const write = toolLog.toolAsk('{"file_path":"a.py","content":"def a(): pass"}', false)
  assert.equal(parts({ ask: write }).at(-1).text, 'def a(): pass')
  // The path has its own line on the phone, so the field that names it is not among those drawn.
  assert.equal(parts({ ask: { fields: write.fields.slice(1) }, file: 'a.py' }).length, 1)
  assert.equal(parts({ output: output('12→const a = 1'), file: 'a.ts', read: true })[0].text, '12→const a = 1')
  assert.ok(parts({ output: output('{"ok": true}') }).length)
  assert.ok(parts({ output: output('@@ -1 +1 @@\n-old\n+new') }).length)
  // Words, an output that only looks like JSON, a failure and a file of prose.
  assert.equal(parts({ ask: toolLog.toolAsk('{"prompt":"const a = 1"}', false) }).length, 0)
  assert.equal(parts({ output: output('{"ok": tr') }).length, 0)
  assert.equal(parts({ output: output('{"ok": true}'), failed: true }).length, 0)
  assert.equal(parts({ output: output('1→const a'), file: 'a.md', read: true }).length, 0)
})

test('the whole input is coloured line by line as it is laid out, and copied exactly as it was given', () => {
  const { ToolLogSheet, draw, copied } = load()
  const input = '[{"name":"a"},{"name":"b"}]'
  const tree = draw(ToolLogSheet, sheet({ tab: 'input', input, ask: toolLog.toolAsk(input, false) }))
  const list = one(tree, 'FlatList').props
  const rows = list.data.map((item, index) => list.renderItem({ item, index }))
  assert.equal(rows.length, 8)
  assert.deepEqual(
    colored({ type: 'rows', props: {}, children: rows }).map((row) => row.text),
    list.data.map((item) => item.text),
  )
  action(tree, 'Copy').props.onPress()
  assert.deepEqual(copied, [input])
})

test('a very long input stays plain, and so does a line cut over several rows', () => {
  assert.equal(highlight.highlightSections([{ text: 'echo a\n'.repeat(2_000), language: 'sh' }]), null)
  const { ToolLogSheet, draw } = load()
  const input = `echo "${'x'.repeat(1_500)}"\necho "b"`
  const tree = draw(ToolLogSheet, sheet({ tab: 'input', input, ask: { command: input, fields: [] } }))
  const list = one(tree, 'FlatList').props
  const rows = list.data.map((item, index) => list.renderItem({ item, index }))
  assert.deepEqual(
    colored({ type: 'rows', props: {}, children: rows }).map((row) => row.text),
    ['echo "b"'],
  )
})
