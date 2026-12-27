import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(path, modules = {}) {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    { exports: module.exports, require: (id) => modules[id] ?? (id === 'react/jsx-runtime' ? require(id) : {}) },
  )
  return module.exports
}
const { sendAllChoice } = load('../../../packages/shared/src/chat/queueActions.ts')

for (const os of ['ios', 'android'])
  test(`${os}: a press does what the label said when the finger came down, and the button keeps its place`, () => {
    const ref = { current: null }
    const { SendAll } = load('../src/components/SendAll.tsx', {
      react: { useRef: () => ref },
      'react-native': { Platform: { OS: os }, View: 'View' },
      '@react-native-menu/menu': { MenuView: 'MenuView' },
      '../icons': { ChevronDown: 'ChevronDown' },
      '../i18n': { useSay: () => (text) => text },
      '../theme': { space: { s: 8 }, useTheme: () => ({ c: {} }) },
      './ui': { Button: 'Button', tap() {} },
    })
    const sent = []
    const draw = (running) =>
      SendAll({
        choice: sendAllChoice({ running, paused: false, steers: true }),
        onSend: (kind) => sent.push(kind),
      }).props.children
    const [steer, menu] = draw(true)
    assert.equal(steer.props.title, 'Steer all')
    assert.equal(menu.props.actions[0].title, 'Send all now')
    menu.props.onPressAction()
    // The turn ends between the finger coming down and lifting.
    steer.props.onPressIn()
    const [send, gap] = draw(false)
    assert.equal(send.props.title, 'Send all')
    send.props.onPress()
    // A screen reader's press has no finger; it does what the label says.
    send.props.onPress()
    assert.deepEqual(sent, ['send', 'steer', 'send'])
    assert.equal(gap.props.style.width, menu.props.children.props.style.width)
  })
