import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as providers from '@ramu/shared/providers/providers'

const require = createRequire(import.meta.url)
// The shared module imports its neighbours without extensions, so it is loaded the way the app's bundler reads it.
function load(file, mocks) {
  const module = { exports: {} }
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, { module, exports: module.exports, require: (id) => mocks[id] ?? require(id) })
  return module.exports
}
const claudeCredentials = load('../../../packages/shared/src/providers/claudeCredentials.ts', {})
const environment = load('../../../packages/shared/src/providers/environment.ts', {
  './claudeCredentials': claudeCredentials,
  './providers': providers,
})
const { environmentScopes, maskedValue, putVariable, removeVariable, variableProblem } = load(
  '../src/runtime/environmentVariables.ts',
  {
    '@ramu/shared/providers/environment': environment,
    '@ramu/shared/providers/providers': providers,
  },
)
const plain = (value) => JSON.parse(JSON.stringify(value))

test('scopes list All providers, the providers that are on, and any provider that still has variables', () => {
  const scopes = environmentScopes({ codex: [{ key: 'A', value: '1' }] }, (provider) => provider === 'claude-code')
  assert.equal(scopes[0], 'global')
  assert.ok(scopes.includes('claude-code'))
  assert.ok(scopes.includes('codex'), 'a turned-off provider with variables stays listed')
  assert.equal(scopes.length, 3)
})

test('adding, editing and removing a variable change only that scope', () => {
  const start = { global: [{ key: 'A', value: '1' }], codex: [{ key: 'B', value: '2' }] }
  const added = putVariable(start, 'global', null, { key: ' HTTPS_PROXY ', value: ' http://p ' })
  assert.deepEqual(plain(added.global), [
    { key: 'A', value: '1' },
    { key: 'HTTPS_PROXY', value: ' http://p ' },
  ])
  assert.deepEqual(plain(added.codex), [{ key: 'B', value: '2' }])
  const edited = putVariable(added, 'global', 0, { key: 'A', value: 'changed' })
  assert.equal(edited.global[0].value, 'changed')
  assert.equal(edited.global.length, 2)
  const removed = removeVariable(edited, 'codex', 0)
  assert.equal('codex' in removed, false, 'an emptied scope is dropped')
  assert.deepEqual(plain(start.global), [{ key: 'A', value: '1' }], 'the original is not changed')
})

test('a variable is refused for the same reasons the host refuses it', () => {
  const values = { global: [{ key: 'A', value: '1' }] }
  assert.equal(variableProblem(values, 'global', null, { key: '', value: 'x' }), 'Enter a name')
  assert.equal(
    variableProblem(values, 'global', null, { key: '1ABC', value: '' }),
    'Use letters, digits and underscores, not starting with a digit',
  )
  assert.equal(
    variableProblem(values, 'global', null, { key: 'RAMU_TOKEN', value: '' }),
    'RAMU_ variables are reserved',
  )
  assert.equal(variableProblem(values, 'global', null, { key: 'A', value: '2' }), 'This name is used twice')
  // Editing a variable under its own name is not a duplicate; another scope may reuse the name.
  assert.equal(variableProblem(values, 'global', 0, { key: 'A', value: '2' }), null)
  assert.equal(variableProblem(values, 'codex', null, { key: 'A', value: '2' }), null)
  const full = { global: Array.from({ length: 200 }, (_, i) => ({ key: `K${i}`, value: '' })) }
  assert.equal(
    variableProblem(full, 'global', null, { key: 'MORE', value: '' }),
    'Use at most {0} variables per provider',
  )
})

test('a hidden value never shows its length', () => {
  assert.equal(maskedValue('a'), maskedValue('a much longer secret value'))
  assert.equal(maskedValue(''), '')
})
