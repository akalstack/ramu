import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const NOW = 1_800_000_000_000
const minutes = (count) => NOW - count * 60_000

/** Draws an activity's layout as plain objects, at a fixed time, as the extension does on each update. */
function draw(file, props) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../src/activities/${file}.tsx`, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  )
  const element = (type, { children, ...rest }) => ({ type, props: rest, children: [children].flat(Infinity) })
  const named = new Proxy({}, { get: (_target, name) => name })
  const modifiers = new Proxy({}, { get: (_target, name) => (value) => ({ name, value }) })
  let layout
  class FixedDate extends Date {
    static now = () => NOW
  }
  runInNewContext(outputText, {
    exports: {},
    Date: FixedDate,
    require: (id) =>
      id === 'react/jsx-runtime'
        ? { jsx: element, jsxs: element }
        : id === '@expo/ui/swift-ui'
          ? named
          : id === '@expo/ui/swift-ui/modifiers'
            ? modifiers
            : { createLiveActivity: (_name, view) => (layout = view) },
  })
  return layout(props, { colorScheme: 'dark' })
}

const find = (node, match) =>
  !node || typeof node !== 'object'
    ? undefined
    : match(node)
      ? node
      : node.children?.map((child) => find(child, match)).find(Boolean)
const timerWidth = (layout) =>
  find(layout.compactTrailing, (node) => node.props?.dateStyle === 'timer')?.props.modifiers.find(
    (modifier) => modifier.name === 'frame',
  ).value.width

const activities = {
  WorkActivity: (startedAt) => ({ startedAt, tone: 'working', running: 1, waiting: 0, locale: 'en' }),
  PageRunActivity: (startedAt) => ({
    startedAt,
    phase: 'running',
    page: 'Page',
    run: 'Run',
    step: 'Step',
    locale: 'en',
  }),
}

for (const [file, props] of Object.entries(activities))
  test(`${file}: the Dynamic Island's timer is narrow under ten minutes and has room for "59:59" before it needs it`, () => {
    const width = (startedAt) => timerWidth(draw(file, props(startedAt)))
    assert.equal(width(minutes(1.5)), 29)
    assert.equal(width(minutes(8.9)), 29)
    assert.equal(width(minutes(9)), 37)
    assert.equal(width(minutes(75)), 37)
  })

test('the Dynamic Island gives the timer no room once the work is waiting for you', () => {
  const layout = draw('WorkActivity', { ...activities.WorkActivity(minutes(1)), tone: 'attention', waiting: 2 })
  assert.equal(timerWidth(layout), undefined)
})

test('the time stands still while all the work waits for room', () => {
  const layout = draw('WorkActivity', { ...activities.WorkActivity(minutes(1)), still: '14m 37s' })
  assert.equal(timerWidth(layout), undefined)
  assert.equal(
    find(layout, (node) => node.props?.dateStyle === 'timer'),
    undefined,
  )
  assert.ok(find(layout.expandedTrailing, (node) => node.children?.includes('14m 37s')))
})
