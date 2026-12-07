import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { POSTHOG_PROJECT_KEY, TELEMETRY_EVENTS, telemetryKey } from '@ramu/shared/telemetry'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { TelemetryService, featuresOf } from '../src/background/telemetry'

const DAY = 86_400_000
let db: Db, workspace: Workspace, now: number, sent: { url: string; body: Record<string, unknown> }[], ok: boolean

beforeEach(() => {
  db = openDb(':memory:')
  workspace = new Workspace(db, '/tmp/ramu-telemetry-test')
  now = Date.UTC(2026, 5, 1)
  sent = []
  ok = true
})
afterEach(() => db.close())

const consent = (on: boolean, more: Partial<AppPreferences> = {}) =>
  workspace.setAppState('app-preferences', { shareUsage: on, ...more })
const service = (apiKey = 'phc_testkey1234567890') =>
  new TelemetryService({
    getAppState: (key, fallback) => workspace.getAppState(key, fallback),
    setAppState: (key, value) => workspace.setAppState(key, value),
    preferences: () => ({
      ...DEFAULT_APP_PREFERENCES,
      ...workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}),
    }),
    apiKey,
    version: '1.2.0',
    now: () => now,
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(null, { status: ok ? 200 : 503 })
    }) as typeof fetch,
  })

it('sends nothing without consent, and nothing from a build without a key', async () => {
  const telemetry = service()
  telemetry.count('commit')
  await telemetry.tick()
  expect(sent).toEqual([])
  expect(telemetry.status()).toEqual({ available: true, enabled: false, lastSentAt: null })
  expect(workspace.getAppState('telemetry', null)).toBeNull()

  consent(true)
  const keyless = service('')
  keyless.count('commit')
  await keyless.tick()
  expect(sent).toEqual([])
  expect(keyless.status().available).toBe(false)
})

it('lets a release build without RAMU_POSTHOG_KEY share, posting the preferences event to the Ramu project once turned on', async () => {
  const telemetry = service(telemetryKey(undefined))
  expect(telemetry.status()).toEqual({ available: true, enabled: false, lastSentAt: null })
  await telemetry.tick()
  expect(sent).toEqual([])

  consent(true)
  telemetry.settingsChanged()
  expect(telemetry.status().enabled).toBe(true)
  await telemetry.tick()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.url).toBe('https://eu.i.posthog.com/batch/')
  expect(sent[0]!.body.api_key).toBe(POSTHOG_PROJECT_KEY)
  const batch = sent[0]!.body.batch as { event: string; properties: Record<string, unknown> }[]
  expect(batch.map((entry) => entry.event)).toContain('preferences')
  expect(telemetry.status().lastSentAt).toBe(now)
})

it('posts only allowlisted properties to the EU batch endpoint, once a day, and resets counts after a send', async () => {
  consent(true)
  const telemetry = service()
  telemetry.device({ appearance: 'light', theme: 'custom', hosts: 4 })
  telemetry.record('thread.start', [{ projectId: 'p', title: 'Secret plan', mode: 'worktree' }, [], 'hi', {}, ['a']])
  telemetry.record('git.commit', ['task', 'repo'])
  telemetry.record('settings.app.get', [])
  const preview = JSON.parse(telemetry.preview())

  await telemetry.tick()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.url).toBe('https://eu.i.posthog.com/batch/')
  // "Show what's sent" shows exactly what went out.
  expect(sent[0]!.body).toEqual(preview)
  const batch = sent[0]!.body.batch as { event: keyof typeof TELEMETRY_EVENTS; properties: Record<string, unknown> }[]
  expect(batch.map((entry) => entry.event)).toEqual(['preferences', 'features'])
  for (const { event, properties } of batch)
    for (const key of Object.keys(properties))
      expect(
        key in TELEMETRY_EVENTS[event] || ['$process_person_profile', '$geoip_disable', '$lib'].includes(key),
      ).toBe(true)
  expect(batch[0]!.properties).toMatchObject({
    keep_awake: false,
    appearance: 'light',
    theme: 'custom',
    hosts: '3-5',
  })
  expect(batch[1]!.properties).toMatchObject({ thread_started: 1, worktree_used: 1, attachment_sent: 1, commit: 1 })
  expect(JSON.stringify(sent[0]!.body)).not.toContain('Secret plan')

  telemetry.count('push')
  now += DAY - 1
  await telemetry.tick()
  expect(sent).toHaveLength(1)

  now += 1
  await telemetry.tick()
  expect(sent).toHaveLength(2)
  const second = sent[1]!.body.batch as { properties: Record<string, unknown> }[]
  expect(second[1]!.properties).toMatchObject({ push: 1 })
  expect(second[1]!.properties).not.toHaveProperty('commit')
})

it('waits a day after a failed send instead of retrying, keeping the counts', async () => {
  consent(true)
  const telemetry = service()
  telemetry.count('pr_created')
  ok = false
  await telemetry.tick()
  await telemetry.tick()
  expect(sent).toHaveLength(1)
  ok = true
  now += DAY
  await telemetry.tick()
  expect((sent[1]!.body.batch as { properties: Record<string, unknown> }[])[1]!.properties).toMatchObject({
    pr_created: 1,
  })
})

it('forgets the install id and counts when consent is turned off, and makes a new id when turned on again', async () => {
  consent(true)
  const telemetry = service()
  await telemetry.tick()
  const first = sent[0]!.body.batch as { distinct_id: string }[]
  telemetry.count('commit')
  consent(false)
  telemetry.settingsChanged()
  expect(workspace.getAppState('telemetry', null)).toEqual({
    installId: null,
    counts: {},
    device: null,
    lastSentAt: null,
  })
  consent(true)
  await telemetry.tick()
  const second = sent[1]!.body.batch as { distinct_id: string; event: string }[]
  expect(second[0]!.distinct_id).not.toBe(first[0]!.distinct_id)
  expect(second.map((entry) => entry.event)).toEqual(['preferences'])
})

it('counts features from the calls that use them', () => {
  expect(featuresOf('routines.save', [{}])).toEqual(['routine_created'])
  expect(featuresOf('routines.save', [{}, 'id'])).toEqual([])
  expect(featuresOf('agent.submit', ['s', 'text', 'queue', []])).toEqual([])
  expect(featuresOf('learning.undo', ['id'])).toEqual(['learning_undo'])
})
