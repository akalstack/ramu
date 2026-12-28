import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
function load(path, mocks) {
  const module = { exports: {} }
  new Function(
    'exports',
    'require',
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
  )(module.exports, (id) =>
    id in mocks
      ? mocks[id]
      : id.startsWith('@ramu/shared/')
        ? sharedModule(id.slice('@ramu/shared/'.length))
        : require(id),
  )
  return module.exports
}

/** The hook over a small React: state, refs and effects kept by call order, rendered again until settled. */
function editor(queue) {
  const slots = []
  let cursor = 0
  let dirty = false
  let effects = []
  const react = {
    useRef: (initial) => (slots[cursor++] ??= { current: initial }),
    useState(initial) {
      const i = cursor++
      slots[i] ??= { value: initial }
      return [slots[i].value, (value) => ((slots[i].value = value), (dirty = true))]
    },
    useEffect(run, deps) {
      const i = cursor++
      const before = slots[i]
      if (before && deps.every((value, n) => Object.is(value, before.deps[n]))) return
      slots[i] = { deps, cleanup: before?.cleanup }
      effects.push(() => (slots[i].cleanup = run()))
    },
  }
  const { useQueuedEdit } = load('../src/components/queuedEdit.ts', { react })
  const box = { calls: [], notices: [], drafts: { chat: 'half typed' }, queue, taken: true, current: null }
  const props = {
    draftKey: 'chat',
    onPhone: () => false,
    drafts: () => box.drafts,
    setDraft: (key, text) => (box.drafts = { ...box.drafts, [key]: text }),
    hold: (id, held) => box.calls.push(['hold', id, held]),
    save: async (...args) => (box.calls.push(['save', ...args]), box.taken),
    notify: (notice) => box.notices.push(notice),
  }
  box.render = () => {
    do {
      dirty = false
      cursor = 0
      effects = []
      box.current = useQueuedEdit({ ...props, queue: box.queue })
      effects.forEach((run) => run())
    } while (dirty)
    return box.current
  }
  box.typed = () => box.drafts[box.current.draftKey] ?? ''
  box.leave = () => slots.forEach((slot) => typeof slot?.cleanup === 'function' && slot.cleanup())
  return box
}

const CONTEXT = '\n\n<ramu-context>\nopen files\n</ramu-context>'
const steer = { id: 'm', text: `old words${CONTEXT}`, mode: 'steer' }
const opened = (message = steer) => {
  const box = editor([message])
  box.render().open(message)
  box.render()
  return box
}
const type = (box, text) => (box.drafts = { ...box.drafts, [box.current.draftKey]: text })

test('a steer is held while open, saved in its place and leaves the chat’s own draft alone', async () => {
  const box = opened()
  assert.deepEqual(box.current.edit, { id: 'm', kind: 'steer' })
  assert.equal(box.typed(), 'old words')
  box.queue = [{ ...steer, held: true }]
  box.render().submit('new words')
  await Promise.resolve()
  box.render()
  assert.deepEqual(box.calls, [
    ['hold', 'm', true],
    ['save', 'm', `new words${CONTEXT}`, undefined],
  ])
  assert.equal(box.current.edit, null)
  assert.equal(box.typed(), 'half typed')
})

test('cancelling, or leaving the chat, lets the message go as it was', () => {
  const cancelled = opened()
  cancelled.current.cancel()
  assert.deepEqual(cancelled.calls.at(-1), ['hold', 'm', false])
  const left = opened()
  left.leave()
  assert.deepEqual(left.calls.at(-1), ['hold', 'm', false])
})

test('a message the agent took first says so and keeps what was changed', () => {
  const box = opened()
  type(box, 'new words')
  box.queue = []
  box.render()
  assert.equal(box.current.edit, null)
  assert.equal(box.typed(), 'new words\n\nhalf typed')
  assert.match(box.notices[0], /already sent or removed\. Your changes are in the message box/)
})

test('a save the host refuses opens again, files included', async () => {
  const box = opened()
  box.taken = false
  const file = { id: 'a', name: 'a.txt', mimeType: 'text/plain', size: 1, path: '' }
  box.current.submit('new words', [file])
  await new Promise((resolve) => setTimeout(resolve, 0))
  box.render()
  assert.deepEqual(box.calls.at(-1), ['save', 'm', `new words${CONTEXT}`, ['a']])
  assert.equal(box.typed(), 'new words')
  assert.deepEqual(JSON.parse(box.drafts[`${box.current.draftKey}:attachments`]), [file])
})

test('another device’s save is not written over', () => {
  const box = opened({ ...steer, held: true })
  type(box, 'mine')
  box.queue = [{ ...steer, text: `theirs${CONTEXT}` }]
  box.render()
  assert.equal(box.typed(), 'mine\n\nhalf typed')
  assert.match(box.notices[0], /changed on another device/)
  assert.deepEqual(box.calls, [])
})

for (const os of ['ios', 'android']) {
  const footer = (message = {}, props = {}) => {
    const shown = []
    const ran = []
    const run = (name) => () => ran.push(name)
    const { PendingSteerFooter } = load('../src/components/PendingSteerFooter.tsx', {
      'react-native': {
        View: 'View',
        Platform: { OS: os },
        ActionSheetIOS: {
          showActionSheetWithOptions: ({ options }, pick) =>
            shown.push(...options.map((label, index) => ({ label, press: () => pick(index) }))),
        },
        Alert: {
          alert: (_title, _message, buttons) =>
            shown.push(...buttons.map(({ text, onPress }) => ({ label: text, press: onPress }))),
        },
      },
      '../icons': { Ellipsis: 'Ellipsis', Pencil: 'Pencil' },
      '../theme': { font: {}, space: {} },
      '../i18n': { useSay: () => (text) => text },
      '../runtime/transcript': { visibleText: (text) => text },
      './ui': { Button: 'Button', IconButton: 'IconButton', T: 'T', tap() {} },
      './Transcript': { MessageFooter: 'MessageFooter' },
    })
    const actions = ['onSendNow', 'onEdit', 'onRelease', 'onQueue', 'onCancel']
    const tree = PendingSteerFooter({
      message: { ...steer, ...message },
      ...Object.fromEntries(actions.map((name) => [name, run(name)])),
      ...props,
    })
    const [line, ...buttons] = tree.props.status.props.children.filter(Boolean)
    return { line, buttons, shown, ran, names: buttons.map((b) => b.props.title ?? b.props.label) }
  }

  test(`${os}: a waiting steer keeps Send now and Edit on one line and the rest under More actions`, () => {
    const { line, buttons, names, shown, ran } = footer()
    assert.equal(line.props.numberOfLines, 1)
    assert.deepEqual(names, ['Send now', 'Edit message', 'More actions'])
    buttons[1].props.onPress()
    buttons[2].props.onPress()
    assert.deepEqual(shown.map((entry) => entry.label).sort(), ['Cancel message', 'Keep', 'Move to the queue'])
    for (const entry of shown) entry.press?.()
    assert.deepEqual(ran.sort(), ['onCancel', 'onEdit', 'onQueue'])
  })

  test(`${os}: Send all now is the first of More actions where it is given, and the others keep their places`, () => {
    const sent = []
    const { buttons, shown, ran } = footer({}, { onSendAll: () => sent.push('all') })
    buttons[2].props.onPress()
    const named = (label) => shown.find((entry) => entry.label === label)
    named('Send all now').press()
    named('Move to the queue').press()
    named('Cancel message').press()
    assert.deepEqual(sent, ['all'])
    assert.deepEqual(ran, ['onQueue', 'onCancel'])
  })

  test(`${os}: one held by an edit elsewhere can be edited or released, one open here has no actions`, () => {
    const elsewhere = footer({ held: true })
    assert.equal(elsewhere.line.props.children, 'Held while editing')
    assert.deepEqual(elsewhere.names, ['Edit message', 'More actions'])
    elsewhere.buttons[1].props.onPress()
    assert.ok(elsewhere.shown.some((entry) => entry.label === 'Release message'))
    const here = footer({}, { editing: true })
    assert.equal(here.line.props.children, 'Held while editing')
    assert.equal(here.line.props.tone, 'accent')
    assert.deepEqual(here.names, [])
  })

  test(`${os}: Edit is not offered while sending, on another agent’s message, or without a host to act on`, () => {
    const none = {
      onSendNow: undefined,
      onEdit: undefined,
      onRelease: undefined,
      onQueue: undefined,
      onCancel: undefined,
    }
    assert.deepEqual(footer({ sending: true }).names, [])
    assert.deepEqual(footer({}, none).names, [])
    assert.ok(!footer({ from: { kind: 'thread-message' } }).names.includes('Edit message'))
  })
}
