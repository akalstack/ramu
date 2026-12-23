import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { hostSettingsLink } = appModule('runtime/hostSettingsLink')
const { quoteInNewChat, newChatDraftKey, openedChat } = appModule('runtime/newChat')

const fakeStore = (state) => {
  const store = {
    ...state,
    select: (id) => void (store.selected = id),
    setDraft: (key, text) => void (store.drafts[key] = text),
  }
  return store
}

test('a Settings link opens the page for the host it is about, not the one selected before', () => {
  const store = fakeStore({ selected: 'laptop' })
  assert.deepEqual(hostSettingsLink(store, 'server', 'git'), {
    pathname: '/settings/[section]',
    params: { section: 'git' },
  })
  assert.equal(store.selected, 'server')
  assert.deepEqual(hostSettingsLink(store, 'server', 'system', 'Agents running at once').params, {
    section: 'system',
    target: 'Agents running at once',
  })
})

test('quoting in a new chat puts the passage in New chat on that host, after what is unsent there', () => {
  const key = newChatDraftKey('server')
  const store = fakeStore({ selected: 'laptop', drafts: { [key]: 'Half a thought' } })
  quoteInNewChat(store, 'server', 'First line\nSecond line')
  assert.match(store.drafts[key], /^Half a thought\s+> First line\n> Second line/)
  assert.equal(openedChat().host, 'server')
})
