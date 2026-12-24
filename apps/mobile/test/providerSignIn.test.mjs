import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiKeyInput, keyChoices, phoneSignInOf, signInCode, startAntigravity } from '../src/runtime/providerSignIn.ts'

test('each provider signs in from the phone the way the phone can finish', () => {
  assert.equal(phoneSignInOf('claude-code'), 'terminal')
  assert.equal(phoneSignInOf('codex'), 'terminal')
  assert.equal(phoneSignInOf('opencode'), 'terminal')
  assert.equal(phoneSignInOf('antigravity'), 'antigravity')
  // Its browser sign-in opens on the host, so the phone offers the grok command or a key.
  assert.equal(phoneSignInOf('cursor'), 'grok-build')
})

test('a key goes in the provider’s own variables, named for who issues it', () => {
  assert.deepEqual(keyChoices('claude-code'), [{ variable: 'ANTHROPIC_API_KEY', issuer: 'Anthropic' }])
  assert.ok(keyChoices('opencode').length > 1)
  assert.deepEqual(keyChoices('antigravity'), [])
})

test('a key is trimmed, and an empty or overlong one is refused before the host sees it', () => {
  assert.deepEqual(apiKeyInput('  sk-live  '), { key: 'sk-live' })
  assert.ok('problem' in apiKeyInput('   '))
  assert.ok('problem' in apiKeyInput('x'.repeat(513)))
  assert.deepEqual(apiKeyInput('x'.repeat(512)), { key: 'x'.repeat(512) })
  assert.equal(signInCode('  4/abc  '), '4/abc')
  assert.equal(signInCode(''), null)
  assert.equal(signInCode('x'.repeat(16_385)), null)
})

test('an Antigravity browser sign-in waits for the code, and a key sign-in is done at once', async () => {
  const calls = []
  const invoke =
    (answer) =>
    async (...args) => {
      calls.push(args)
      return answer
    }
  const browser = await startAntigravity(invoke({ url: 'https://accounts.google.com/o/oauth2' }), 'pc', 'work', {
    method: 'oauth-personal',
    apiKey: '',
    gcpProject: ' ',
    gcpLocation: '',
  })
  assert.deepEqual(browser, { kind: 'code', url: 'https://accounts.google.com/o/oauth2' })
  // Blank fields are left out rather than sent as empty values.
  assert.deepEqual(calls[0], ['pc', 'providers.signIn', 'antigravity', 'work', { method: 'oauth-personal' }])
  const keyed = await startAntigravity(invoke(undefined), 'pc', 'work', { method: 'gemini-api-key', apiKey: ' k ' })
  assert.deepEqual(keyed, { kind: 'done' })
  assert.deepEqual(calls[1][4], { method: 'gemini-api-key', apiKey: 'k' })
  // A page that is not a web page is never opened.
  assert.deepEqual(await startAntigravity(invoke({ url: 'ramu://x' }), 'pc', 'w', { method: 'oauth-personal' }), {
    kind: 'done',
  })
})
