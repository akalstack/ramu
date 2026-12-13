import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCEPTED_HOLD_MS,
  deliveryBaseline,
  deliveryVisible,
  editOutboxItem,
  holdOutboxItem,
  holdsQueue,
  outboxAsQueued,
  reconcileDelivered,
  toolImages,
} from '../src/runtime/transcript.ts'

const user = (text, id = 'event-1') => ({ kind: 'user', id, text, at: 1 })
const chat = (items = [], queue = []) => ({ id: 'thread', items, queue })
const outgoing = (history, state = 'accepted') => ({
  id: 'message',
  chatId: 'thread',
  text: 'Go',
  state,
  ...(state === 'accepted' ? { acceptedAt: Date.now() } : {}),
  deliveryBaseline: deliveryBaseline(history, 'Go'),
})

test('an acknowledgement retains the bubble until its host message is actually visible', () => {
  const before = chat()
  const item = outgoing(before)
  assert.deepEqual(reconcileDelivered([item], [before]), [item])
  const after = chat([user('Go')])
  assert.equal(deliveryVisible(item, after), true)
  assert.deepEqual(reconcileDelivered([item], [after]), [])
  assert.deepEqual(reconcileDelivered([item], []), [item])
})

test('stream-before-ack hides the duplicate without treating the mutation as settled', () => {
  const item = outgoing(chat(), 'sending')
  const after = chat([user('Go')])
  assert.equal(deliveryVisible(item, after), true)
  assert.deepEqual(reconcileDelivered([item], [after]), [item])
})

test('repeating the same message cannot acknowledge against its older occurrence or old queue entry', () => {
  const before = chat([user('Go')], [{ id: 'q1', text: 'Go' }])
  const item = outgoing(before)
  assert.equal(deliveryVisible(item, before), false)
  assert.equal(deliveryVisible(item, chat([...before.items, user('Go', 'event-2')], before.queue)), true)
  assert.equal(deliveryVisible(item, chat(before.items, [...before.queue, { id: 'q2', text: 'Go' }])), true)
})

test('persisted acknowledgements reconcile after restart without resending', () => {
  const saved = JSON.parse(JSON.stringify(outgoing(chat())))
  assert.deepEqual(reconcileDelivered([saved], [chat([user('Go')])]), [])
  assert.deepEqual(reconcileDelivered([saved], [chat()]), [saved])
})

test('uncertain delivery stays to review until the thread shows it, then stops holding the thread', () => {
  const item = outgoing(chat(), 'uncertain')
  assert.deepEqual(reconcileDelivered([item], [chat()]), [item])
  // A busy host took it after the phone gave up waiting: once it shows, nothing is left in doubt to hold later sends.
  const next = { ...outgoing(chat(), 'waiting'), id: 'next', text: 'Again' }
  assert.deepEqual(reconcileDelivered([item, next], [chat([user('Go')])]), [next])
})

test('host-added context does not block a confirmed queue handoff', () => {
  // An older host names its queue entries itself, as its history shows.
  const history = chat([user('Earlier')])
  const accepted = { ...outgoing(history), state: 'accepted' }
  const queued = [{ id: 'q', text: 'Go\n\n<ramu-context>files</ramu-context>' }]
  assert.equal(deliveryVisible(accepted, chat(history.items, queued)), true)
})

const named = (messageId, id = `event-${messageId}`) => ({ ...user('Go', id), messageId })

test('a message is delivered by its id, never by another one with the same words', () => {
  const item = outgoing(chat([named('earlier')]))
  assert.equal(deliveryVisible(item, chat([named('earlier'), named('elsewhere')])), false)
  assert.equal(deliveryVisible(item, chat([named('earlier')], [{ id: 'elsewhere', text: 'Go' }])), false)
  assert.equal(deliveryVisible(item, chat([named('earlier'), named('message')])), true)
  assert.equal(deliveryVisible(item, chat([named('earlier')], [{ id: 'message', text: 'Go' }])), true)
  // Steers the agent took together are one entry standing for each of them.
  assert.equal(deliveryVisible(item, chat([{ ...named('first'), mergedIds: ['message'] }])), true)
})

test('history read again after a reconnect still shows a message sent before it', () => {
  // The baseline counted an identical message; only the id says this copy is the one sent.
  const item = outgoing(chat([named('a'), named('b')]))
  assert.deepEqual(reconcileDelivered([item], [chat([named('message')])]), [])
})

test('an edited message that may have reached the host goes out under a new id', () => {
  const sent = { ...followUp('message', 'uncertain'), failedAt: 1 }
  const [edited] = editOutboxItem([sent], 'message', chat(), 'new words')
  assert.match(edited.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(deliveryVisible({ ...edited, deliveryBaseline: sent.deliveryBaseline }, chat([named('message')])), false)
})

test('an acknowledged message never holds its host’s queue for good', () => {
  const item = outgoing(chat())
  const later = item.acceptedAt + ACCEPTED_HOLD_MS + 1
  assert.equal(holdsQueue(item), true)
  assert.equal(holdsQueue(item, later), false)
  // Its history entry never appeared, or its thread left this phone: after the hold it is dropped.
  assert.deepEqual(reconcileDelivered([item], [chat()], later), [])
  assert.deepEqual(reconcileDelivered([item], [], later), [])
})

test('an outbox nothing was delivered from stays the same list, so a live update never looks like a send', () => {
  const outbox = [outgoing(chat()), outgoing(chat(), 'waiting')]
  assert.equal(reconcileDelivered(outbox, [chat()]), outbox)
  assert.equal(reconcileDelivered([], []).length, 0)
  const delivered = reconcileDelivered(outbox, [chat([user('Go')])])
  assert.deepEqual(
    delivered.map((item) => item.state),
    ['waiting'],
  )
})

test('a tool’s picture is the same object each time its thread is rebuilt', () => {
  const content = [
    { type: 'image', mimeType: 'image/png', data: 'AAAA' },
    { type: 'resource', mimeType: 'image/jpeg', blob: 'BBBB', name: 'Shot' },
  ]
  const first = toolImages(content, null).images
  const second = toolImages(content, null).images
  assert.deepEqual(first, [{ uri: 'data:image/png;base64,AAAA' }, { uri: 'data:image/jpeg;base64,BBBB', alt: 'Shot' }])
  assert.ok(first.every((image, index) => image === second[index]))
})

test('an edited message on the phone keeps its id, place, time, mode, context and files', () => {
  const thread = chat()
  const file = (id) => ({ id, name: `${id}.png`, size: 1, mimeType: 'image/png', path: `/tmp/${id}.png` })
  const waiting = (id, text, extra = {}) => ({
    id,
    chatId: 'thread',
    computerId: 'host',
    kind: 'message',
    text,
    mode: 'queue',
    createdAt: Number(id.slice(1)),
    state: 'waiting',
    deliveryBaseline: deliveryBaseline(thread, text),
    ...extra,
  })
  const context = [{ repoId: 'r', path: 'src/a.ts' }]
  const outbox = [
    waiting('m1', 'first'),
    waiting('m2', 'second\n\n<ramu-context>\nopen files\n</ramu-context>', {
      mode: 'steer',
      context,
      attachments: ['f'],
      files: [file('f')],
    }),
    waiting('m3', 'third'),
  ]
  const held = holdOutboxItem(outbox, 'm2', true)
  assert.equal(held[1].held, true)
  assert.equal(outboxAsQueued(held[1]).held, true)
  const edited = editOutboxItem(held, 'm2', thread, 'second, edited\n\n<ramu-context>\nopen files\n</ramu-context>')
  assert.deepEqual(
    edited.map((item) => item.id),
    ['m1', 'm2', 'm3'],
  )
  const [, changed] = edited
  assert.equal(changed.text, 'second, edited\n\n<ramu-context>\nopen files\n</ramu-context>')
  assert.equal(changed.createdAt, 2)
  assert.equal(changed.mode, 'steer')
  assert.deepEqual(changed.context, context)
  assert.deepEqual(changed.attachments, ['f'])
  assert.equal(changed.held, undefined)
  assert.equal(changed.state, 'waiting')
  // New files replace the old ones only when the edit gives them.
  const refiled = editOutboxItem(edited, 'm2', thread, 'second', { attachments: [], files: [] })
  assert.deepEqual(refiled[1].attachments, [])
  assert.equal(refiled[1].files, undefined)
})

test('an edit sends a message in doubt again, and never changes one already on its way', () => {
  const item = (id, state) => ({
    id,
    chatId: 'thread',
    kind: 'message',
    text: 'old',
    mode: 'queue',
    createdAt: 1,
    state,
  })
  const outbox = [item('a', 'uncertain'), item('b', 'sending'), item('c', 'accepted')]
  const edited = editOutboxItem(outbox, 'a', chat(), 'new')
  assert.equal(edited[0].state, 'waiting')
  assert.equal(editOutboxItem(outbox, 'b', chat(), 'new'), null)
  assert.equal(editOutboxItem(outbox, 'c', chat(), 'new'), null)
  assert.equal(holdOutboxItem(outbox, 'b', true)[1].held, undefined)
})

test('a follow-up in doubt that its thread never shows goes out again once by itself', async () => {
  const { RESEND_AFTER_MS } = await import('../src/runtime/transcript.ts')
  const failedAt = 1_000
  const item = { ...outgoing(chat(), 'uncertain'), kind: 'message', failedAt }
  // Too soon: the host may still show it.
  assert.deepEqual(reconcileDelivered([item], [chat()], failedAt + 1), [item])
  const [again] = reconcileDelivered([item], [chat()], failedAt + RESEND_AFTER_MS)
  assert.equal(again.state, 'waiting')
  assert.equal(again.resent, 1)
  // Once resent, a second doubt is left to the person.
  const twice = { ...again, state: 'uncertain', failedAt }
  assert.deepEqual(reconcileDelivered([twice], [chat()], failedAt + RESEND_AFTER_MS), [twice])
  // A new thread is never made twice by itself.
  const first = { ...item, kind: 'chat' }
  assert.deepEqual(reconcileDelivered([first], [chat()], failedAt + RESEND_AFTER_MS), [first])
})

test('a message sent again after its copy reached the host late is seen as delivered', async () => {
  const { sendBaseline } = await import('../src/runtime/transcript.ts')
  const failedAt = 1_000
  const item = { ...outgoing(chat(), 'uncertain'), kind: 'message', failedAt }
  // The host's copy shows up after the phone gave up waiting, and the phone sends the message again.
  const late = chat([user('Go')])
  const [again] = reconcileDelivered([item], [chat()], failedAt + 60_000)
  const resent = { ...again, state: 'sending', deliveryBaseline: sendBaseline(again, late) }
  assert.equal(deliveryVisible(resent, late), true)
  // A first send still counts the copies already there, so an older one is not taken for it.
  const fresh = { ...outgoing(chat(), 'waiting'), failedAt: undefined }
  assert.equal(deliveryVisible({ ...fresh, deliveryBaseline: sendBaseline(fresh, late) }, late), false)
})

const followUp = (id, state, extra = {}) => ({
  id,
  chatId: 'thread',
  computerId: 'host',
  kind: 'message',
  text: id,
  mode: 'queue',
  createdAt: 1,
  state,
  deliveryBaseline: { userCount: 0, queueIds: [] },
  ...extra,
})

test('a message the screen no longer draws never holds back the messages behind it', async () => {
  const { nextToSendAcross } = await import('@ramu/shared/outbox')
  const { outboxDelivered } = await import('../src/runtime/transcript.ts')
  const shown = chat([user('a')])
  const next = followUp('b', 'waiting')
  // Sent once, in doubt or due to go again, and now in the thread: the host's copy stands in for it, so it goes.
  for (const state of ['uncertain', 'waiting', 'accepted']) {
    const first = followUp('a', state, { failedAt: 1, acceptedAt: Date.now() })
    assert.equal(outboxDelivered(first, shown), true, state)
    const kept = reconcileDelivered([first, next], [shown])
    assert.deepEqual(kept, [next], state)
    assert.equal(
      nextToSendAcross(kept, (o) => o.chatId),
      next,
      state,
    )
  }
})

test('a message that still holds its thread stays drawn, even when the same words show, and says so behind it', async () => {
  const { outboxDelivered } = await import('../src/runtime/transcript.ts')
  const { heldBehind } = await import('../src/runtime/transcript.ts')
  const shown = chat([user('a')])
  const next = followUp('b', 'waiting')
  for (const first of [
    followUp('a', 'refused', { failedAt: 1 }),
    followUp('a', 'waiting', { held: true }),
    followUp('a', 'review', { kind: 'chat' }),
    // Never sent: the same words in the thread are someone else's copy.
    followUp('a', 'waiting'),
  ]) {
    assert.equal(outboxDelivered(first, shown), false, first.state)
    assert.deepEqual(reconcileDelivered([first, next], [shown]), [first, next])
  }
  assert.equal(heldBehind([followUp('a', 'refused'), next], next)?.id, 'a')
  assert.equal(heldBehind([followUp('a', 'waiting', { held: true }), next], next)?.id, 'a')
  // A message simply going out first, or another thread's, holds nothing to explain.
  assert.equal(heldBehind([followUp('a', 'sending'), next], next), undefined)
  assert.equal(heldBehind([{ ...followUp('a', 'refused'), chatId: 'other' }, next], next), undefined)
})

test('a follow-up the host takes only once goes again with a growing wait and no limit', async () => {
  const { ONCE_RETRY_FIRST_MS, ONCE_RETRY_MAX_MS, resendsItself } = await import('../src/runtime/transcript.ts')
  const failedAt = 1_000
  const item = followUp('a', 'uncertain', { failedAt, once: true })
  assert.equal(resendsItself(item, failedAt + ONCE_RETRY_FIRST_MS - 1), false)
  assert.equal(resendsItself(item, failedAt + ONCE_RETRY_FIRST_MS), true)
  assert.equal(resendsItself({ ...item, resent: 2 }, failedAt + ONCE_RETRY_FIRST_MS * 2), false)
  assert.equal(resendsItself({ ...item, resent: 2 }, failedAt + ONCE_RETRY_FIRST_MS * 4), true)
  assert.equal(resendsItself({ ...item, resent: 50 }, failedAt + ONCE_RETRY_MAX_MS), true)
  const [again] = reconcileDelivered([{ ...item, resent: 7 }], [chat()], failedAt + ONCE_RETRY_MAX_MS)
  assert.equal(again.state, 'waiting')
  assert.equal(again.resent, 8)
  // One sent to an older host still goes again only once.
  assert.equal(resendsItself({ ...item, once: undefined, resent: 1 }, failedAt + ONCE_RETRY_MAX_MS), false)
})

test('Send now puts a message ahead of the one holding it back, and sends one in doubt again', async () => {
  const { sendOutboxNow } = await import('../src/runtime/transcript.ts')
  const outbox = [followUp('a', 'uncertain', { error: 'late' }), followUp('b', 'waiting'), followUp('c', 'waiting')]
  const ahead = sendOutboxNow(outbox, 'c')
  assert.deepEqual(
    ahead.map((o) => o.id),
    ['c', 'a', 'b'],
  )
  const again = sendOutboxNow(outbox, 'a')
  assert.equal(again[0].state, 'waiting')
  assert.equal(again[0].error, undefined)
  assert.equal(sendOutboxNow([followUp('a', 'sending')], 'a'), null)
  assert.equal(sendOutboxNow([followUp('a', 'waiting', { held: true })], 'a'), null)
})

test('changing a message that may have reached the host sends the new words under a new request id', () => {
  const sent = followUp('a', 'uncertain', { failedAt: 1, once: true })
  const [edited] = editOutboxItem([sent], 'a', chat(), 'new words')
  assert.notEqual(edited.requestId ?? edited.id, 'a')
  const [fresh] = editOutboxItem([followUp('a', 'waiting')], 'a', chat(), 'new words')
  assert.equal(fresh.requestId, undefined)
})
