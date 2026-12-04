import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key]))
function load({ online = true, setState = () => {}, native = {} } = {}) {
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/Outbox.tsx', import.meta.url), 'utf8')
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      exports: module.exports,
      require: (id) => {
        if (id === 'react/jsx-runtime') return require(id)
        if (id === 'react') return { useState: () => [false, setState], useEffect() {} }
        if (id === 'react-native' && Object.keys(native).length) return native
        if (id === '../runtime/store') return { useStore: () => ({ language: 'en', isOnline: () => online }) }
        if (id === '../theme') return { useTheme: () => ({ c: {} }), radius: {}, space: {}, font: {} }
        if (id === '../i18n') return { useT: () => ({}), useSay: () => fill }
        // What the host's copy shows: the message without the context Ramu sent with it.
        if (id === '../runtime/transcript')
          return { visibleText: (text) => text.replace(/\n<ramu-context>[\s\S]*$/, '') }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  return module.exports
}
function pending(online, state = 'sending', setState) {
  return load({ online, setState }).PendingBubble({
    item: { id: 'a', text: 'Hello', state, createdAt: 1_700_000_000_000 },
    computer: 'Mac',
    onEdit() {},
  }).props.children
}
const bubble = (...args) => pending(...args)[0]

test('delivery shows the complete submitted text immediately without offering an ineffective cancel', () => {
  const tree = bubble(true)
  assert.equal(tree.props.disabled, true)
  assert.equal(tree.props.accessibilityLabel, 'Sending: Hello')
  // Drawn as the sent message will be, so the swap does not move the transcript.
  assert.equal(tree.props.children[0].props.text, 'Hello')
  assert.equal(tree.props.children[0].props.waiting, false)
  // On its way it reads as the sent message: no status words under the bubble.
  assert.equal(tree.props.children[1], null)
})

test('offline and uncertain messages remain available to review or cancel', () => {
  for (const tree of [bubble(false, 'waiting'), bubble(true, 'uncertain'), bubble(true, 'refused')]) {
    assert.equal(tree.props.disabled, false)
    assert.equal(tree.props.accessibilityRole, 'button')
  }
})

test('acknowledged delivery stays visible as sent while the phone reconnects', () => {
  const tree = bubble(false, 'accepted')
  assert.equal(tree.props.disabled, true)
  assert.equal(tree.props.children[0].props.text, 'Hello')
  assert.equal(tree.props.children[1], null)
})

test('a message held on the phone is marked as waiting', () => {
  assert.equal(bubble(false, 'waiting').props.children[0].props.waiting, true)
})

test('a message on its way is the sent message’s own bubble and footer, with the time it was sent', () => {
  const wrapped = load().SentBubble({ text: 'Hello\n<ramu-context>open files</ramu-context>' })
  // Inside the sent message's own actions, so on iOS its words are laid out as selectable text, as the host's copy is.
  assert.equal(wrapped.type, 'MessageActions')
  assert.equal(wrapped.props.from, 'user')
  const sent = wrapped.props.children
  // The bubble the host's copy is drawn with, given the words that copy will show, so the swap changes nothing.
  assert.equal(sent.type, 'UserBubble')
  assert.equal(sent.props.text, 'Hello')
  // The files sent with it show at once, from this phone's own copy, as the host's copy will draw them.
  const photo = { id: 'a1', name: 'photo.jpg', mimeType: 'image/jpeg', size: 10 }
  const withFile = load().SentBubble({ text: '', files: [photo], computerId: 'host' }).props.children
  assert.deepEqual(withFile.props.attachments, [photo])
  assert.equal(withFile.props.computerId, 'host')
  const footer = pending(true)[1]
  assert.equal(footer.props.at, 1_700_000_000_000)
  assert.equal(footer.props.status, undefined)
  // Held on the phone, it says why under the bubble instead.
  assert.equal(pending(false, 'waiting')[1], null)
})

for (const os of ['ios', 'android']) {
  test(`${os}: cancelling a queued message offers edit in place, delete and keep in the phone's language`, () => {
    const shown = []
    const ran = []
    const native = {
      Platform: { OS: os },
      ActionSheetIOS: { showActionSheetWithOptions: (options, pick) => shown.push({ options, pick }) },
      Alert: { alert: (title, message, buttons) => shown.push({ title, buttons }) },
      Pressable: 'Pressable',
      View: 'View',
    }
    const say = (text) => `id:${text}`
    load({ native }).confirmCancel(
      { id: 'm1', kind: 'message', state: 'waiting' },
      (item) => ran.push(`edit:${item.id}`),
      (id) => (ran.push(`cancel:${id}`), 'draft'),
      say,
    )
    if (os === 'ios') {
      const [{ options, pick }] = shown
      assert.deepEqual(Array.from(options.options), ['id:Edit message', 'id:Delete', 'id:Keep'])
      assert.equal(options.title, 'id:Cancel this message?')
      assert.equal(options.destructiveButtonIndex, 1)
      assert.equal(options.cancelButtonIndex, 2)
      pick(0)
      pick(2)
    } else {
      const [{ title, buttons }] = shown
      assert.equal(title, 'id:Cancel this message?')
      assert.deepEqual(
        Array.from(buttons, (button) => button.text),
        ['id:Keep', 'id:Edit message', 'id:Delete'],
      )
      assert.equal(buttons[2].style, 'destructive')
      buttons[1].onPress()
    }
    // Edit opens the message where it is: it is not taken out of the outbox and sent again as a new one.
    assert.deepEqual(ran, ['edit:m1'])
  })
}
