import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const waitingOutbox = appModule('runtime/waitingOutbox')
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
        if (id === '@ramu/shared/systemErrors') return { plainSystemError: () => null }
        if (id === '../runtime/messageUploads') return { uploadsLeft: () => [] }
        if (id === '@ramu/shared/outbox') return { uploadStep: () => null }
        if (id === 'react') return { useState: () => [false, setState], useEffect() {} }
        if (id === 'react-native' && Object.keys(native).length) return native
        if (id === '../runtime/store')
          return {
            useStore: () => ({
              language: 'en',
              outbox: [],
              computers: [{ id: 'host', status: online ? 'online' : 'offline' }],
              isOnline: () => online,
            }),
          }
        if (id === '../theme') return { useTheme: () => ({ c: {} }), radius: {}, space: {}, font: {} }
        if (id === '../i18n') return { useT: () => ({}), useSay: () => fill }
        // What the host's copy shows: the message without the context Ramu sent with it.
        if (id === '../runtime/transcript')
          return { visibleText: (text) => text.replace(/\n<ramu-context>[\s\S]*$/, '') }
        if (id === '../runtime/waitingOutbox') return waitingOutbox
        if (id === '../runtime/useSendsLasting') return { useSendsLasting() {} }
        return new Proxy({}, { get: (_, key) => key })
      },
    },
  )
  return module.exports
}
function footer(online, state = 'sending', setState) {
  return load({ online, setState }).OutboxFooter({
    item: { id: 'a', computerId: 'host', text: 'Hello', state, mode: 'send', createdAt: 1_700_000_000_000 },
    computer: 'Mac',
    onEdit() {},
  })
}
const words = (node) =>
  !node || typeof node !== 'object' ? String(node ?? '') : [node.props?.children].flat(Infinity).map(words).join('')

test('a message on its way has the sent message’s own footer: its time and Copy, nothing to cancel', () => {
  for (const tree of [footer(true), footer(false, 'accepted')]) {
    assert.equal(tree.type, 'MessageFooter')
    assert.equal(tree.props.end, true)
    assert.equal(tree.props.at, 1_700_000_000_000)
    assert.equal(tree.props.status, undefined)
  }
})

test('one held on the phone says why in the same footer line, which offers cancel', () => {
  const tree = footer(false, 'waiting')
  // The same footer row as the sent message, so its bubble's bottom stays where it is when it goes out.
  assert.equal(tree.type, 'MessageFooter')
  const [cancel] = tree.props.status.props.children
  assert.equal(cancel.props.accessibilityRole, 'button')
  assert.equal(cancel.props.accessibilityLabel, 'Waiting to send: Hello. Tap to cancel')
  const [, line, action] = cancel.props.children
  // One line: a long host name is cut short instead of growing the row, and Cancel is apart so it is never cut.
  assert.equal(line.props.numberOfLines, 1)
  assert.equal(words(line), 'Sends when Mac is back')
  assert.match(words(action), /^· ?Cancel$/)
})

test('a delivery in doubt is one line, stays cancellable and keeps its reason under Details', () => {
  for (const state of ['uncertain', 'refused']) {
    const shown = []
    const tree = load({
      native: { Alert: { alert: (...args) => shown.push(args) }, Pressable: 'Pressable', View: 'View' },
    }).OutboxFooter({
      item: { id: 'a', text: 'Hello', state, mode: 'send', error: 'Archived. Restore it first.' },
      computer: 'Mac',
      onEdit() {},
    })
    const [cancel, details] = tree.props.status.props.children
    assert.equal(cancel.props.accessibilityRole, 'button')
    assert.equal(cancel.props.children[1].props.numberOfLines, 1)
    assert.equal(details.props.title, 'Details')
    details.props.onPress()
    assert.match(shown[0][1], /Archived\. Restore it first\./)
  }
})

test('only what needs the person reads as waiting', () => {
  const { outboxDelivering } = waitingOutbox
  const item = { state: 'waiting' }
  assert.equal(outboxDelivering(item, 'online', false), true)
  assert.equal(outboxDelivering(item, 'offline', false), false)
  assert.equal(outboxDelivering({ ...item, held: true }, 'online', false), false)
  assert.equal(outboxDelivering(item, 'online', true), false)
  assert.equal(outboxDelivering({ state: 'accepted' }, 'offline', true), true)
  assert.equal(outboxDelivering({ state: 'uncertain' }, 'online', false), false)
})

test('a message sent again by itself says so from one try to the next', () => {
  for (const state of ['uncertain', 'waiting', 'sending']) {
    const line = load().OutboxFooter({
      item: { id: 'a', text: 'Hello', state, mode: 'send', createdAt: 1, failedAt: 2, once: true, resent: 1 },
      computer: 'Mac',
      onEdit() {},
    }).props.status.props.children[0].props.children[1]
    assert.equal(words(line), 'Trying again')
  }
})

test('the new thread screen draws its message as the sent message’s bubble', () => {
  const wrapped = load().SentBubble({ text: 'Hello\n<ramu-context>open files</ramu-context>' })
  // Inside the sent message's own actions, so on iOS its words are laid out as selectable text, as the host's copy is.
  assert.equal(wrapped.type, 'MessageActions')
  assert.equal(wrapped.props.from, 'user')
  const sent = wrapped.props.children
  // The bubble the host's copy is drawn with, given the words that copy will show, so the swap changes nothing.
  assert.equal(sent.type, 'UserBubble')
  assert.equal(sent.props.text, 'Hello')
  const photo = { id: 'a1', name: 'photo.jpg', mimeType: 'image/jpeg', size: 10 }
  const withFile = load().SentBubble({ text: '', files: [photo], computerId: 'host' }).props.children
  assert.deepEqual(withFile.props.attachments, [photo])
  assert.equal(withFile.props.computerId, 'host')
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
      { id: 'm1', kind: 'message', text: 'Hello', state: 'waiting' },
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
