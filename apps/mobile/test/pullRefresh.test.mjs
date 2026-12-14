import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)

/** The control drawn with its one state and effect run by hand, and its timer fired by the test. */
function pullRefresh() {
  const code = ts.transpileModule(readFileSync(new URL('../src/components/PullRefresh.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  let expired = false
  let effect
  let deps
  let cleanup
  let timer = null
  const mocks = {
    react: {
      useState: () => [expired, (next) => void (expired = next)],
      useEffect: (run, next) => {
        if (deps?.[0] !== next[0]) effect = run
        deps = next
      },
    },
    'react-native': { RefreshControl: 'RefreshControl' },
    '../theme': { useTheme: () => ({ c: { text2: 'grey' } }) },
  }
  const module = { exports: {} }
  runInNewContext(code, {
    exports: module.exports,
    module,
    require: (id) => mocks[id] ?? require(id),
    setTimeout: (run) => (timer = run),
    clearTimeout: () => (timer = null),
  })
  const draw = (props) => {
    const render = () => module.exports.PullRefresh(props).props
    render()
    if (effect) {
      cleanup?.()
      cleanup = effect()
      effect = undefined
    }
    return render()
  }
  return { draw, wait: () => timer?.() }
}

test('a pull that never answers stops spinning, and the next one spins again', () => {
  const { draw, wait } = pullRefresh()
  const onRefresh = () => {}
  assert.equal(draw({ refreshing: true, onRefresh }).refreshing, true)
  wait()
  assert.equal(draw({ refreshing: true, onRefresh }).refreshing, false)
  assert.equal(draw({ refreshing: false, onRefresh }).refreshing, false)
  assert.equal(draw({ refreshing: true, onRefresh }).refreshing, true)
})

test("what the scroll view adds to the control reaches the platform's", () => {
  // Android wraps the scroll view in the control, passing it as children with a style.
  const props = pullRefresh().draw({ refreshing: false, style: { flex: 1 }, children: 'list' })
  assert.equal(props.children, 'list')
  assert.deepEqual(props.style, { flex: 1 })
  assert.equal(props.tintColor, 'grey')
})
