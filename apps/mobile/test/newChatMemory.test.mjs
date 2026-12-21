import assert from 'node:assert/strict'
import test from 'node:test'
import { appModule } from './tsModule.mjs'

const { draftsWithoutHost, NEW_CHAT_HOST_KEY } = appModule('runtime/composerDrafts')
const { chatSentOn, newChatDraftKey, noteOpenedChat, openedChat, pickChatHost, whereNewChat } =
  appModule('runtime/newChat')

const phone = () => {
  const away = new Set()
  const store = {
    computers: ['a', 'b', 'c'].map((id) => ({ id, status: 'online' })),
    drafts: {},
    isOnline: (host) => !away.has(host),
    setDraft: (key, text) => void (store.drafts[key] = text),
  }
  // The last test's New chat was sent.
  chatSentOn({ setDraft: () => {} }, { host: 'a', standIn: false })
  const where = (selected = 'a', asked = null) => whereNewChat(store, () => true, selected, asked)
  const press = (...at) => {
    noteOpenedChat(store, where(...at))
    return openedChat().host
  }
  return { store, away, where, press }
}

test('a new chat starts on the selected host until one is used, then there whichever host is looked at', () => {
  const { store, press } = phone()
  assert.equal(press('b'), 'b')
  pickChatHost(store, 'c')
  assert.equal(press('b'), 'c')
  // A list showing one host asks for that one.
  assert.equal(press('b', 'b'), 'b')
  chatSentOn(store, openedChat())
  assert.equal(press('a'), 'b')
})

test('an offline remembered host is stood in for, kept, and used again once it is back', () => {
  const { store, away, where, press } = phone()
  pickChatHost(store, 'c')
  away.add('c')
  assert.deepEqual({ ...where() }, { host: 'a', missed: 'c', standIn: true })
  press()
  chatSentOn(store, openedChat())
  assert.equal(store.drafts[NEW_CHAT_HOST_KEY], 'c')
  away.delete('c')
  assert.equal(press(), 'c')
})

test('a chat already begun keeps its host, and still only stands in', () => {
  const { store, away, press } = phone()
  pickChatHost(store, 'c')
  away.add('c')
  press()
  store.drafts[newChatDraftKey('a')] = 'Check the build'
  away.delete('c')
  assert.equal(press(), 'a')
  assert.equal(openedChat().standIn, true)
  chatSentOn(store, openedChat())
  store.drafts[newChatDraftKey('a')] = ''
  assert.equal(press(), 'c')
})

test('a removed host is forgotten with its drafts, and the choice stays out of the account backup', () => {
  const drafts = { [NEW_CHAT_HOST_KEY]: 'c', 'c:new:p': 'text', 'a:new:p': 'kept' }
  assert.deepEqual({ ...draftsWithoutHost(drafts, 'c') }, { 'a:new:p': 'kept' })
  assert.equal(draftsWithoutHost(drafts, 'b')[NEW_CHAT_HOST_KEY], 'c')
  assert.doesNotMatch(NEW_CHAT_HOST_KEY, /^pref-device:/)
})
