import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  maskedSecret,
  moveTargets,
  movedNotice,
  webhookSecretProblem,
  webhookSetup,
} from '../src/runtime/routineTriggers.ts'

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''))
const webhook = (source, signature) => ({
  id: 'r1',
  name: 'Triage',
  rule: {
    kind: 'webhook',
    source,
    filters: [],
    signature,
    replayKey: null,
    coalesceKey: null,
    coalesceSeconds: 120,
    fields: [],
  },
})
const daily = { id: 'r2', name: 'Standup', rule: { kind: 'daily', time: '09:00' } }
const failover = {
  hostId: 'h',
  hostName: 'Mac',
  links: [{ id: 'l1', name: 'VPS', keepsWorking: true }],
  standbys: {},
  copies: [],
}

test('a webhook routine’s setup shows its secret, takes Sentry’s, and offers GitHub for a GitHub trigger', () => {
  const hmac = { kind: 'hmac', header: 'x-hub-signature-256', encoding: 'hex', prefix: 'sha256=' }
  assert.deepEqual(webhookSetup(webhook('github', hmac)), { signed: true, senderSecret: false, github: true })
  assert.deepEqual(webhookSetup(webhook('sentry', hmac)), { signed: true, senderSecret: true, github: false })
  assert.deepEqual(webhookSetup(webhook('generic', null)), { signed: false, senderSecret: false, github: false })
  assert.equal(webhookSetup(daily), null)
})

test('a secret is masked until shown and bounded as the host bounds it', () => {
  assert.equal(maskedSecret('s3cret-value', false, say), '•'.repeat(24))
  assert.equal(maskedSecret('s3cret-value', true, say), 's3cret-value')
  assert.equal(maskedSecret(null, true, say), 'Not set')
  assert.equal(webhookSecretProblem('  short  ', say), 'Use at least 8 characters.')
  assert.equal(webhookSecretProblem('long enough', say), null)
  assert.equal(webhookSecretProblem('x'.repeat(501), say), 'Use at most 500 characters.')
})

test('moves a clock routine to a linked host, but keeps a webhook routine where its senders reach it', () => {
  assert.deepEqual(moveTargets(daily, failover), failover.links)
  assert.deepEqual(moveTargets(webhook('generic', null), failover), [])
  assert.deepEqual(moveTargets(daily, null), [])
})

test('says when a routine was taken over here while its own host was offline', () => {
  assert.equal(movedNotice(daily, failover, say), null)
  const moved = { ...daily, movedFrom: { hostId: 'x', hostName: 'Laptop', at: 1 } }
  assert.equal(movedNotice(moved, failover, say), 'Standup moved to Mac while Laptop was offline.')
  assert.equal(movedNotice(moved, null, say), 'Standup moved to this host while Laptop was offline.')
})

test('the routine page sets up its webhook and where it runs, and the editor shows the webhook setup', () => {
  const page = readFileSync(new URL('../src/app/routines/[id].tsx', import.meta.url), 'utf8')
  assert.match(page, /<WebhookSetup computer=\{computer\} routine=\{routine\} \/>/)
  assert.match(page, /<RoutineHosting computer=\{computer\} routine=\{routine\}/)
  const edit = readFileSync(new URL('../src/app/routine-edit.tsx', import.meta.url), 'utf8')
  assert.match(edit, /<WebhookSetup computer=\{ownerId\} routine=\{existing\} \/>/)
  const setup = readFileSync(new URL('../src/components/RoutineTriggerSetup.tsx', import.meta.url), 'utf8')
  // Copying goes through the phone’s one clipboard helper, and a new address asks first.
  assert.match(setup, /copyText\(/)
  assert.doesNotMatch(setup, /expo-clipboard/)
  assert.match(setup, /say\('Make a new address and secret\?'\)/)
})
