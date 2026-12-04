import { expect, it } from 'vitest'
import { AGENT_PROVIDERS } from '../src/providers/providers'
import {
  POSTHOG_PROJECT_KEY,
  TELEMETRY_EVENTS,
  countFeature,
  hostBucket,
  telemetryBody,
  telemetryDue,
  telemetryKey,
  telemetryProperties,
} from '../src/telemetry'

const id = '3f2b8c4e-9a1d-4c6e-8b7a-1d2e3f4a5b6c'

it('keeps only catalogued properties with allowed values', () => {
  expect(
    telemetryProperties('preferences', {
      sidebar_list: 'recent',
      memory: true,
      language: 'fr',
      hosts: '3-5',
      providers: ['codex', 'my-secret-tool', 'claude-code', 'codex'],
      app_version: '1.1.0-beta.21',
      project: 'acme-payroll',
      path: '/Users/someone/code',
      email: 'person@example.com',
      memory_count: 4,
    }),
  ).toEqual({
    sidebar_list: 'recent',
    memory: true,
    hosts: '3-5',
    providers: ['claude-code', 'codex'],
    app_version: '1.1.0-beta.21',
  })
  expect(telemetryProperties('preferences', { app_version: 'my laptop build' })).toEqual({})
  expect(telemetryProperties('features', { commit: 3, push: -1, pr_created: 2.5, thread_started: 1e9 })).toEqual({
    commit: 3,
    thread_started: 10_000,
  })
})

it('builds a PostHog batch without person profiles or location', () => {
  const body = telemetryBody({
    apiKey: 'phc_test',
    installId: id,
    at: Date.UTC(2026, 0, 2),
    events: [{ event: 'features', properties: { commit: 2, prompt: 'fix the login bug' } }],
  })
  expect(body).toEqual({
    api_key: 'phc_test',
    batch: [
      {
        event: 'features',
        distinct_id: id,
        timestamp: '2026-01-02T00:00:00.000Z',
        properties: { commit: 2, $process_person_profile: false, $geoip_disable: true, $lib: 'ramu' },
      },
    ],
  })
  expect(telemetryBody({ apiKey: 'phc_test', installId: 'person@example.com', at: 0, events: [] })).toBeNull()
})

it('takes a well-formed key override and otherwise the built-in key', () => {
  expect(telemetryKey(' phc_abcdefghijKLMNOP123 ')).toBe('phc_abcdefghijKLMNOP123')
  expect(telemetryKey('not a key')).toBe(POSTHOG_PROJECT_KEY)
  expect(telemetryKey(undefined)).toBe(POSTHOG_PROJECT_KEY)
})

it('is due once a day, counts in bounds and buckets hosts', () => {
  const day = 86_400_000
  expect(telemetryDue(null, 5)).toBe(true)
  expect(telemetryDue(1000, 1000 + day - 1)).toBe(false)
  expect(telemetryDue(1000, 1000 + day)).toBe(true)
  // A clock set back does not hold sending off until it catches up.
  expect(telemetryDue(1000 + day, 1000)).toBe(true)
  expect(countFeature(countFeature({}, 'commit'), 'commit')).toEqual({ commit: 2 })
  expect(countFeature({ commit: 10_000 }, 'commit')).toEqual({ commit: 10_000 })
  expect([0, 1, 2, 3, 5, 6, 40].map(hostBucket)).toEqual(['0', '1', '2', '3-5', '3-5', '6+', '6+'])
})

it('names every provider a snapshot can list', () => {
  expect(TELEMETRY_EVENTS.preferences.providers.values).toEqual(AGENT_PROVIDERS)
})
