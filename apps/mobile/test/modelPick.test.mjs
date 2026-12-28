import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  choiceOf,
  pickModel,
  sameChoice,
  threadChoice,
  withOptions,
  withPickedModel,
} from '../src/runtime/modelPick.ts'

const value = {
  provider: 'claude-code',
  model: 'opus',
  effort: 'max',
  settings: { access: 'full', autoFallback: false, serviceTier: 'fast', accountId: 'second' },
}
const sonnet = {
  provider: 'claude-code',
  model: 'sonnet',
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
}

test('a model without the chosen effort starts at its own default, and the login and access stay', () => {
  const picked = pickModel(value, sonnet, false)
  assert.deepEqual(picked, {
    provider: 'claude-code',
    model: 'sonnet',
    effort: 'medium',
    settings: { access: 'full', autoFallback: false, serviceTier: 'standard', accountId: 'second' },
  })
  // A model with no default of its own leaves the effort to its provider.
  assert.equal(pickModel(value, { ...sonnet, defaultEffort: '' }, false).effort, '')
})

test('the chosen effort stays when the new model has it', () => {
  assert.equal(pickModel({ ...value, effort: 'low' }, sonnet, false).effort, 'low')
})

test('Fast mode stays on only for a model that offers it', () => {
  assert.equal(pickModel(value, sonnet, true).settings.serviceTier, 'fast')
  assert.equal(pickModel(value, sonnet, false).settings.serviceTier, 'standard')
})

test("another provider never gets the old one's login", () => {
  const picked = pickModel(value, { ...sonnet, provider: 'opencode' }, false)
  assert.equal('accountId' in picked.settings, false)
  assert.equal(picked.settings.access, 'full')
})

test('changing one option keeps the login and never carries the old model back in', () => {
  const changed = withOptions({ ...value, settings: { ...value.settings, model: 'old' } }, { serviceTier: 'standard' })
  assert.deepEqual(changed.settings, {
    access: 'full',
    autoFallback: false,
    serviceTier: 'standard',
    accountId: 'second',
  })
  assert.deepEqual(withOptions({ ...value, settings: undefined }, {}).settings, { access: 'full', autoFallback: true })
})

test('closing applies only a real change', () => {
  assert.equal(sameChoice(value, { ...value, settings: { ...value.settings } }), true)
  assert.equal(sameChoice({ ...value, settings: undefined }, withOptions({ ...value, settings: undefined }, {})), true)
  assert.equal(sameChoice(value, { ...value, effort: 'low' }), false)
  assert.equal(sameChoice(value, withOptions(value, { accountId: 'first' })), false)
})

test('a model picked for another host keeps the access that host proposed and sends no login', () => {
  const proposed = {
    provider: 'codex',
    model: 'gpt-5.5',
    effort: 'high',
    access: 'edits',
    autoFallback: true,
    serviceTier: 'standard',
  }
  assert.deepEqual(choiceOf(proposed), {
    provider: 'codex',
    model: 'gpt-5.5',
    effort: 'high',
    settings: { access: 'edits', autoFallback: true, serviceTier: 'standard' },
  })
  const picked = withPickedModel(proposed, { ...value, settings: { ...value.settings, access: 'full' } })
  assert.deepEqual(picked, {
    provider: 'claude-code',
    model: 'opus',
    effort: 'max',
    access: 'edits',
    autoFallback: true,
    serviceTier: 'fast',
  })
  assert.equal(withPickedModel(proposed, { provider: 'codex', model: 'gpt-5.4', effort: '' }).effort, null)
})

test("a started thread's choice names the default login it runs on, so the picker marks that one", () => {
  const settings = { access: 'auto', autoFallback: true }
  const thread = { provider: 'claude-code', model: 'opus', effort: 'medium', settings }
  assert.equal(threadChoice({ ...thread, sessionId: 's1' }).settings.accountId, 'default')
  // A login the thread recorded stays as it is.
  const second = { ...settings, accountId: 'second' }
  assert.equal(threadChoice({ ...thread, sessionId: 's1', settings: second }).settings.accountId, 'second')
  // A thread not started yet starts on the provider's selected login, which the picker works out itself.
  assert.equal(threadChoice({ ...thread, sessionId: null }).settings.accountId, undefined)
  // Picking the default login there is then no change.
  const started = threadChoice({ ...thread, sessionId: 's1' })
  assert.ok(sameChoice(withOptions(started, { accountId: 'default' }), started))
})
