import { randomUUID } from 'node:crypto'
import { AGENT_PROVIDERS, providerEnabled } from '@ramu/shared/providers/providers'
import type { AppPreferences } from '@ramu/shared/types'
import {
  POSTHOG_HOST,
  PREVIEW_INSTALL_ID,
  countFeature,
  hostBucket,
  telemetryArch,
  telemetryBody,
  telemetryDue,
  telemetryOs,
  type TelemetryCounts,
  type TelemetryDevice,
  type TelemetryEvent,
  type TelemetryFeature,
} from '@ramu/shared/telemetry'

/** Kept in app state, apart from the account: dropped whenever sharing is off, so turning it on again starts afresh. */
interface TelemetryState {
  installId: string | null
  counts: TelemetryCounts
  device: TelemetryDevice | null
  lastSentAt: number | null
}
const STATE_KEY = 'telemetry'
const EMPTY: TelemetryState = { installId: null, counts: {}, device: null, lastSentAt: null }
const SEND_TIMEOUT_MS = 10_000

export interface TelemetryOptions {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
  preferences(): Partial<AppPreferences>
  /** PostHog project key; empty means this build never sends. */
  apiKey: string
  version: string
  fetch?: typeof fetch
  now?: () => number
}

/** The method each counted feature is used through, and the arguments that say so. */
const METHOD_FEATURES: Record<string, (args: unknown[]) => TelemetryFeature[]> = {
  'thread.start': (args) => [
    'thread_started',
    ...(isWorktree(args[0]) ? (['worktree_used'] as const) : []),
    ...(filled(args[4]) ? (['attachment_sent'] as const) : []),
  ],
  'agent.start': (args) => (filled(args[3]) ? ['attachment_sent'] : []),
  'agent.startOnce': (args) => (filled(args[4]) ? ['attachment_sent'] : []),
  'agent.submit': (args) => (filled(args[3]) ? ['attachment_sent'] : []),
  'agent.submitOnce': (args) => (filled(args[4]) ? ['attachment_sent'] : []),
  'git.commit': () => ['commit'],
  'git.push': () => ['push'],
  'forge.createPullRequest': () => ['pr_created'],
  // A new routine has no id; saving an existing one edits it.
  'routines.save': (args) => (args[1] === undefined ? ['routine_created'] : []),
  'skills.confirm': () => ['skill_installed'],
  'memory.import': () => ['memory_imported'],
  'learning.apply': () => ['learning_apply'],
  'learning.undo': () => ['learning_undo'],
  'agent.rewind': () => ['rewind'],
}
const filled = (value: unknown) => Array.isArray(value) && value.length > 0
const isWorktree = (input: unknown) =>
  !!input && typeof input === 'object' && 'mode' in input && input.mode === 'worktree'

/** The features a call that succeeded used, from its method name and validated arguments. */
export function featuresOf(method: string, args: unknown[]): TelemetryFeature[] {
  return Object.hasOwn(METHOD_FEATURES, method) ? METHOD_FEATURES[method]!(args) : []
}

/**
 * Anonymous, opt-in usage sharing for this host. Counts features while the person has it on, and sends one snapshot of
 * allowlisted preferences and one batch of counts at most once a day. A failed send waits for the next day and is
 * never reported: sharing must not cost the person anything.
 */
export class TelemetryService {
  private sending = false
  private timers: NodeJS.Timeout[] = []
  constructor(private options: TelemetryOptions) {}

  available() {
    return this.options.apiKey !== ''
  }
  enabled() {
    return this.available() && this.options.preferences().shareUsage === true
  }
  private now() {
    return (this.options.now ?? Date.now)()
  }
  private state(): TelemetryState {
    return { ...EMPTY, ...this.options.getAppState<Partial<TelemetryState>>(STATE_KEY, {}) }
  }
  private save(state: TelemetryState) {
    this.options.setAppState(STATE_KEY, state)
  }
  /** An enabled host's state, with its install id made on first use; null while sharing is off. */
  private active(): TelemetryState | null {
    if (!this.enabled()) {
      this.settingsChanged()
      return null
    }
    const state = this.state()
    if (state.installId) return state
    const next = { ...state, installId: randomUUID() }
    this.save(next)
    return next
  }

  status() {
    return { available: this.available(), enabled: this.enabled(), lastSentAt: this.state().lastSentAt }
  }

  count(feature: TelemetryFeature) {
    const state = this.active()
    if (state) this.save({ ...state, counts: countFeature(state.counts, feature) })
  }

  /** Counts what a finished call used. */
  record(method: string, args: unknown[]) {
    const features = featuresOf(method, args)
    if (!features.length) return
    try {
      for (const feature of features) this.count(feature)
    } catch {
      /* Counting must never fail the call it counts. */
    }
  }

  device(device: TelemetryDevice) {
    const state = this.active()
    if (state) this.save({ ...state, device })
  }

  /** Sharing turned off forgets the install id and everything counted, so it cannot be joined to a later one. */
  settingsChanged() {
    if (this.enabled()) return
    const state = this.state()
    if (state.installId || state.device || Object.keys(state.counts).length || state.lastSentAt !== null)
      this.save(EMPTY)
  }

  private events(state: TelemetryState): TelemetryEvent[] {
    const preferences = this.options.preferences()
    const common = {
      client: 'desktop',
      app_version: this.options.version,
      os: telemetryOs(process.platform),
      arch: telemetryArch(process.arch),
    }
    const snapshot: TelemetryEvent = {
      event: 'preferences',
      properties: {
        ...common,
        learning: preferences.intelligence?.learning,
        memory: preferences.memory?.enabled,
        recall: preferences.intelligence?.crossThreadRecall,
        language: preferences.language,
        keep_awake: preferences.keepAwake,
        providers: AGENT_PROVIDERS.filter((provider) => providerEnabled(preferences.providerBinaries, provider)),
        ...(state.device
          ? { appearance: state.device.appearance, theme: state.device.theme, hosts: hostBucket(state.device.hosts) }
          : {}),
      },
    }
    const used = Object.values(state.counts).some((count) => count > 0)
    return used ? [snapshot, { event: 'features', properties: { ...common, ...state.counts } }] : [snapshot]
  }

  /** The exact JSON the next send posts; before sharing is on, with a placeholder install id. */
  preview() {
    const state = this.state()
    const body = telemetryBody({
      apiKey: this.options.apiKey,
      installId: state.installId ?? PREVIEW_INSTALL_ID,
      at: this.now(),
      events: this.events(state),
    })
    return JSON.stringify(body, null, 2)
  }

  /** Sends when sharing is on and a day has passed since the last send. */
  async tick() {
    const state = this.active()
    if (!state?.installId || this.sending || !telemetryDue(state.lastSentAt, this.now())) return
    const at = this.now()
    const body = telemetryBody({
      apiKey: this.options.apiKey,
      installId: state.installId,
      at,
      events: this.events(state),
    })
    if (!body) return
    this.sending = true
    // Marked first, so a failure waits a day instead of retrying at every tick.
    this.save({ ...state, lastSentAt: at })
    try {
      const response = await (this.options.fetch ?? fetch)(`${POSTHOG_HOST}/batch/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      })
      if (response.ok) {
        // Uses counted while the send was out are kept for the next one.
        const latest = this.state()
        const counts: TelemetryCounts = {}
        for (const [feature, count] of Object.entries(latest.counts) as [TelemetryFeature, number][]) {
          const left = count - (state.counts[feature] ?? 0)
          if (left > 0) counts[feature] = left
        }
        if (this.enabled()) this.save({ ...latest, counts })
      }
    } catch {
      /* Offline or blocked: the next day's send carries the counts. */
    } finally {
      this.sending = false
    }
  }

  /** Checks a minute after startup, then hourly; each check sends only when a day has passed. */
  start() {
    const check = () => void this.tick()
    const first = setTimeout(check, 60_000)
    const hourly = setInterval(check, 3_600_000)
    first.unref()
    hourly.unref()
    this.timers = [first, hourly]
  }

  close() {
    for (const timer of this.timers) clearInterval(timer)
    this.timers = []
  }
}
