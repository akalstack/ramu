import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

const source = ts.transpileModule(readFileSync(new URL('../src/runtime/account.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

/** The phone's account module over a secure store in memory and an account service that answers `answer(path, token)`. */
function phone(stored = {}) {
  const store = new Map(Object.entries(stored))
  const errors = []
  const asked = []
  const state = { answer: () => 200 }
  const user = { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }
  const module = { exports: {} }
  const fetcher = async (url, init = {}) => {
    const { pathname } = new URL(url)
    const token = init.headers?.Authorization?.replace('Bearer ', '') ?? null
    asked.push({ path: pathname, token })
    const answer = await state.answer(pathname, token, init)
    if (answer === 'offline') throw new TypeError('Network request failed')
    if (typeof answer === 'number')
      return new Response(JSON.stringify(pathname === '/api/me' ? user : []), { status: answer })
    return new Response(JSON.stringify(answer), { status: 200 })
  }
  new Function('exports', 'require', 'fetch', source)(
    module.exports,
    (id) =>
      id === 'expo-secure-store'
        ? {
            getItemAsync: async (key) => store.get(key) ?? null,
            setItemAsync: async (key, value) => void store.set(key, value),
            deleteItemAsync: async (key) => void store.delete(key),
          }
        : id === './toast'
          ? { showError: (message) => errors.push(message) }
          : id === './secureRandom'
            ? { secureRandom: async () => randomBytes }
            : sharedModule(id.slice('@ramu/shared/'.length)),
    fetcher,
  )
  return { account: module.exports, store, errors, asked, state }
}
const SIGNED_IN = { 'ramu-account-session': 'token-1' }

test('offline, the phone stays signed in and shows the account it last read', async () => {
  const { account, store, state, errors } = phone(SIGNED_IN)
  assert.equal((await account.accountUser()).email, 'ada@example.com')
  for (const answer of ['offline', 503, 429]) {
    state.answer = () => answer
    assert.equal((await account.accountUser()).email, 'ada@example.com')
  }
  assert.equal(store.get('ramu-account-session'), 'token-1')
  assert.equal(await account.accountEndedAt(), null)
  assert.deepEqual(errors, [])
})

test('offline before the account was ever read is an error, not signed out', async () => {
  const { account, state } = phone(SIGNED_IN)
  state.answer = () => 'offline'
  await assert.rejects(account.accountUser())
  assert.equal(await phone().account.accountUser(), null)
})

test('one 401 that the account does not confirm keeps the sign-in', async () => {
  for (const me of [200, 503, 'offline']) {
    const { account, store, state } = phone(SIGNED_IN)
    state.answer = (path) => (path === '/api/me' ? me : 401)
    await assert.rejects(account.listedHosts(), /did not accept/)
    assert.equal(store.get('ramu-account-session'), 'token-1')
    assert.equal(await account.accountEndedAt(), null)
  }
})

test('a confirmed end is kept and told once, and goes with the next sign-out', async () => {
  const { account, store, state, errors } = phone(SIGNED_IN)
  let changes = 0
  account.onAccountChanged(() => changes++)
  state.answer = () => 401
  await Promise.allSettled([account.listedHosts(), account.listedHosts(), account.accountUser()])
  assert.equal(await account.accountUser(), null)
  assert.ok((await account.accountEndedAt()) > 0)
  assert.equal(store.has('ramu-account-session'), false)
  assert.equal(errors.length, 1)
  assert.equal(changes, 1)
  await account.signOut()
  assert.equal(await account.accountEndedAt(), null)
})

test('signing out here is never told as the account ending it', async () => {
  const { account, state, asked, errors } = phone(SIGNED_IN)
  state.answer = () => 401
  await Promise.allSettled([account.signOut(), account.listedHosts()])
  assert.equal(await account.accountEndedAt(), null)
  assert.deepEqual(errors, [])
  assert.ok(asked.some((call) => call.path === '/api/auth/sign-out' && call.token === 'token-1'))
})

test('a renewal keeps the new token where every version reads it, and the old one nowhere', async () => {
  // As an older version left it: the token alone.
  const { account, store, state, asked } = phone(SIGNED_IN)
  let current = 'token-1'
  state.answer = (path, token, init) => {
    if (path === '/api/session/renew') {
      const { token: next } = JSON.parse(init.body)
      // Saved before it is sent.
      assert.equal(JSON.parse(store.get('ramu-account-renewal')).next, next)
      assert.equal(store.get('ramu-account-session'), 'token-1')
      current = next
      return { renewed: true }
    }
    return token === current ? 200 : 401
  }
  await Promise.all([account.renewSession(), account.renewSession()])
  assert.match(current, /^[0-9a-f]{64}$/)
  assert.equal(store.get('ramu-account-session'), current)
  assert.ok(![...store.values()].some((value) => value.includes('token-1')))
  assert.equal(asked.filter((call) => call.path === '/api/session/renew').length, 1)
  await account.listedHosts()
  assert.equal(asked.at(-1).token, current)
  await account.renewSession()
  assert.equal(asked.filter((call) => call.path === '/api/session/renew').length, 1)
  await account.signOut()
  assert.equal(store.size, 0)
})

test('with a new token saved and no answer, the phone stays signed in and sends the old one nowhere', async () => {
  const next = 'b'.repeat(64)
  const { account, store, state, asked, errors } = phone({
    ...SIGNED_IN,
    'ramu-account-renewal': JSON.stringify({ of: 'token-1', savedAt: Date.now(), next }),
    'ramu-account-user': JSON.stringify({ id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }),
  })
  state.answer = () => 'offline'
  assert.equal((await account.accountUser()).email, 'ada@example.com')
  await assert.rejects(account.listedHosts(), /cannot be reached/)
  assert.ok(asked.length > 0 && asked.every((call) => call.token === next))
  state.answer = (_path, token) => (token === next ? 200 : 401)
  await account.listedHosts()
  assert.equal(store.get('ramu-account-session'), next)
  // Both refused: over, and said once.
  state.answer = () => 401
  await Promise.allSettled([account.listedHosts(), account.listedHosts()])
  assert.equal(store.has('ramu-account-session') || store.has('ramu-account-renewal'), false)
  assert.ok((await account.accountEndedAt()) > 0)
  assert.equal(errors.length, 1)
})

test('a copy that renewed the sign-in first is told apart, and forgotten with the next sign-out', async () => {
  const { account, store, state, asked } = phone(SIGNED_IN)
  state.answer = (path) => (path === '/api/session/renew' ? 409 : path === '/api/me' ? 401 : 200)
  await account.renewSession()
  assert.ok((await account.accountEndedAt()) > 0)
  assert.equal(await account.accountEndedByCopy(), true)
  assert.deepEqual(
    asked.filter((call) => call.path === '/api/auth/sign-out').map((call) => call.token),
    ['token-1'],
  )
  await account.signOut()
  assert.equal(await account.accountEndedByCopy(), false)
  assert.equal(store.size, 0)
})
