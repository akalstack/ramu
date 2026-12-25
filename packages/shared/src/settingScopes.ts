// Where each setting lives across the hosts a person uses, and the pure logic both apps use to write it there: which
// hosts a change goes to, where hosts disagree, what waits for an offline host, and how the outcome reads.
import { sameValue, type SettingEdit, type SettingSchema, type SharedSetting } from '@ramu/shared/settingsCompatibility'
import type { SettingsMenuId } from './settingsMenu'
import type { TranslationValues } from './i18n'
import { catalogEntryFor } from './settingsCatalog'

/**
 * - `everywhere`: one value on every connected host, written to all of them in one action.
 * - `host`: only means something on one machine (its paths, screen, test devices, browser, service), so it always names
 *   the host it belongs to.
 * - `device`: kept on this desktop or phone (appearance, language, haptics); never sent to another host.
 * - `hybrid`: one value everywhere, with optional per-host overrides (a busier host runs more agents at once).
 */
export type SettingScope = 'everywhere' | 'host' | 'device' | 'hybrid'

/** Every setting a Settings row or an agent's settings tool edits (`SETTINGS_CATALOG` paths), with where it lives. */
export const SETTING_SCOPES = {
  // Models, autonomy and the work agents do follow the person to every host.
  $models: 'everywhere',
  '$models.defaultBarMode': 'everywhere',
  modelPerTask: 'everywhere',
  'startedThreads.providers': 'everywhere',
  'startedThreads.strong': 'everywhere',
  'startedThreads.mid': 'everywhere',
  'startedThreads.small': 'everywhere',
  'startedThreads.switchProviders': 'everywhere',
  'startedThreads.excludedModels': 'everywhere',
  neverPaidOverage: 'everywhere',
  'intelligence.maintenanceModel': 'everywhere',
  'intelligence.upkeepModel': 'everywhere',
  'intelligence.toolSearch': 'everywhere',
  'intelligence.learning': 'everywhere',
  'intelligence.dailyReviews': 'everywhere',
  'intelligence.archiveSkillDays': 'everywhere',
  'intelligence.crossThreadRecall': 'everywhere',
  modelCatalogLookups: 'everywhere',
  defaultAutoFallback: 'everywhere',
  'fallback.switchAt': 'everywhere',
  'fallback.order': 'everywhere',
  commitModel: 'everywhere',
  asideModel: 'everywhere',
  titleModel: 'everywhere',
  defaultAccess: 'everywhere',
  autonomy: 'everywhere',
  'goals.mode': 'everywhere',
  'advisor.enabled': 'everywhere',
  'advisor.step': 'everywhere',
  'pullRequestReview.enabled': 'everywhere',
  'pullRequestReview.step': 'everywhere',
  'memory.enabled': 'everywhere',
  'memory.dream': 'everywhere',
  'memory.staleAfterDays': 'everywhere',
  'notifications.reachMeOn': 'everywhere',
  'notifications.quietHours.enabled': 'everywhere',
  'notifications.quietHours.start': 'everywhere',
  'notifications.quietHours.end': 'everywhere',
  'notifications.notifyApprovals': 'everywhere',
  'notifications.notifyQuestions': 'everywhere',
  'notifications.notifyFinished': 'everywhere',
  'notifications.notifyFailures': 'everywhere',
  'notifications.notifyRoutines': 'everywhere',
  'notifications.notifyReviews': 'everywhere',
  'notifications.notifyArtifacts': 'everywhere',
  resumeChatsOnRestart: 'everywhere',
  asyncQuestions: 'everywhere',
  suggestNextMessage: 'everywhere',
  suggestTools: 'everywhere',
  // What Ramu calls the person is the same on every host.
  nickname: 'everywhere',
  busyMessageAction: 'everywhere',
  doneArchiveDays: 'everywhere',
  cleanupArchivedDays: 'everywhere',
  worktreeCleanupDays: 'everywhere',
  cacheCleanupHours: 'everywhere',
  scratchpadCapMb: 'everywhere',
  deleteMergedBranches: 'everywhere',
  mediaCleanupDays: 'everywhere',
  appFilesCleanupDays: 'everywhere',
  trashDays: 'everywhere',
  autoTitles: 'everywhere',
  threadsStartThreads: 'everywhere',
  threadsPerRequest: 'everywhere',
  liveViewDesktop: 'everywhere',
  defaultCheckoutMode: 'everywhere',
  worktreeBranchNaming: 'everywhere',
  worktreeBranchInstructions: 'everywhere',
  worktreeBranchPrefix: 'everywhere',
  autoPull: 'everywhere',
  removeAgentCredits: 'everywhere',
  fixChecksUntilGreen: 'everywhere',
  addressReviewComments: 'everywhere',
  commitStyle: 'everywhere',
  commitInstructions: 'everywhere',
  defaultCommitBranch: 'everywhere',
  pullMode: 'everywhere',
  localCrashReports: 'everywhere',
  shareUsage: 'everywhere',
  // One machine's own hardware, browser, test devices and service.
  'testDevices.iosModel': 'host',
  'testDevices.androidModel': 'host',
  'testDevices.keepWarm': 'host',
  'testDevices.maxRunning': 'host',
  'testDevices.slim': 'host',
  'agentBrowser.agentBrowser': 'host',
  'agentBrowser.defaultProfileId': 'host',
  keepAwake: 'host',
  // Each host keeps its own chats, as it keeps its own linked chat apps.
  inAppChat: 'host',
  chatHistoryDays: 'host',
  toolDetailsDays: 'everywhere',
  // The same everywhere unless one host needs its own: a bigger machine runs more at once, a shared server updates on
  // its own schedule.
  agentsAtOnce: 'hybrid',
  heavyCommandsAtOnce: 'hybrid',
  subagents: 'hybrid',
  reportsTogetherSeconds: 'hybrid',
  warmHelpers: 'hybrid',
  appAutoUpdate: 'hybrid',
  appUpdateChecks: 'hybrid',
  updateWait: 'hybrid',
  providerUpdateChecks: 'hybrid',
  // This desktop or phone only.
  language: 'device',
  accent: 'device',
  fontFamily: 'device',
  fontSize: 'device',
  reduceMotion: 'device',
  fontSmoothing: 'device',
  previewTabs: 'device',
  defaultMarkdownView: 'device',
  editorFontSize: 'device',
  terminalFontSize: 'device',
  defaultTerminalDock: 'device',
  terminalTabPosition: 'device',
} as const satisfies Record<string, SettingScope>

/** Settings outside the catalog that Settings still writes, by the group they belong to. */
const GROUP_SCOPES: Readonly<Record<string, SettingScope>> = {
  providerBinaries: 'host',
  agentBrowser: 'host',
  testDevices: 'host',
  sidebarWidth: 'device',
  haptics: 'device',
  appearance: 'device',
  textSize: 'device',
}

/** Where a setting lives: its own entry, else its group's, else `everywhere`. */
export function settingScope(path: string): SettingScope {
  const own = (SETTING_SCOPES as Readonly<Record<string, SettingScope>>)[path]
  if (own) return own
  const parts = path.split('.')
  for (let length = parts.length - 1; length > 0; length--) {
    const group = (SETTING_SCOPES as Readonly<Record<string, SettingScope>>)[parts.slice(0, length).join('.')]
    if (group) return group
  }
  return GROUP_SCOPES[parts[0]!] ?? 'everywhere'
}

/**
 * What a page of Settings is mostly about, for the line under its title: a `host` page edits one machine and offers a
 * host switcher, a `device` page is this device's own. Rows whose own scope differs from their page say so themselves.
 */
export const SECTION_SCOPES: Readonly<Record<SettingsMenuId, SettingScope>> = {
  identities: 'host',
  account: 'host',
  providers: 'host',
  memory: 'everywhere',
  notifications: 'everywhere',
  workflows: 'everywhere',
  review: 'everywhere',
  goals: 'everywhere',
  models: 'everywhere',
  connectors: 'host',
  skills: 'host',
  projects: 'host',
  threads: 'everywhere',
  browser: 'host',
  computer: 'host',
  devices: 'host',
  git: 'everywhere',
  'agent-setup': 'host',
  usage: 'everywhere',
  remote: 'host',
  'chat-apps': 'host',
  system: 'host',
  appearance: 'device',
  editor: 'device',
  shortcuts: 'device',
  about: 'host',
}

/** A host as the write planner sees it. `settings` is what it last reported, also for an offline host read earlier. */
export interface ScopeHost {
  id: string
  name: string
  online: boolean
  /** This device may not change settings there (view-only pairing or no Change settings permission). */
  locked?: boolean
  settings?: readonly SharedSetting[]
}

/** The value every host shares, and the hosts holding a value of their own. */
export interface SettingSpread {
  /** The shared value: the one most hosts hold, ties going to `preferred`'s. Undefined when no host knows the setting. */
  value: unknown
  /** Hosts that know the setting and hold another value: "Differs" for `everywhere`, overrides for `hybrid`. */
  differing: { id: string; name: string; value: unknown; locked: boolean }[]
  /** Hosts that answered but run a Ramu that does not know the setting. */
  unknown: { id: string; name: string }[]
}

const valueOn = (host: ScopeHost, path: string) => host.settings?.find((field) => field.path === path)

/** Where hosts stand on one setting. Offline hosts are left out: what they last said may be out of date. */
export function settingSpread(path: string, hosts: readonly ScopeHost[], preferred?: string): SettingSpread {
  const known = hosts.filter((host) => host.online && host.settings)
  const holding = known.flatMap((host) => {
    const field = valueOn(host, path)
    return field ? [{ host, value: field.value }] : []
  })
  const counts: { value: unknown; count: number; preferred: boolean }[] = []
  for (const { host, value } of holding) {
    const entry = counts.find((item) => sameValue(item.value, value))
    if (entry) {
      entry.count++
      entry.preferred ||= host.id === preferred
    } else counts.push({ value, count: 1, preferred: host.id === preferred })
  }
  const best = counts.reduce<(typeof counts)[number] | undefined>(
    (top, item) =>
      !top || item.count > top.count || (item.count === top.count && item.preferred && !top.preferred) ? item : top,
    undefined,
  )
  return {
    value: best?.value,
    differing: best
      ? holding
          .filter(({ value }) => !sameValue(value, best.value))
          .map(({ host, value }) => ({ id: host.id, name: host.name, value, locked: !!host.locked }))
      : [],
    unknown: known.filter((host) => !valueOn(host, path)).map(({ id, name }) => ({ id, name })),
  }
}

/** A change waiting for an offline host, applied when it connects again. The newest change to a setting wins. */
export interface QueuedSettingWrite {
  host: string
  path: string
  value: unknown
  at: number
  /**
   * The host's value when the change was first held, as last read from it. A host that comes back holding another value
   * was changed meanwhile; the held change still wins, and the person is told (`queuedConflicts`).
   */
  before?: unknown
}

/** What saving a set of changes does on each host. */
export interface SettingWritePlan {
  /** Every host some change is meant for, whether it takes an edit, already holds the value, or waits offline. */
  hosts: string[]
  /** Connected hosts and the edits each takes now. */
  writes: { host: string; edits: SettingEdit[] }[]
  /** Changes held for hosts that are offline. */
  queued: QueuedSettingWrite[]
  /** Hosts that cannot take a change from here: an older Ramu without the setting, or a read-only pairing. */
  skipped: { host: string; path: string; reason: 'unknown' | 'locked' }[]
}

/**
 * Plans where each change goes. `editing` is the host a `host` setting belongs to and `device` is this device's own
 * host. An `everywhere` change goes to every host and a `hybrid` one to every host without an override (`overrides`,
 * the hosts that held their own value before the change). With `only`, the person chose one host for the page, so an
 * `everywhere` or `hybrid` change goes to that host alone (a `hybrid` one becomes its own value there). Hosts that
 * already hold the value take no edit.
 */
export function planSettingWrites({
  changes,
  hosts,
  editing,
  device,
  overrides = {},
  only,
  at,
  scopeOf = settingScope,
}: {
  changes: readonly { path: string; value: unknown }[]
  hosts: readonly ScopeHost[]
  editing: string
  device: string
  overrides?: Readonly<Record<string, readonly string[]>>
  /** The one host shared settings go to, instead of every host. */
  only?: string
  at: number
  scopeOf?: (path: string) => SettingScope
}): SettingWritePlan {
  const writes = new Map<string, SettingEdit[]>()
  const plan: SettingWritePlan = { hosts: [], writes: [], queued: [], skipped: [] }
  // A host refuses a batch naming a setting twice, so each is planned once, with its latest value.
  for (const { path, value } of new Map(changes.map((change) => [change.path, change])).values()) {
    const scope = scopeOf(path)
    const targets = hosts.filter((host) =>
      scope === 'host'
        ? host.id === editing
        : scope === 'device'
          ? host.id === device
          : only !== undefined
            ? host.id === only
            : scope === 'hybrid'
              ? !overrides[path]?.includes(host.id)
              : true,
    )
    for (const host of targets) {
      if (!plan.hosts.includes(host.id)) plan.hosts.push(host.id)
      const field = valueOn(host, path)
      if (!host.online) {
        // An offline host read before that does not know the setting would refuse it when back; nothing to hold.
        if (host.settings && !field) continue
        if (field && sameValue(field.value, value)) continue
        plan.queued.push({ host: host.id, path, value, at, ...(field ? { before: field.value } : {}) })
        continue
      }
      // A host already holding the value needs nothing from here, whether or not this device may change it.
      if (field && sameValue(field.value, value)) continue
      if (host.locked) {
        plan.skipped.push({ host: host.id, path, reason: 'locked' })
        continue
      }
      if (!field) {
        plan.skipped.push({ host: host.id, path, reason: 'unknown' })
        continue
      }
      const edits = writes.get(host.id) ?? []
      edits.push({ path, schema: field.schema, before: field.value, value })
      writes.set(host.id, edits)
    }
  }
  plan.writes = [...writes].map(([host, edits]) => ({ host, edits }))
  return plan
}

/** The most changes a device holds for offline hosts; the oldest go first past it. */
const QUEUE_LIMIT = 500

/** Adds changes for offline hosts; a newer change to the same setting on the same host replaces the older one. */
export function queueSettingWrites(
  queue: readonly QueuedSettingWrite[],
  writes: readonly QueuedSettingWrite[],
): QueuedSettingWrite[] {
  const replaced = (write: QueuedSettingWrite) =>
    queue.find((held) => held.host === write.host && held.path === write.path)
  const next = queue.filter((held) => !writes.some((write) => write.host === held.host && write.path === held.path))
  // A setting changed again while its host is still away keeps the value the host had when it was first held.
  const added = writes.map((write) => {
    const earlier = replaced(write)
    return earlier && 'before' in earlier ? { ...write, before: earlier.before } : write
  })
  return onePerSetting([...next, ...added]).slice(-QUEUE_LIMIT)
}

/**
 * The queue with one change per setting and host, the last one winning. v1.1.0-rc.4 could hold a setting twice, which
 * its host then refused on every connection, so what it stored is read through this too.
 */
function onePerSetting(queue: readonly QueuedSettingWrite[]): QueuedSettingWrite[] {
  return [...new Map(queue.map((held) => [JSON.stringify([held.host, held.path]), held])).values()]
}

/** The queue without the held changes to `paths` on `host`, as when the person discards them. */
export function dropSettingWrites(
  queue: readonly QueuedSettingWrite[],
  host: string,
  paths: readonly string[],
): QueuedSettingWrite[] {
  return queue.filter((held) => held.host !== host || !paths.includes(held.path))
}

/** The changes held for one host, and the queue without them. */
export function takeSettingWrites(
  queue: readonly QueuedSettingWrite[],
  host: string,
): { writes: QueuedSettingWrite[]; rest: QueuedSettingWrite[] } {
  return { writes: queue.filter((held) => held.host === host), rest: queue.filter((held) => held.host !== host) }
}

/** A stored queue, keeping only well-formed entries; anything unreadable reads as empty. */
export function parseSettingQueue(raw: string | null): QueuedSettingWrite[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return onePerSetting(
      parsed.filter(
        (entry): entry is QueuedSettingWrite =>
          !!entry &&
          typeof entry === 'object' &&
          typeof (entry as QueuedSettingWrite).host === 'string' &&
          typeof (entry as QueuedSettingWrite).path === 'string' &&
          typeof (entry as QueuedSettingWrite).at === 'number' &&
          'value' in entry,
      ),
    ).slice(-QUEUE_LIMIT)
  } catch {
    return []
  }
}

/** The two picker-style rows, which are also fields inside `$models`. */
const MODEL_MODES: Record<string, 'defaultBarMode' | 'mobileBarMode'> = {
  '$models.defaultBarMode': 'defaultBarMode',
  '$models.mobileBarMode': 'mobileBarMode',
}

/**
 * A host up to v1.1.0-rc.4 refuses a batch holding the model sets and a picker style together, so a picker style held
 * beside the sets goes inside them.
 */
function foldModelModes(writes: readonly QueuedSettingWrite[]): readonly QueuedSettingWrite[] {
  const sets = writes.find((write) => write.path === '$models')
  const modes = writes.filter((write) => write.path in MODEL_MODES)
  if (!sets || !sets.value || typeof sets.value !== 'object' || !modes.length) return writes
  const value: Record<string, unknown> = { ...sets.value }
  for (const mode of modes) {
    // `inherit` is how the phone row says there is no separate phone style.
    if (mode.value === 'inherit') delete value.mobileBarMode
    else value[MODEL_MODES[mode.path]!] = mode.value
  }
  return writes
    .filter((write) => !(write.path in MODEL_MODES))
    .map((write) => (write === sets ? { ...sets, value } : write))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * `draft` moved onto what is saved now: a value the person had not changed since `before` takes the value in `after`,
 * so a change made elsewhere is never read as theirs, shown as unsaved or written back over. Their own changes stay.
 */
export function rebaseDraft<T>(draft: T, before: T, after: T): T {
  if (sameValue(draft, before)) return structuredClone(after)
  if (sameValue(before, after) || !isRecord(draft) || !isRecord(before) || !isRecord(after)) return draft
  const next: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(draft), ...Object.keys(after)])) {
    const value = rebaseDraft(draft[key], before[key], after[key])
    if (value !== undefined) next[key] = value
  }
  return next as T
}

/**
 * The edits a host that just came back takes from what was held for it, against what it reports now. A setting it
 * already holds, or no longer knows, is dropped.
 */
export function queuedEdits(writes: readonly QueuedSettingWrite[], settings: readonly SharedSetting[]): SettingEdit[] {
  return foldModelModes(writes).flatMap((write) => {
    const field = settings.find((entry) => entry.path === write.path)
    return field && !sameValue(field.value, write.value)
      ? [{ path: write.path, schema: field.schema, before: field.value, value: write.value }]
      : []
  })
}

/** A refusal about this device rather than the change, so what it holds is still good once the person allows it. */
const DEVICE_REFUSAL = /This device (needs the \w+ permission|is a viewer)/

/** A host's saved-value refusal, with the reason it gave. */
export interface RefusedSetting {
  path: string
  reason: string
}

/** Whether a host answered with a raw schema issue list (Zod prints one as JSON) rather than a sentence for people. */
function isSchemaIssueDump(message: string): boolean {
  const text = message.trim().replace(/^Error:\s*/, '')
  if (!text.startsWith('[')) return false
  try {
    const issues: unknown = JSON.parse(text)
    return (
      Array.isArray(issues) &&
      issues.length > 0 &&
      issues.every(
        (issue) =>
          !!issue &&
          typeof issue === 'object' &&
          Array.isArray((issue as { path?: unknown }).path) &&
          typeof (issue as { message?: unknown }).message === 'string',
      )
    )
  } catch {
    return false
  }
}

/**
 * The short sentence to show when a host refuses a settings save: its own readable reason, or a sentence naming the host
 * instead of the schema issue list a validation failure prints, with the full detail in the logs. Null when the host's
 * own reason can be shown as it is.
 */
export function settingsSaveError(host: string, reason: unknown, t: Translate): string | null {
  const detail =
    reason && typeof reason === 'object' && typeof (reason as { message?: unknown }).message === 'string'
      ? (reason as { message: string }).message
      : String(reason ?? '')
  if (!isSchemaIssueDump(detail)) return null
  console.error(`[ramu] Couldn’t save settings on ${host}: ${detail}`)
  return t('Couldn’t save this setting on {0}', { 0: host })
}

/**
 * Saves these edits to one host without letting one it refuses hold back the rest: the batch goes first, and if it is
 * refused each edit goes alone. Throws, with nothing to drop, when the host cannot be reached (`reachable`) or this
 * device may not change its settings.
 */
export async function patchSettingEdits(
  edits: readonly SettingEdit[],
  patch: (edits: SettingEdit[]) => Promise<unknown>,
  reachable: () => Promise<unknown>,
): Promise<{ refused: RefusedSetting[] }> {
  const attempt = async (batch: SettingEdit[]): Promise<string | null> => {
    try {
      await patch(batch)
      return null
    } catch (error) {
      const reason = (error as { message?: string } | null)?.message ?? String(error)
      if (DEVICE_REFUSAL.test(reason)) throw error
      await reachable()
      return reason
    }
  }
  const reason = await attempt([...edits])
  if (reason === null) return { refused: [] }
  if (edits.length === 1) return { refused: [{ path: edits[0]!.path, reason }] }
  const refused: RefusedSetting[] = []
  for (const edit of edits) {
    const alone = await attempt([edit])
    if (alone !== null) refused.push({ path: edit.path, reason: alone })
  }
  return { refused }
}

/** The one line that tells the person which changes a host would not take, with the reason it gave. */
export function refusalNotice(
  host: string,
  refused: readonly RefusedSetting[],
  t: Translate,
  reason = refused[0]?.reason ?? '',
): string {
  const titles = refused.map(({ path }) => {
    const title = catalogEntryFor(path)?.title
    return title ? t(title) : path
  })
  return t('{0} didn’t accept a change to {1}, so it was dropped: {2}', {
    0: host,
    1: titles.join(', '),
    2: settingsSaveError(host, reason, t) ?? reason,
  })
}

/**
 * The held changes whose host came back holding a value other than the one it had when they were held, and other than
 * the held one: someone changed it there meanwhile. The held change is still applied; these are what to tell the person.
 */
export function queuedConflicts(
  writes: readonly QueuedSettingWrite[],
  settings: readonly SharedSetting[],
): QueuedSettingWrite[] {
  return writes.filter((write) => {
    if (!('before' in write)) return false
    const field = settings.find((entry) => entry.path === write.path)
    return !!field && !sameValue(field.value, write.before) && !sameValue(field.value, write.value)
  })
}

/** The most hosts a device keeps last-known settings for; the least recently read go first past it. */
export const LAST_KNOWN_LIMIT = 16

/** A host's settings as last read on this device, with when, for showing and changing them while it is offline. */
export interface LastKnownSettings<T> {
  at: number
  value: T
}

function isLastKnown<T>(entry: unknown): entry is LastKnownSettings<T> {
  return (
    !!entry && typeof entry === 'object' && typeof (entry as LastKnownSettings<T>).at === 'number' && 'value' in entry
  )
}

/** One host's stored last-known settings; anything unreadable reads as none. */
export function parseLastKnownEntry<T>(raw: string | null | undefined): LastKnownSettings<T> | undefined {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return isLastKnown<T>(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** The stored last-known settings of every host, kept together; anything unreadable reads as empty. */
export function parseLastKnown<T>(raw: string | null | undefined): Record<string, LastKnownSettings<T>> {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, LastKnownSettings<T>] =>
        isLastKnown<T>(entry[1]),
      ),
    )
  } catch {
    return {}
  }
}

/** The stored last-known settings with `host`'s replaced by `value`, read at `at`, keeping the most recent hosts. */
export function rememberLastKnown<T>(raw: string | null | undefined, host: string, value: T, at: number): string {
  const entries = Object.entries(parseLastKnown<T>(raw)).filter(([id]) => id !== host)
  entries.push([host, { at, value }])
  entries.sort((a, b) => a[1].at - b[1].at)
  return JSON.stringify(Object.fromEntries(entries.slice(-LAST_KNOWN_LIMIT)))
}

/** How a save across hosts went, for the line that reports it. */
export interface SettingWriteOutcome {
  saved: string[]
  queued: string[]
  failed: string[]
  /** The failed hosts this device may only view, which trying again would not change. */
  readOnly?: string[]
}

/**
 * How a planned save went, by host name: a connected host the change was for is saved unless its write `failed` or it
 * could not be changed from here; an offline one with something held is queued.
 */
export function writeOutcome(
  plan: SettingWritePlan,
  hosts: readonly ScopeHost[],
  failed: readonly string[],
): SettingWriteOutcome {
  const name = (id: string) => hosts.find((host) => host.id === id)?.name ?? id
  const queued = new Set(plan.queued.map((write) => write.host))
  const refused = new Set([
    ...failed,
    ...plan.skipped.filter((skip) => skip.reason === 'locked').map((skip) => skip.host),
  ])
  const online = (id: string) => hosts.find((host) => host.id === id)?.online ?? false
  // A host on an older Ramu that knows none of the changed settings took no part in the save.
  const apart = (id: string) =>
    plan.skipped.some((skip) => skip.host === id && skip.reason === 'unknown') &&
    !plan.writes.some((write) => write.host === id)
  const readOnly = plan.hosts
    .filter((id) => !failed.includes(id) && plan.skipped.some((skip) => skip.host === id && skip.reason === 'locked'))
    .map(name)
  return {
    saved: plan.hosts.filter((id) => online(id) && !refused.has(id) && !apart(id)).map(name),
    queued: plan.hosts.filter((id) => queued.has(id)).map(name),
    failed: plan.hosts.filter((id) => refused.has(id)).map(name),
    ...(readOnly.length ? { readOnly } : {}),
  }
}

export type Translate = (text: string, values?: TranslationValues) => string

const names = (list: readonly string[]) => list.join(', ')

/**
 * The short line a save leaves: "Saved on 3 hosts", or "Saved on 2 of 3 · Mini offline, will apply when it's back".
 * `tone` colours its dot and `retry` offers trying the held or failed hosts again.
 */
export function writeStatus(
  outcome: SettingWriteOutcome,
  t: Translate,
): { text: string; tone: 'ok' | 'pending' | 'bad'; retry: boolean } {
  const total = outcome.saved.length + outcome.queued.length + outcome.failed.length
  const done = outcome.saved.length
  if (!outcome.queued.length && !outcome.failed.length)
    return {
      text: total === 1 ? t('Saved on {0}', { 0: outcome.saved[0] }) : t('Saved on {0} hosts', { 0: total }),
      tone: 'ok',
      retry: false,
    }
  const parts = [t('Saved on {0} of {1}', { 0: done, 1: total })]
  if (outcome.queued.length) parts.push(t('{0} offline, will apply when it’s back', { 0: names(outcome.queued) }))
  if (outcome.failed.length) parts.push(t('{0} didn’t save', { 0: names(outcome.failed) }))
  const retry = outcome.queued.length > 0 || outcome.failed.some((host) => !outcome.readOnly?.includes(host))
  return { text: parts.join(' · '), tone: outcome.failed.length ? 'bad' : 'pending', retry }
}

/** "Differs on 1 host", or the hosts' count. */
export const differsText = (count: number, t: Translate) =>
  count === 1 ? t('Differs on 1 host') : t('Differs on {0} hosts', { 0: count })

/** What a row or page says about where its setting lives. */
export function scopeLabel(scope: SettingScope, host: string, t: Translate): string {
  if (scope === 'device') return t('This device')
  if (scope === 'host') return host
  return t('Every host')
}

/** The values an override can take, for a setting simple enough to pick from a short list; empty otherwise. */
export function overrideChoices(schema: SettingSchema | undefined): unknown[] {
  if (!schema) return []
  const types = Array.isArray(schema.type) ? (schema.type as unknown[]) : [schema.type]
  const anyOf = (schema.anyOf as SettingSchema[] | undefined) ?? []
  const nullable = types.includes('null') || anyOf.some((entry) => entry.type === 'null')
  const base = anyOf.find((entry) => entry.type !== 'null') ?? schema
  const baseTypes = Array.isArray(base.type) ? (base.type as unknown[]) : [base.type]
  const choices: unknown[] = nullable ? [null] : []
  if (base.enum) return [...choices, ...base.enum]
  if (baseTypes.includes('boolean')) return [...choices, true, false]
  if (baseTypes.includes('integer') || baseTypes.includes('number')) {
    const low = typeof base.minimum === 'number' ? base.minimum : undefined
    const high = typeof base.maximum === 'number' ? base.maximum : undefined
    if (low === undefined || high === undefined || high - low > 40) return []
    for (let value = low; value <= high; value++) choices.push(value)
    return choices
  }
  return []
}
