import { ASKER_PROVIDERS, ASKER_STAYS } from '@ramu/shared/providers/askers'
import type { NoFallbackReason } from '../providers/routing'
import type { AgentProvider, AgentSessionState, AgentSettings, ProviderCatalog, ReasoningEffort, Task } from '../types'
import {
  AGENT_PROVIDERS,
  providerEnabled,
  providerName,
  usableAccountId,
  type ProviderConfiguration,
} from '../providers/providers'
import { choosesSpeed } from '../providers/routing'
import { isDoneThread } from '../doneThreads'
import { nestUnderParents, parentThreadId } from '../workThreads'
import { isUnknownMethodError } from '../unknownMethod'
import { chatsSection } from './conversations'
import { followChoice, type LimitChoice, type LimitMove } from './startLimit'

export { isUnknownMethodError }

/** Only the model and login fields a bulk model change alters; access, autoFallback and autoResume stay each item's own. */
export interface BulkModelChoice {
  provider: AgentProvider
  /** Empty string means the provider's default model. */
  model: string
  effort: ReasoningEffort | null
  /** Pinned login id; absent uses the provider's default enabled login on that host. */
  accountId?: string
  serviceTier?: 'standard' | 'fast'
}

/** One item in a bulk model/login change request. */
export interface BulkModelItemRequest {
  taskId: string
  choice: BulkModelChoice
}

/** Why one item in a bulk model/login change was skipped instead of changed. */
export type BulkModelSkipReason =
  | 'not-found'
  | 'archived'
  | 'done'
  | 'no-session'
  | 'unchanged'
  | 'provider-disabled'
  | 'account-disabled'
  | 'account-mismatch'
  | 'model-unavailable'
  | 'effort-unsupported'
  | 'fast-unsupported'
  | 'handoff-too-large'
  | 'in-progress'
  | 'asks-only'
  | 'host-offline'
  | 'view-only'
  | 'unsupported-host'
  | 'error'

/** Per-item outcome of a bulk model/login change, carrying `previous` so Undo restores each item's own prior model and login. */
export interface BulkModelItemResult {
  taskId: string
  hostId?: string
  status: 'applied' | 'skipped'
  /** True while the thread has a running turn or waits on input, so the switch takes effect on its next turn. */
  deferred?: boolean
  previous?: BulkModelChoice
  applied?: BulkModelChoice
  reason?: BulkModelSkipReason
  message?: string
}

/** Result of `agent.configureBulk`. */
export interface BulkModelChangeResult {
  results: BulkModelItemResult[]
}

/** Whether a chat's bulk model dialog targets only the chat or the chat and all threads nested under it. */
export type BulkModelScope = 'chat-only' | 'chat-and-threads'

/** One task in the scope of a bulk model change, with its host and tree depth under the chat. */
export interface BulkModelScopedItem<T> {
  task: T
  hostId: string
  taskId: string
  depth: number
  isRoot: boolean
}

/** Pre-flight assessment of one item before applying, so the checklist shows what applies, defers, or skips and why. */
export interface BulkModelPreview {
  status: 'apply' | 'defer' | 'skip'
  reason?: BulkModelSkipReason
  message?: string
}

/** Extract the model/login slice of an `AgentSettings` object. */
export function bulkModelChoiceFromSettings(settings: AgentSettings): BulkModelChoice {
  return {
    provider: settings.provider,
    model: settings.model,
    effort: settings.effort,
    ...(settings.accountId ? { accountId: settings.accountId } : {}),
    serviceTier: settings.serviceTier ?? 'standard',
  }
}

/** Merge a bulk model/login choice onto a thread's existing settings, keeping its access, fallback and autoResume. */
export function mergeBulkModelChoice(current: AgentSettings, choice: BulkModelChoice): AgentSettings {
  const { accountId: _prevAccount, ...rest } = current
  return {
    ...rest,
    provider: choice.provider,
    model: choice.model,
    effort: choice.effort,
    serviceTier: choice.serviceTier ?? 'standard',
    ...(choice.accountId ? { accountId: choice.accountId } : {}),
  }
}

/** Normalize an accountId for equality checks (`undefined` and `'default'` are the same default login). */
const normalizedAccount = (accountId?: string) => accountId || 'default'

/** Whether two bulk model choices represent the same provider, model, effort, service tier and login. */
export function sameBulkModelChoice(a: BulkModelChoice, b: BulkModelChoice): boolean {
  return (
    a.provider === b.provider &&
    a.model === b.model &&
    (a.effort ?? null) === (b.effort ?? null) &&
    (a.serviceTier ?? 'standard') === (b.serviceTier ?? 'standard') &&
    normalizedAccount(a.accountId) === normalizedAccount(b.accountId)
  )
}

/**
 * Check whether `provider` and `accountId` can be used on a host with `config`. Never silently substitutes another
 * login when the requested `accountId` does not belong to `provider` on that host.
 */
export function validateBulkAccountOnConfig(
  config: ProviderConfiguration | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
):
  | { ok: true; accountId?: string }
  | { ok: false; reason: 'provider-disabled' | 'account-disabled' | 'account-mismatch'; message: string } {
  if (!providerEnabled(config, provider))
    return {
      ok: false,
      reason: 'provider-disabled',
      message: `${providerName(provider)} is turned off in Settings → Providers.`,
    }
  const prefs = config?.[provider]
  if (accountId && accountId !== 'default') {
    const account = prefs?.accounts?.find((entry) => entry.id === accountId)
    if (!account) {
      const other = AGENT_PROVIDERS.find(
        (candidate) => candidate !== provider && config?.[candidate]?.accounts?.some((entry) => entry.id === accountId),
      )
      return {
        ok: false,
        reason: 'account-mismatch',
        message: other
          ? `That login belongs to ${providerName(other)}, not ${providerName(provider)}.`
          : `That ${providerName(provider)} login is not set up on this host.`,
      }
    }
    if (account.enabled === false)
      return {
        ok: false,
        reason: 'account-disabled',
        message: `The ${providerName(provider)} account "${account.name || account.id}" is turned off in Settings → Providers.`,
      }
    return { ok: true, accountId }
  }
  if (accountId === 'default') {
    if (prefs?.defaultAccountEnabled === false)
      return {
        ok: false,
        reason: 'account-disabled',
        message: `The default ${providerName(provider)} login is turned off in Settings → Providers.`,
      }
    return { ok: true, accountId: 'default' }
  }
  const usable = usableAccountId(config, provider, undefined)
  if (!usable)
    return {
      ok: false,
      reason: 'account-disabled',
      message: `No enabled ${providerName(provider)} login is available on this host.`,
    }
  return { ok: true, ...(usable !== 'default' ? { accountId: usable } : {}) }
}

/** Classify a host validation or transition refusal into a structured skip reason. */
export function classifyBulkConfigureError(
  error: unknown,
  provider: AgentProvider,
): { reason: BulkModelSkipReason; message: string } {
  const message = error instanceof Error ? error.message : String(error)
  if (/is turned off in Settings/i.test(message)) {
    if (/account|login/i.test(message)) return { reason: 'account-disabled', message }
    return { reason: 'provider-disabled', message }
  }
  if (/belongs to .* not /i.test(message) || /login is not set up/i.test(message))
    return { reason: 'account-mismatch', message }
  if (/does not support that reasoning effort/i.test(message)) return { reason: 'effort-unsupported', message }
  if (/Fast mode is not available/i.test(message)) return { reason: 'fast-unsupported', message }
  if (message === ASKER_STAYS) return { reason: 'asks-only', message }
  if (/too large to carry/i.test(message)) return { reason: 'handoff-too-large', message }
  if (/already in progress/i.test(message)) return { reason: 'in-progress', message }
  if (/not available/i.test(message) || /not signed in/i.test(message)) return { reason: 'model-unavailable', message }
  return { reason: 'error', message: message || `Could not switch to ${providerName(provider)}.` }
}

/** Whether a bulk model change covers a thread: only threads that are not done or archived. */
export function bulkModelCovers(task: { id: string; status: string; doneAt?: number | null }): boolean {
  return task.status !== 'archived' && !task.doneAt
}

/** The picked items a bulk model change covers, and how many picked threads it leaves out because they are done. */
export function coveredBulkSelection<T>(
  items: readonly T[],
  taskOf: (item: T) => { id: string; status: string; doneAt?: number | null },
): { items: T[]; doneLeftOut: number } {
  const covered = items.filter((item) => bulkModelCovers(taskOf(item)))
  return { items: covered, doneLeftOut: items.filter((item) => isDoneThread(taskOf(item))).length }
}

type ScopeTask = Pick<Task, 'id' | 'projectId' | 'channel' | 'reportsTo' | 'status'> &
  Partial<Pick<Task, 'providers' | 'startedFrom' | 'startedElsewhere' | 'doneAt'>>

/**
 * Collect the chat and (for `'chat-and-threads'`) every thread nested under it across hosts that is not done or
 * archived, using the same nesting rules (`reportsTo`, `startedFrom`, `startedElsewhere`) the sidebar uses. A thread
 * under a done one stays in, placed under the nearest covered thread or the chat. A done chat itself is left out.
 */
export function collectChatScopeTasks<T extends ScopeTask>(
  chat: T,
  allTasks: readonly T[],
  hostOf: (task: T) => string,
  scope: BulkModelScope,
  idOf: (task: T) => string = (task) => task.id,
): BulkModelScopedItem<T>[] {
  const rootHost = hostOf(chat)
  const rootId = idOf(chat)
  const rootItem: BulkModelScopedItem<T> = {
    task: chat,
    hostId: rootHost,
    taskId: rootId,
    depth: 0,
    isRoot: true,
  }
  const head = bulkModelCovers(chat) ? [rootItem] : []
  if (scope === 'chat-only') return head
  // Keep non-archived tasks plus the root chat itself so chatsSection resolves nested threads consistently.
  const visible = allTasks.filter(
    (task) => task.status !== 'archived' || (hostOf(task) === rootHost && idOf(task) === rootId),
  )
  const { groups } = chatsSection(visible, hostOf, idOf)
  const group = groups.find(
    (entry) => entry.host === rootHost && entry.tasks.some((candidate) => idOf(candidate) === rootId),
  )
  const matched = group?.tasks.find((candidate) => idOf(candidate) === rootId)
  const all = matched ? (group?.work[matched.id] ?? []) : []
  const keyOf = (task: T) => `${hostOf(task)}:${idOf(task)}`
  const parentKey = (task: T) => {
    const parent = parentThreadId(task)
    return parent ? `${hostOf(task)}:${parent}` : undefined
  }
  const byKey = new Map(all.map((task) => [keyOf(task), task]))
  const under = all.filter(bulkModelCovers)
  if (!under.length) return head
  const covered = new Set(under.map(keyOf))
  // A thread whose parent is done hangs from the nearest ancestor that is still covered.
  const coveredParent = (task: T) => {
    const seen = new Set([keyOf(task)])
    let parent = parentKey(task)
    while (parent && !covered.has(parent) && !seen.has(parent)) {
      seen.add(parent)
      const next = byKey.get(parent)
      parent = next ? parentKey(next) : undefined
    }
    return parent && covered.has(parent) ? parent : undefined
  }
  const nested = nestUnderParents(under, keyOf, coveredParent)
  return [
    ...head,
    ...nested.map((row) => ({
      task: row.thread,
      hostId: hostOf(row.thread),
      taskId: idOf(row.thread),
      depth: row.depth + 1,
      isRoot: false,
    })),
  ]
}

type WaitingTask = ScopeTask &
  Pick<Task, 'createdAt'> &
  Partial<Pick<Task, 'accountId' | 'startSettings' | 'startLimit' | 'heldAt'>>

/**
 * The threads under a chat that have not begun and are still on a login the chat left: started before the person
 * changed it, on the same provider. One press moves them all. Null when there are none, and for hosts too old to say
 * which login a thread is on. Only the chat's own host counts, since a login belongs to one host.
 */
export function threadsOnEarlierLogin<T extends WaitingTask>(
  chat: T,
  now: { settings: Pick<AgentSettings, 'provider' | 'accountId'>; at?: number },
  allTasks: readonly T[],
  hostOf: (task: T) => string,
  idOf: (task: T) => string = (task) => task.id,
): LimitMove | null {
  const { provider } = now.settings
  const accountId = normalizedAccount(now.settings.accountId)
  const moves = collectChatScopeTasks(chat, allTasks, hostOf, 'chat-and-threads', idOf).flatMap(({ task, taskId }) => {
    const on = task.startLimit?.on ?? (task.startSettings && bulkModelChoiceFromSettings(task.startSettings))
    const login = on?.accountId ?? task.accountId
    return on?.provider === provider &&
      !!login &&
      login !== accountId &&
      hostOf(task) === hostOf(chat) &&
      taskId !== idOf(chat) &&
      bulkModelCovers(task) &&
      (now.at === undefined || task.createdAt <= now.at)
      ? [{ taskId, on: { ...on, accountId: login } }]
      : []
  })
  const on = moves[0]?.on
  if (!on) return null
  const to = { ...on, accountId }
  return { on, to, items: moves.map((move) => ({ taskId: move.taskId, choice: followChoice(move.on, to) })) }
}

/** The threads that wait at the chat's own limit, with what each runs on. */
export interface HeldThreads {
  /** Their agents have done nothing yet, so moving them hands nothing over. */
  unbegun: { taskId: string; on: LimitChoice }[]
  begun: { taskId: string; on: LimitChoice }[]
}

/**
 * The threads under a chat that a usage limit holds on the login the chat is on, for the chat's own move to take along.
 * Only the chat's own host counts; one too old to say what a held thread runs on names none.
 */
export function threadsHeldWith<T extends WaitingTask>(
  chat: T,
  on: Pick<AgentSettings, 'provider' | 'accountId'>,
  allTasks: readonly T[],
  hostOf: (task: T) => string,
  idOf: (task: T) => string = (task) => task.id,
): HeldThreads {
  const login = on.accountId ?? chat.accountId ?? 'default'
  const held: HeldThreads = { unbegun: [], begun: [] }
  for (const { task, taskId, isRoot } of collectChatScopeTasks(chat, allTasks, hostOf, 'chat-and-threads', idOf)) {
    const runs = (task.startLimit ?? task.heldAt)?.on
    if (isRoot || !runs || hostOf(task) !== hostOf(chat)) continue
    if (runs.provider !== on.provider || runs.accountId !== login) continue
    held[task.startLimit ? 'unbegun' : 'begun'].push({ taskId, on: runs })
  }
  return held
}

/** The threads a chat started that a usage limit holds, for its one line about them. */
export interface WaitingThreads<T> {
  /** Their agents have done nothing yet, so moving them hands nothing over. */
  unbegun: T[]
  begun: T[]
  /** When each limit resets; null when unknown. */
  until: (number | null)[]
  /** Why no fallback takes over, when it is the same for all of them. */
  noFallback?: NoFallbackReason
}

/** `movedWith` is what the chat is itself held on: threads there go along with its own move, so they are left out. */
export function waitingThreads<T extends WaitingTask>(
  chat: T,
  allTasks: readonly T[],
  hostOf: (task: T) => string,
  idOf: (task: T) => string = (task) => task.id,
  movedWith?: Pick<AgentSettings, 'provider' | 'accountId'>,
): WaitingThreads<T> | null {
  if (!allTasks.some((task) => task.startLimit || task.heldAt)) return null
  const along = movedWith && threadsHeldWith(chat, movedWith, allTasks, hostOf, idOf)
  const left = new Set([...(along?.unbegun ?? []), ...(along?.begun ?? [])].map((thread) => thread.taskId))
  const held = collectChatScopeTasks(chat, allTasks, hostOf, 'chat-and-threads', idOf).flatMap(
    ({ task, taskId, isRoot }) => {
      const limit = task.startLimit ?? task.heldAt
      return limit && !isRoot && !left.has(taskId) && hostOf(task) === hostOf(chat) ? [{ task, limit }] : []
    },
  )
  if (!held.length) return null
  const [reason, ...others] = [...new Set(held.map(({ limit }) => limit.noFallback))]
  return {
    unbegun: held.flatMap(({ task }) => (task.startLimit ? [task] : [])),
    begun: held.flatMap(({ task }) => (task.startLimit ? [] : [task])),
    until: held.map(({ limit }) => limit.until),
    ...(reason && !others.length ? { noFallback: reason } : {}),
  }
}

/** Whether a session or task state means a turn is active and changes must apply from the next turn rather than mid-turn. */
export function isRunningOrWaitingState(state?: AgentSessionState | Task['status'] | null): boolean {
  return state === 'running' || state === 'starting' || state === 'needs-input'
}

/**
 * Pre-flight evaluation for one item before applying, so the dialog/sheet shows what will apply, what waits for its
 * next turn, and what will be skipped with the reason.
 */
export function previewBulkModelItem(input: {
  hostOnline: boolean
  viewOnly: boolean
  /** True when the host is known to predate `agent.configureBulk`. */
  olderHost?: boolean
  archived: boolean
  /** True when the item has a main session or parked start that can be configured. */
  hasTarget: boolean
  state?: AgentSessionState | Task['status'] | null
  current?: BulkModelChoice | null
  /** The thread answers someone who may only ask, so it stays on `ASKER_PROVIDERS`. */
  asks?: boolean
  choice: BulkModelChoice
  /** Provider config on this item's host, when known. */
  providerConfig?: ProviderConfiguration
  /** Provider catalogs on this item's host, when known. */
  catalogs?: readonly ProviderCatalog[]
}): BulkModelPreview {
  if (!input.hostOnline) return { status: 'skip', reason: 'host-offline', message: 'Host is offline.' }
  if (input.viewOnly) return { status: 'skip', reason: 'view-only', message: 'This device is view-only on this host.' }
  if (input.archived) return { status: 'skip', reason: 'archived', message: 'This thread is archived.' }
  if (!input.hasTarget) return { status: 'skip', reason: 'no-session', message: 'This thread has not started yet.' }
  if (input.asks && input.choice.provider !== input.current?.provider && !ASKER_PROVIDERS.has(input.choice.provider))
    return { status: 'skip', reason: 'asks-only', message: ASKER_STAYS }

  if (input.providerConfig) {
    const accountCheck = validateBulkAccountOnConfig(
      input.providerConfig,
      input.choice.provider,
      input.choice.accountId,
    )
    if (!accountCheck.ok) return { status: 'skip', reason: accountCheck.reason, message: accountCheck.message }
  }

  if (input.catalogs && input.catalogs.length > 0) {
    const catalog = input.catalogs.find((entry) => entry.provider === input.choice.provider)
    if (catalog) {
      const model = input.choice.model
        ? catalog.models.find((entry) => entry.id === input.choice.model)
        : (catalog.models.find((entry) => entry.isDefault) ?? catalog.models[0])
      if (!model)
        return {
          status: 'skip',
          reason: 'model-unavailable',
          message: catalog.error || 'This model is not available on this host.',
        }
      if (input.choice.effort && !model.efforts.includes(input.choice.effort))
        return {
          status: 'skip',
          reason: 'effort-unsupported',
          message: 'This model does not support that reasoning effort.',
        }
      if (input.choice.serviceTier === 'fast' && !choosesSpeed(input.choice.provider, model))
        return {
          status: 'skip',
          reason: 'fast-unsupported',
          message: 'Fast mode is not available for this model.',
        }
    }
  }

  if (input.current) {
    const resolvedAccount =
      input.choice.accountId ??
      (input.providerConfig
        ? (usableAccountId(input.providerConfig, input.choice.provider, undefined) ?? undefined)
        : undefined)
    const effectiveChoice: BulkModelChoice = {
      ...input.choice,
      ...(resolvedAccount ? { accountId: resolvedAccount } : {}),
    }
    if (sameBulkModelChoice(input.current, effectiveChoice))
      return { status: 'skip', reason: 'unchanged', message: 'Already using this model and login.' }
  }

  if (isRunningOrWaitingState(input.state)) {
    if (input.olderHost && (input.state === 'running' || input.state === 'starting'))
      return {
        status: 'skip',
        reason: 'unsupported-host',
        message: 'Update this host to schedule model changes for running threads.',
      }
    return { status: 'defer' }
  }

  return { status: 'apply' }
}

/** One item handed to the multi-host bulk model runner. */
export interface BulkModelExecutionItem {
  hostId: string
  taskId: string
  choice: BulkModelChoice
  /** Optional known session info used only when falling back to an older host that lacks `agent.configureBulk`. */
  fallback?: {
    sessionId?: string | null
    settings?: AgentSettings | null
    state?: AgentSessionState | Task['status'] | null
    parked?: boolean
  }
}

/** Host transport hooks for `executeBulkModelChange`, shared by desktop and mobile. */
export interface BulkModelHostRunner {
  isOnline(hostId: string): boolean
  isViewOnly(hostId: string): boolean
  configureBulk(hostId: string, items: BulkModelItemRequest[]): Promise<BulkModelChangeResult>
  /** Fallback for older hosts that predate `agent.configureBulk`. */
  fallbackConfigure?(hostId: string, item: BulkModelExecutionItem): Promise<BulkModelItemResult>
}

/**
 * Apply a bulk model/login change across one or more hosts: groups items per host, sends one `agent.configureBulk`
 * call to each writable online host, falls back per item on older hosts that lack `agent.configureBulk`, and preserves
 * the caller's item order.
 */
export async function executeBulkModelChange(
  items: readonly BulkModelExecutionItem[],
  runner: BulkModelHostRunner,
): Promise<BulkModelItemResult[]> {
  if (!items.length) return []
  const byHost = new Map<string, { index: number; item: BulkModelExecutionItem }[]>()
  items.forEach((item, index) => {
    const bucket = byHost.get(item.hostId) ?? []
    bucket.push({ index, item })
    byHost.set(item.hostId, bucket)
  })
  const out = new Array<BulkModelItemResult>(items.length)

  await Promise.all(
    [...byHost.entries()].map(async ([hostId, entries]) => {
      if (!runner.isOnline(hostId)) {
        for (const { index, item } of entries)
          out[index] = {
            taskId: item.taskId,
            hostId,
            status: 'skipped',
            reason: 'host-offline',
            message: 'Host is offline.',
          }
        return
      }
      if (runner.isViewOnly(hostId)) {
        for (const { index, item } of entries)
          out[index] = {
            taskId: item.taskId,
            hostId,
            status: 'skipped',
            reason: 'view-only',
            message: 'This device is view-only on this host.',
          }
        return
      }
      try {
        const response = await runner.configureBulk(
          hostId,
          entries.map(({ item }) => ({ taskId: item.taskId, choice: item.choice })),
        )
        const byTaskId = new Map(response.results.map((result) => [result.taskId, result]))
        for (const { index, item } of entries) {
          const found = byTaskId.get(item.taskId)
          out[index] = found
            ? { ...found, hostId }
            : {
                taskId: item.taskId,
                hostId,
                status: 'skipped',
                reason: 'error',
                message: 'No result returned by host.',
              }
        }
      } catch (error) {
        if (isUnknownMethodError(error) && runner.fallbackConfigure) {
          for (const { index, item } of entries) {
            try {
              const result = await runner.fallbackConfigure(hostId, item)
              out[index] = { ...result, hostId }
            } catch (itemError) {
              if (isUnknownMethodError(itemError)) {
                out[index] = {
                  taskId: item.taskId,
                  hostId,
                  status: 'skipped',
                  reason: 'unsupported-host',
                  message: 'Update this host to change models in bulk.',
                }
              } else {
                const classified = classifyBulkConfigureError(itemError, item.choice.provider)
                out[index] = {
                  taskId: item.taskId,
                  hostId,
                  status: 'skipped',
                  reason: classified.reason,
                  message: classified.message,
                }
              }
            }
          }
          return
        }
        const reason: BulkModelSkipReason = isUnknownMethodError(error) ? 'unsupported-host' : 'error'
        const message = isUnknownMethodError(error)
          ? 'Update this host to change models in bulk.'
          : error instanceof Error
            ? error.message
            : String(error)
        for (const { index, item } of entries)
          out[index] = { taskId: item.taskId, hostId, status: 'skipped', reason, message }
      }
    }),
  )

  return out
}

/** Build the per-item Undo payload that restores each applied item to its previous model and login. */
export function buildBulkUndoItems(results: readonly BulkModelItemResult[]): BulkModelExecutionItem[] {
  return results.flatMap((result) =>
    result.status === 'applied' && result.previous && result.hostId
      ? // A choice naming no login keeps the current one, so the default login is named to move back to it.
        [{ hostId: result.hostId, taskId: result.taskId, choice: { accountId: 'default', ...result.previous } }]
      : [],
  )
}

/** Count applied, deferred (subset of applied) and skipped items in a bulk model change result. */
export function summarizeBulkModelResults(results: readonly BulkModelItemResult[]): {
  applied: number
  deferred: number
  skipped: number
} {
  let applied = 0
  let deferred = 0
  let skipped = 0
  for (const result of results) {
    if (result.status === 'applied') {
      applied++
      if (result.deferred) deferred++
    } else skipped++
  }
  return { applied, deferred, skipped }
}

/** Standard short catalog copy for a skip reason when no more specific host message is present. */
export function bulkSkipReasonText(reason?: BulkModelSkipReason): string {
  switch (reason) {
    case 'not-found':
      return 'Thread not found'
    case 'archived':
      return 'Thread is archived'
    case 'no-session':
      return 'Has not started yet'
    case 'unchanged':
      return 'Already using this model and login'
    case 'provider-disabled':
      return 'Provider is turned off'
    case 'account-disabled':
      return 'Login is turned off'
    case 'account-mismatch':
      return 'Login belongs to another provider or host'
    case 'model-unavailable':
      return 'Model is not available on this host'
    case 'effort-unsupported':
      return 'Reasoning effort is not supported'
    case 'fast-unsupported':
      return 'Fast mode is not available for this model'
    case 'handoff-too-large':
      return 'Conversation is too large to hand off'
    case 'asks-only':
      return 'It answers someone who can only ask, so it stays on Claude Code'
    case 'in-progress':
      return 'Another model change is in progress'
    case 'done':
      return 'Thread is done'
    case 'host-offline':
      return 'Host is offline'
    case 'view-only':
      return 'View-only on this host'
    case 'unsupported-host':
      return 'Host needs an update'
    default:
      return 'Could not apply change'
  }
}

/**
 * "Set all to…": gives every listed row the same model, effort and login on top of its own settings, so each keeps its
 * access and fallback. Rows not listed keep whatever was picked for them.
 */
export function fillBulkTargets<K>(
  targets: ReadonlyMap<K, AgentSettings>,
  rows: readonly { key: K; base: AgentSettings }[],
  choice: BulkModelChoice,
): Map<K, AgentSettings> {
  const next = new Map(targets)
  for (const row of rows) next.set(row.key, mergeBulkModelChoice(targets.get(row.key) ?? row.base, choice))
  return next
}

/** One row of the per-item table: whether it is ticked and what its own preview says for its own target. */
export interface BulkModelPlanRow<K> {
  key: K
  ticked: boolean
  preview: BulkModelPreview
}

/**
 * What Apply sends: only ticked rows whose own target changes something and can apply. Rows left as they are count as
 * "no change" and are never sent; rows that cannot apply count as skipped with their reason.
 */
export function planBulkRows<K>(rows: readonly BulkModelPlanRow<K>[]): {
  send: K[]
  counts: { applied: number; deferred: number; unchanged: number; skipped: number }
} {
  const send: K[] = []
  const counts = { applied: 0, deferred: 0, unchanged: 0, skipped: 0 }
  for (const row of rows) {
    if (row.preview.status === 'skip') {
      if (row.preview.reason === 'unchanged') counts.unchanged++
      else if (row.ticked) counts.skipped++
      continue
    }
    if (!row.ticked) continue
    send.push(row.key)
    counts.applied++
    if (row.preview.status === 'defer') counts.deferred++
  }
  return { send, counts }
}
