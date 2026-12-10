/**
 * Gone quiet: what started and then stalled without anyone asking for the person, found from the host's own state with
 * no model call. A pull request a Ramu thread opened that has waited on review or checks for days, mail the person sent
 * that nobody answered, a thread that has waited on the person for more than a day. And learned rules: putting the same
 * kind of thing in Later twice is kept as a rule (with a memory note) that hides what it matches until it has waited
 * longer. Rules made by the older Not urgent are the same rules.
 */
import {
  blockerClass,
  buildNeedsYou,
  needsYouBlocker,
  repoOfUrl,
  type NeedsYouBlockerKind,
  type NeedsYouChat,
} from '@ramu/shared/needsYou'
import type { PullRequestStage } from './types'
import { laterEntryFor, laterKey, laterPredicate, type LaterEntry } from '@ramu/shared/needsYouLater'

const DAY = 86_400_000

/** A thread waiting on the person counts as gone quiet after this long, whatever the days setting says. */
export const THREAD_QUIET_MS = DAY

export type QuietItemKind = 'pull-request' | 'mail' | 'thread'

/** Why an item is listed, which its row says in words. */
export type QuietReason = 'review' | 'checks' | 'no-reply' | 'waiting'

export interface GoneQuietItem {
  /** Stable while the item stands: `pr:<url>`, `mail:<source>:<conversation>`, `thread:<task>`. */
  id: string
  kind: QuietItemKind
  reason: QuietReason
  title: string
  /** When the wait began: the pull request's last activity, the mail's sending, the thread's last turn. */
  since: number
  taskId?: string
  sessionId?: string | null
  projectId?: string
  url?: string
  /** `owner/name` of a pull request's repository. */
  repo?: string
  /** A sent message's first recipient, and the mailbox it was sent from. */
  to?: string
  mailbox?: string
  /** What a waiting thread asks of the person. */
  blocker?: NeedsYouBlockerKind
}

/** What a host answers for Needs you: its gone quiet items, its learned rules and its Later list, applied by the device. */
export interface QuietSnapshot {
  items: GoneQuietItem[]
  rules: NotUrgentRule[]
  /** What the person put in Later and has not come back yet. */
  later: LaterEntry[]
  /** When mail was last read; null before the first read or with no mailbox signed in. */
  checkedAt: number | null
  /** A mailbox is on and signed in, so unanswered mail can be listed at all. */
  mail: boolean
}

/**
 * What a Not urgent rule is about: a gone quiet item's own kind, or a Needs you row's. Pull requests waiting on review
 * and on checks are kept apart, as a person treats them differently.
 */
export const NOT_URGENT_CLASSES = [
  'pull-request-review',
  'pull-request-checks',
  'mail',
  'thread',
  'pull-request',
  'failure',
  'approval',
  'question',
  'connector',
  'goal',
  'memory',
  'disk',
] as const
export type NotUrgentClass = (typeof NOT_URGENT_CLASSES)[number]

/** Where a rule applies; a field left out matches anything. At most one is set. */
export interface NotUrgentScope {
  repo?: string
  projectId?: string
  /** A recipient's address, for mail. */
  to?: string
}

export interface NotUrgentRule {
  id: string
  class: NotUrgentClass
  scope: NotUrgentScope
  /** What it matches is hidden until it has waited this many days. */
  days: number
  createdAt: number
  updatedAt: number
  /** The project's name or the repository when the rule was made, so its line reads without a lookup. */
  label?: string
  /** The memory note that carries the rule to agents; forgetting the note ends the rule. */
  memoryId?: string
  /** How many times the person put this kind of thing in Later before the rule was learned. */
  laterCount?: number
}

/** One thing a rule can be about: its class, where it is, and since when it waits. */
export interface NotUrgentTarget {
  class: NotUrgentClass
  scope: NotUrgentScope
  since: number
  label?: string
}

export const MAX_NOT_URGENT_RULES = 100

const sameScope = (a: NotUrgentScope, b: NotUrgentScope) =>
  (a.repo ?? '') === (b.repo ?? '') && (a.projectId ?? '') === (b.projectId ?? '') && (a.to ?? '') === (b.to ?? '')

const covers = (rule: NotUrgentScope, item: NotUrgentScope) =>
  (!rule.repo || rule.repo === item.repo) &&
  (!rule.projectId || rule.projectId === item.projectId) &&
  (!rule.to || rule.to.toLowerCase() === item.to?.toLowerCase())

/** Whether two targets are the same kind of thing in the same place, as one rule would cover both. */
export const sameKind = (a: Pick<NotUrgentTarget, 'class' | 'scope'>, b: Pick<NotUrgentTarget, 'class' | 'scope'>) =>
  a.class === b.class && sameScope(a.scope, b.scope)

/** The rule a target already has, so learning the same kind of thing again extends it rather than adding one. */
export const ruleFor = (rules: readonly NotUrgentRule[], target: Pick<NotUrgentTarget, 'class' | 'scope'>) =>
  rules.find((rule) => sameKind(rule, target))

/**
 * How long a learned rule holds a target back: three more days than it has waited, so something that waited four days
 * is not shown again before seven.
 */
export const notUrgentDays = (since: number, now: number) => Math.floor(Math.max(0, now - since) / DAY) + 3

/** What an agent stops on until the person answers; no rule hides it, even one learned before Later left it. */
const ANSWER_CLASSES: readonly NotUrgentClass[] = ['approval', 'question', 'connector']

/** Whether a rule hides this target now. A target whose wait outlasts the rule is shown again. */
export function hiddenByRule(rules: readonly NotUrgentRule[], targets: NotUrgentTarget[], now: number): boolean {
  if (targets.some((target) => ANSWER_CLASSES.includes(target.class))) return false
  return targets.some((target) =>
    rules.some(
      (rule) => rule.class === target.class && covers(rule.scope, target.scope) && now - target.since < rule.days * DAY,
    ),
  )
}

/** What a gone quiet item is, for rules: its own class, and for a waiting thread also what it asks. */
export function quietTargets(item: GoneQuietItem): NotUrgentTarget[] {
  const scope: NotUrgentScope =
    item.kind === 'pull-request'
      ? { repo: item.repo }
      : item.kind === 'mail'
        ? { to: item.to }
        : { projectId: item.projectId }
  const own: NotUrgentTarget = {
    class:
      item.kind === 'pull-request'
        ? item.reason === 'checks'
          ? 'pull-request-checks'
          : 'pull-request-review'
        : item.kind,
    scope,
    since: item.since,
  }
  const asked = item.blocker ? blockerClass(item.blocker) : null
  return asked ? [own, { ...own, class: asked }] : [own]
}

/** The rule's line, in English with placeholders, for the caller's `t()`: "Pull requests in {0} waiting on review…". */
export function ruleText(rule: Pick<NotUrgentRule, 'class' | 'scope' | 'days' | 'label'>): {
  text: string
  values: Record<string, string | number>
} {
  const where = rule.label || rule.scope.repo || rule.scope.to || ''
  const scoped = !!(rule.scope.repo || rule.scope.projectId || rule.scope.to)
  const phrase = scoped ? RULE_SCOPED[rule.class] : RULE_ANY[rule.class]
  return { text: phrase, values: { 0: where, 1: rule.days } }
}

const RULE_SCOPED: Record<NotUrgentClass, string> = {
  'pull-request-review': 'Pull requests in {0} waiting on review wait {1} days before they show',
  'pull-request-checks': 'Pull requests in {0} waiting on checks wait {1} days before they show',
  mail: 'Mail to {0} without a reply waits {1} days before it shows',
  thread: 'Threads in {0} waiting on you wait {1} days before they show',
  'pull-request': 'Pull requests in {0} that need you wait {1} days before they show',
  failure: 'Failed threads in {0} wait {1} days before they show',
  approval: 'Approvals in {0} wait {1} days before they show',
  question: 'Questions in {0} wait {1} days before they show',
  connector: 'Sign-ins in {0} wait {1} days before they show',
  goal: 'Stopped goals in {0} wait {1} days before they show',
  memory: 'Low memory waits {1} days before it shows',
  disk: 'A low disk waits {1} days before it shows',
}

const RULE_ANY: Record<NotUrgentClass, string> = {
  'pull-request-review': 'Pull requests waiting on review wait {1} days before they show',
  'pull-request-checks': 'Pull requests waiting on checks wait {1} days before they show',
  mail: 'Mail without a reply waits {1} days before it shows',
  thread: 'Threads waiting on you wait {1} days before they show',
  'pull-request': 'Pull requests that need you wait {1} days before they show',
  failure: 'Failed threads wait {1} days before they show',
  approval: 'Approvals wait {1} days before they show',
  question: 'Questions wait {1} days before they show',
  connector: 'Sign-ins wait {1} days before they show',
  goal: 'Stopped goals wait {1} days before they show',
  memory: 'Low memory waits {1} days before it shows',
  disk: 'A low disk waits {1} days before it shows',
}

/** The row's reason, in English with placeholders, for the caller's `t()`; `{0}` is whole days waited. */
export function quietReasonText(item: Pick<GoneQuietItem, 'reason' | 'to' | 'since'>, now: number) {
  const days = Math.max(1, Math.floor((now - item.since) / DAY))
  switch (item.reason) {
    case 'review':
      return {
        text: days === 1 ? 'Waiting on review for 1 day' : 'Waiting on review for {0} days',
        values: { 0: days },
      }
    case 'checks':
      return { text: days === 1 ? 'Checks pending for 1 day' : 'Checks pending for {0} days', values: { 0: days } }
    case 'no-reply':
      return {
        text: days === 1 ? 'No reply from {1} for 1 day' : 'No reply from {1} for {0} days',
        values: { 0: days, 1: item.to ?? '' },
      }
    case 'waiting':
      return { text: days === 1 ? 'Waiting on you for 1 day' : 'Waiting on you for {0} days', values: { 0: days } }
  }
}

/** A pull request stage that waits on other people or on checks, where nothing is the person's to do yet. */
const QUIET_STAGES: Partial<Record<PullRequestStage, QuietReason>> = {
  'review-required': 'review',
  'checks-pending': 'checks',
}

/** A thread as the host lists it, with what the detection reads. */
export interface QuietThread extends NeedsYouChat {
  title: string
  projectId: string
  archived?: boolean
}

/**
 * Pull requests of Ramu's threads waiting on review or checks for more than `afterDays`, and threads waiting on the
 * person for more than a day, newest wait first. `prSince` is when a pull request last changed, as its service said;
 * without it the item is not listed, since its wait is unknown.
 */
export function quietThreadItems(input: {
  threads: QuietThread[]
  afterDays: number
  prSince: (url: string) => number | undefined
  now: number
}): GoneQuietItem[] {
  const { now } = input
  const items: GoneQuietItem[] = []
  const seen = new Set<string>()
  for (const thread of input.threads) {
    const pr = thread.pullRequest
    if (!pr || thread.archived || pr.state !== 'open' || pr.draft || seen.has(pr.url)) continue
    const reason = QUIET_STAGES[pr.stage]
    const since = input.prSince(pr.url)
    if (!reason || since === undefined || now - since <= input.afterDays * DAY) continue
    seen.add(pr.url)
    const repo = repoOfUrl(pr.url)
    items.push({
      id: `pr:${pr.url}`,
      kind: 'pull-request',
      reason,
      title: pr.title || thread.title,
      since,
      taskId: thread.taskId,
      projectId: thread.projectId,
      url: pr.url,
      ...(repo ? { repo } : {}),
    })
  }
  const model = buildNeedsYou({ chats: input.threads.filter((thread) => !thread.archived), now })
  for (const chat of model.waiting) {
    if (now - chat.lastActiveAt <= THREAD_QUIET_MS) continue
    const thread = input.threads.find((entry) => entry.id === chat.id)!
    const blocker = needsYouBlocker(chat)
    items.push({
      id: `thread:${chat.taskId}`,
      kind: 'thread',
      reason: 'waiting',
      title: thread.title,
      since: chat.lastActiveAt,
      taskId: chat.taskId,
      sessionId: chat.sessionId,
      projectId: thread.projectId,
      ...(blocker ? { blocker: blocker.kind } : {}),
    })
  }
  return items.sort((a, b) => b.since - a.since)
}

/**
 * What Needs you takes from every reachable host's snapshot: its gone quiet items no rule hides, newest wait first, and
 * whether a rule on a host hides a row there.
 */
export function quietInput(hosts: { computerId: string; snapshot: QuietSnapshot }[], now: number) {
  const rules = new Map(hosts.map((entry) => [entry.computerId, entry.snapshot.rules]))
  return {
    quiet: visibleQuiet(hosts, now),
    notUrgent: (computerId: string, target: NotUrgentTarget) =>
      hiddenByRule(rules.get(computerId) ?? [], [target], now),
    later: laterPredicate(
      hosts.map(({ computerId, snapshot }) => ({ computerId, later: snapshot.later })),
      now,
    ),
  }
}

/** What "until it changes" compares for a gone quiet item: the start of its wait. */
export const quietFingerprint = (item: Pick<GoneQuietItem, 'since'>) => String(item.since)

/** The gone quiet items no rule hides and none put in Later, from every host, newest wait first. */
export function visibleQuiet(
  hosts: { computerId: string; snapshot: QuietSnapshot }[],
  now: number,
): { computerId: string; item: GoneQuietItem }[] {
  return hosts
    .flatMap(({ computerId, snapshot }) =>
      snapshot.items
        .filter(
          (item) =>
            !hiddenByRule(snapshot.rules, quietTargets(item), now) &&
            !laterEntryFor(snapshot.later ?? [], laterKey.quiet(item.id), quietFingerprint(item), now),
        )
        .map((item) => ({ computerId, item })),
    )
    .sort((a, b) => b.item.since - a.item.since)
}

/** How often the host looks for gone quiet items, in hours, as the setting offers. */
export const QUIET_CHECK_HOURS = [1, 4, 12, 24] as const
