// Type-only, so the phone's tests can load this file without resolving other modules.
import type { AgentProvider } from './types/agent'

/**
 * Anonymous, opt-in usage counts sent to PostHog Cloud (EU). This file is the single allowlist: an event carries only
 * the properties named here, each an enum, a boolean, a bounded integer, a list of known ids or Ramu's own version.
 * Nothing the person typed or named (paths, projects, hosts, threads, prompts, emails) can pass, and the only id is a
 * random install id that is not tied to the account.
 */
export const POSTHOG_HOST = 'https://eu.i.posthog.com'
/** PostHog's public project key for builds that send. Empty: this build never sends. */
export const POSTHOG_PROJECT_KEY = 'phc_sPYcVZ6spFQg6r5zLDYrZ9s5aNUzmMaEro2E9RFQCyjL'
/** At most one send a day. */
export const TELEMETRY_INTERVAL_MS = 86_400_000
/** One count can say "used a lot" without telling how much a single person works. */
const MAX_COUNT = 10_000

/** What people use, counted since the last send. */
export const TELEMETRY_FEATURES = [
  'thread_started',
  'worktree_used',
  'attachment_sent',
  'commit',
  'push',
  'pr_created',
  'schedule_created',
  'skill_installed',
  'memory_imported',
  'learning_apply',
  'learning_undo',
  'rewind',
  'voice_input',
  'quote_reply',
] as const
export type TelemetryFeature = (typeof TELEMETRY_FEATURES)[number]
/** Features only the interface sees, which it reports to its host; the host counts the rest itself. */
export const UI_TELEMETRY_FEATURES = ['voice_input', 'quote_reply'] as const satisfies readonly TelemetryFeature[]
export type UiTelemetryFeature = (typeof UI_TELEMETRY_FEATURES)[number]
/** What only the desktop knows for the snapshot: its appearance, its theme and how many hosts it lists. */
export interface TelemetryDevice {
  appearance: 'system' | 'light' | 'dark'
  theme: 'built_in' | 'custom'
  hosts: number
}
export type TelemetryCounts = Partial<Record<TelemetryFeature, number>>

/** The provider ids a snapshot may name; a test keeps it equal to `AGENT_PROVIDERS`. */
const PROVIDER_IDS = [
  'claude-code',
  'codex',
  'opencode',
  'cursor',
  'antigravity',
] as const satisfies readonly AgentProvider[]

const HOST_BUCKETS = ['0', '1', '2', '3-5', '6+'] as const
export type HostBucket = (typeof HOST_BUCKETS)[number]

type Property =
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'boolean' }
  | { kind: 'integer'; max: number }
  | { kind: 'ids'; values: readonly string[] }
  | { kind: 'version' }

const oneOf = (...values: string[]): Property => ({ kind: 'enum', values })
const flag: Property = { kind: 'boolean' }
const common = {
  client: oneOf('desktop', 'phone'),
  app_version: { kind: 'version' },
  os: oneOf('macos', 'linux', 'windows', 'ios', 'android', 'other'),
  arch: oneOf('arm64', 'x64', 'other'),
} satisfies Record<string, Property>

/** Every event and the properties it may carry. */
export const TELEMETRY_EVENTS = {
  /** A once-a-day snapshot of options people choose. */
  preferences: {
    ...common,
    sidebar_list: oneOf('projects', 'recent'),
    learning: oneOf('off', 'review', 'auto'),
    memory: flag,
    recall: flag,
    appearance: oneOf('system', 'light', 'dark'),
    theme: oneOf('built_in', 'custom'),
    language: oneOf('system', 'en', 'id'),
    text_size: oneOf('default', 'large', 'larger'),
    keep_awake: flag,
    hosts: oneOf(...HOST_BUCKETS),
    providers: { kind: 'ids', values: PROVIDER_IDS },
  },
  /** A once-a-day batch of how often each feature was used since the last one. */
  features: {
    ...common,
    ...(Object.fromEntries(
      TELEMETRY_FEATURES.map((feature) => [feature, { kind: 'integer', max: MAX_COUNT }]),
    ) as Record<TelemetryFeature, Property>),
  },
} satisfies Record<string, Record<string, Property>>
export type TelemetryEventName = keyof typeof TELEMETRY_EVENTS

export interface TelemetryEvent {
  event: TelemetryEventName
  properties: Record<string, unknown>
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-z]{1,12}(?:\.\d{1,4})?)?$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const KEY = /^phc_[A-Za-z0-9]{10,80}$/

function allowed(property: Property, value: unknown): unknown {
  switch (property.kind) {
    case 'enum':
      return typeof value === 'string' && property.values.includes(value) ? value : undefined
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0
        ? Math.min(value, property.max)
        : undefined
    case 'ids':
      return Array.isArray(value) ? [...new Set(value.filter((id) => property.values.includes(id)))].sort() : undefined
    case 'version':
      return typeof value === 'string' && VERSION.test(value) ? value : undefined
  }
}

/** The event's properties that its catalog entry names and whose values it allows; everything else is dropped. */
export function telemetryProperties(event: TelemetryEventName, properties: Record<string, unknown>) {
  const catalog: Record<string, Property> = TELEMETRY_EVENTS[event]
  const kept: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(properties)) {
    const property = Object.hasOwn(catalog, name) ? catalog[name] : undefined
    const clean = property ? allowed(property, value) : undefined
    if (clean !== undefined) kept[name] = clean
  }
  return kept
}

/**
 * The body of one POST to PostHog's `/batch/` endpoint. Person profiles and GeoIP are off, so PostHog keeps neither a
 * profile nor a location for the install id. Null when the install id is not a random UUID.
 */
export function telemetryBody(input: { apiKey: string; installId: string; at: number; events: TelemetryEvent[] }) {
  if (!UUID.test(input.installId)) return null
  const timestamp = new Date(input.at).toISOString()
  return {
    api_key: input.apiKey,
    batch: input.events.map(({ event, properties }) => ({
      event,
      distinct_id: input.installId,
      timestamp,
      properties: {
        ...telemetryProperties(event, properties),
        $process_person_profile: false,
        $geoip_disable: true,
        $lib: 'ramu',
      },
    })),
  }
}

/** The key a build sends with: a well-formed override (a maintainer's build), else the built-in one. */
export function telemetryKey(override: string | undefined): string {
  const key = override?.trim()
  return key && KEY.test(key) ? key : POSTHOG_PROJECT_KEY
}

/** Whether a day has passed since the last send. */
export const telemetryDue = (lastSentAt: number | null, now: number) =>
  lastSentAt === null || now - lastSentAt >= TELEMETRY_INTERVAL_MS || now < lastSentAt

/** One more use of a feature, bounded. */
export const countFeature = (counts: TelemetryCounts, feature: TelemetryFeature): TelemetryCounts => ({
  ...counts,
  [feature]: Math.min((counts[feature] ?? 0) + 1, MAX_COUNT),
})

/** A count of hosts as a range, so the number never singles anyone out. */
export function hostBucket(count: number): HostBucket {
  if (count <= 0) return '0'
  if (count <= 2) return String(count) as HostBucket
  return count <= 5 ? '3-5' : '6+'
}

/** Node's or React Native's platform name as the catalog has it. */
export function telemetryOs(platform: string) {
  const names: Record<string, string> = {
    darwin: 'macos',
    linux: 'linux',
    win32: 'windows',
    ios: 'ios',
    android: 'android',
  }
  return names[platform] ?? 'other'
}

export const telemetryArch = (arch: string) => (arch === 'arm64' || arch === 'x64' ? arch : 'other')

/** The install id a preview shows before one exists. */
export const PREVIEW_INSTALL_ID = '00000000-0000-4000-8000-000000000000'
