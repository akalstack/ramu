import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as terminalLinks from '../../../packages/shared/src/workspace/terminalLinks.ts'
import * as toolLog from '../../../packages/shared/src/chat/toolLog.ts'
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
        './Code': { CodeTokens: 'CodeTokens', highlightLines: () => null },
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

test('previews cut long text to 3 and 6 lines and open on their own tab, and show short text whole', () => {
  const { ToolLogPreview, draw } = load()
  const opened = []
  const preview = (props) => {
    const tree = draw(ToolLogPreview, { failed: false, running: false, onOpen: (tab) => opened.push(tab), ...props })
    return all(tree, (node) => node.type?.name === 'LogPreview')
  }
  const [input, output] = preview({ ask: { command: 'a\nb\nc\nd', fields: [] }, output: brief, summary: 'line 1…' })
  assert.deepEqual([input.props.lines, output.props.lines], [3, 6])
  assert.deepEqual([input.props.long, output.props.long], [true, true])
  assert.deepEqual([input.props.count, output.props.count], [4, 2000])
  input.props.onOpen()
  output.props.onOpen()
  assert.deepEqual(opened, ['input', 'output'])
  assert.equal(input.props.command, true)
  const short = preview({ ask: { command: 'ls', fields: [] }, output: { parts: [{ text: 'a\nb' }] }, summary: 'a\nb' })
  assert.deepEqual(
    short.map((section) => section.props.long),
    [false, false],
  )
  // A failure shows its exit code and end; its whole output still opens.
  const [failure] = preview({
    output: { parts: [{ text: 'start\nmiddle\nend' }] },
    summary: 'Exit code 1\nend',
    failed: true,
  })
  assert.equal(failure.props.text, 'Exit code 1\nend')
  assert.equal(failure.props.long, true)
  // An object's fields are named on their own lines, and a tap on them opens the whole input.
  const fields = all(
    draw(ToolLogPreview, {
      ask: { fields: [{ name: 'File path', value: 'a.ts' }] },
      output: { parts: [] },
      failed: false,
      running: false,
      onOpen: (tab) => opened.push(tab),
    }),
    (node) => node.type?.name === 'FieldsPreview',
  )[0]
  fields.props.onOpen()
  assert.equal(opened.at(-1), 'input')
  // Nothing to open yet.
  assert.equal(preview({ output: { parts: [] }, running: true })[0].props.text, 'Running…')
  assert.equal(preview({ output: { parts: [] } })[0].props.long, false)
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
