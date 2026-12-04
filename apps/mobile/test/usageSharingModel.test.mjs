import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PHONE_USAGE_OFF,
  parseUsageState,
  phoneUsageBody,
  phoneUsageDue,
  switchedUsage,
  uuidFromBytes,
} from '../src/runtime/usageSharingModel.ts'

const choices = {
  version: '1.1.0',
  platform: 'ios',
  appearance: 'dark',
  textSize: 'large',
  language: 'id',
  hosts: 3,
}

test('sharing is off until turned on, and turning it off forgets the install id', () => {
  assert.deepEqual(parseUsageState(null), PHONE_USAGE_OFF)
  assert.deepEqual(parseUsageState('not json'), PHONE_USAGE_OFF)
  assert.deepEqual(parseUsageState(JSON.stringify({ on: false, installId: 'x', lastSentAt: 5 })), PHONE_USAGE_OFF)
  assert.deepEqual(switchedUsage(false), PHONE_USAGE_OFF)
  assert.deepEqual(switchedUsage(true), { on: true, installId: null, lastSentAt: null })
})

test('sends only with consent and a key, once a day', () => {
  const on = { on: true, installId: null, lastSentAt: null }
  assert.equal(phoneUsageDue(PHONE_USAGE_OFF, 'phc_key', 0), false)
  assert.equal(phoneUsageDue(on, '', 0), false)
  assert.equal(phoneUsageDue(on, 'phc_key', 0), true)
  assert.equal(phoneUsageDue({ ...on, lastSentAt: 1000 }, 'phc_key', 1000 + 3_600_000), false)
  assert.equal(phoneUsageDue({ ...on, lastSentAt: 1000 }, 'phc_key', 1000 + 86_400_000), true)
})

test('the phone snapshot carries only its own allowlisted choices under a random id', () => {
  const id = uuidFromBytes(new Uint8Array(16).fill(255))
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const body = phoneUsageBody('phc_key', id, Date.UTC(2026, 0, 1), choices)
  assert.equal(body.batch.length, 1)
  assert.equal(body.batch[0].event, 'preferences')
  assert.equal(body.batch[0].distinct_id, id)
  assert.deepEqual(body.batch[0].properties, {
    client: 'phone',
    app_version: '1.1.0',
    os: 'ios',
    appearance: 'dark',
    text_size: 'large',
    language: 'id',
    hosts: '3-5',
    $process_person_profile: false,
    $geoip_disable: true,
    $lib: 'ramu',
  })
})
