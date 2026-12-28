import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { choiceSettings, draftChoice } = appModule('runtime/modelPick')

const model = { provider: 'codex', model: 'gpt', effort: 'high', settings: { access: 'ask' } }

test('picking another provider drops the login and speed of the old one', () => {
  const settings = {
    provider: 'claude-code',
    model: 'opus',
    effort: null,
    access: 'full',
    autoFallback: true,
    serviceTier: 'fast',
    accountId: 'work',
  }
  assert.equal(draftChoice(settings).settings.accountId, 'work')
  const next = choiceSettings(settings, { provider: 'codex', model: 'gpt', effort: '' })
  assert.equal(next.accountId, undefined)
  assert.equal(next.serviceTier, 'standard')
  assert.equal(next.effort, null)
})
