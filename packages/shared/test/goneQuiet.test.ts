import { expect, it } from 'vitest'
import {
  hiddenByRule,
  notUrgentDays,
  quietInput,
  quietReasonText,
  quietThreadItems,
  ruleText,
  type GoneQuietItem,
  type NotUrgentRule,
  type QuietThread,
} from '../src/goneQuiet'
import { buildNeedsYou, chatTarget } from '../src/needsYou'
import type { PullRequestStage } from '../src/types'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 7, 12)

const thread = (taskId: string, extra: Partial<QuietThread> = {}): QuietThread => ({
  id: taskId,
  taskId,
  computerId: 'host',
  status: 'idle',
  lastActiveAt: now - 10 * DAY,
  sessionId: 's',
  title: `Thread ${taskId}`,
  projectId: 'p',
  ...extra,
})

const pr = (stage: PullRequestStage, url = 'https://github.com/acme/app/pull/1', draft = false) => ({
  repoId: 'r',
  number: 1,
  title: 'Add login',
  url,
  state: 'open' as const,
  draft,
  stage,
})

it('lists pull requests waiting on review or checks longer than the days setting, and nothing else', () => {
  const updated: Record<string, number> = {
    'https://github.com/acme/app/pull/1': now - 4 * DAY,
    'https://github.com/acme/app/pull/2': now - 4 * DAY,
    'https://github.com/acme/app/pull/3': now - 1 * DAY,
    'https://github.com/acme/app/pull/4': now - 9 * DAY,
    'https://github.com/acme/app/pull/5': now - 9 * DAY,
  }
  const items = quietThreadItems({
    threads: [
      thread('review', { pullRequest: pr('review-required') }),
      thread('checks', { pullRequest: pr('checks-pending', 'https://github.com/acme/app/pull/2') }),
      thread('recent', { pullRequest: pr('review-required', 'https://github.com/acme/app/pull/3') }),
      thread('draft', { pullRequest: pr('review-required', 'https://github.com/acme/app/pull/4', true) }),
      // Ready to merge is the person's own step, which Needs you already lists.
      thread('ready', { pullRequest: pr('ready', 'https://github.com/acme/app/pull/5') }),
    ],
    afterDays: 3,
    prSince: (url) => updated[url],
    now,
  })
  expect(items.map((item) => [item.taskId, item.reason, item.repo])).toEqual([
    ['review', 'review', 'acme/app'],
    ['checks', 'checks', 'acme/app'],
  ])
})

it('lists a thread waiting on the person for more than a day, and not a done or fresh one', () => {
  const asking = { status: 'needs-input' as const }
  const items = quietThreadItems({
    threads: [
      thread('old', { ...asking, lastActiveAt: now - 2 * DAY }),
      thread('fresh', { ...asking, lastActiveAt: now - 3_600_000 }),
      thread('done', { ...asking, lastActiveAt: now - 2 * DAY, doneAt: now - DAY }),
    ],
    afterDays: 3,
    prSince: () => undefined,
    now,
  })
  expect(items).toEqual([
    expect.objectContaining({ id: 'thread:old', kind: 'thread', reason: 'waiting', blocker: 'question' }),
  ])
  expect(quietReasonText(items[0]!, now)).toEqual({ text: 'Waiting on you for {0} days', values: { 0: 2 } })
})

const rule = (extra: Partial<NotUrgentRule>): NotUrgentRule => ({
  id: 'r1',
  class: 'pull-request-review',
  scope: { repo: 'acme/app' },
  days: 6,
  createdAt: now,
  updatedAt: now,
  ...extra,
})

it('hides what a rule covers until it has waited the rule’s days, in its scope only', () => {
  const rules = [rule({})]
  const target = { class: 'pull-request-review' as const, scope: { repo: 'acme/app' }, since: now - 4 * DAY }
  expect(hiddenByRule(rules, [target], now)).toBe(true)
  expect(hiddenByRule(rules, [{ ...target, since: now - 7 * DAY }], now)).toBe(false)
  expect(hiddenByRule(rules, [{ ...target, scope: { repo: 'acme/site' } }], now)).toBe(false)
  expect(hiddenByRule(rules, [{ ...target, class: 'pull-request-checks' }], now)).toBe(false)
  // A rule with no scope covers every repository.
  expect(hiddenByRule([rule({ scope: {} })], [{ ...target, scope: { repo: 'acme/site' } }], now)).toBe(true)
})

it('makes a rule last three days past what the item has waited', () => {
  expect(notUrgentDays(now - 3_600_000, now)).toBe(3)
  expect(notUrgentDays(now - 4.5 * DAY, now)).toBe(7)
})

it('says a rule as one line, naming where it applies', () => {
  expect(ruleText(rule({ label: 'acme/app', days: 3 }))).toEqual({
    text: 'Pull requests in {0} waiting on review wait {1} days before they show',
    values: { 0: 'acme/app', 1: 3 },
  })
  expect(ruleText(rule({ class: 'approval', scope: {}, days: 4 })).text).toBe(
    'Approvals wait {1} days before they show',
  )
})

it('counts gone quiet items once, folds one about a listed thread into its row, and applies rules to rows', () => {
  const asking = { ...thread('ask'), id: 'ask', status: 'needs-input' as const, lastActiveAt: now - 2 * DAY }
  const mail: GoneQuietItem = {
    id: 'mail:g:1',
    kind: 'mail',
    reason: 'no-reply',
    title: 'Quote',
    since: now - 5 * DAY,
    to: 'ana@example.com',
  }
  const onThread: GoneQuietItem = {
    id: 'thread:ask',
    kind: 'thread',
    reason: 'waiting',
    title: 'Thread ask',
    since: asking.lastActiveAt,
    taskId: 'ask',
    projectId: 'p',
    blocker: 'question',
  }
  const snapshot = { items: [mail, onThread], rules: [], later: [], checkedAt: now, mail: true }
  const model = buildNeedsYou({ chats: [asking], ...quietInput([{ computerId: 'host', snapshot }], now), now })
  expect(model.quiet.map((entry) => entry.item.id)).toEqual(['mail:g:1'])
  expect(model.quietOnRows.get('host:ask')?.id).toBe('thread:ask')
  expect(model.needsYou).toBe(2)

  // A rule for questions, learned before Later left them, no longer hides one: the agent is stopped on it.
  const target = chatTarget(asking, 'blocker')!
  expect(target).toEqual({ class: 'question', scope: { projectId: 'p' }, since: asking.lastActiveAt })
  const ruled = { ...snapshot, rules: [rule({ class: 'question', scope: { projectId: 'p' }, days: 5 })] }
  const quiet = buildNeedsYou({ chats: [asking], ...quietInput([{ computerId: 'host', snapshot: ruled }], now), now })
  expect(quiet.waiting.map((chat) => chat.taskId)).toEqual(['ask'])
  expect(quiet.needsYou).toBe(2)

  // The mail put in Later until it changes: gone until its wait starts over.
  const later = {
    ...snapshot,
    later: [
      { id: 'l', key: 'quiet:mail:g:1', title: 'Quote', until: null, fingerprint: String(mail.since), createdAt: now },
    ],
  }
  const away = buildNeedsYou({ chats: [asking], ...quietInput([{ computerId: 'host', snapshot: later }], now), now })
  expect(away.quiet).toEqual([])
  const changed = { ...later, items: [{ ...mail, since: now - DAY * 4 }, onThread] }
  const back = buildNeedsYou({ chats: [asking], ...quietInput([{ computerId: 'host', snapshot: changed }], now), now })
  expect(back.quiet.map((entry) => entry.item.id)).toEqual(['mail:g:1'])
})

it('leaves out an unreachable host’s gone quiet items', () => {
  const mail: GoneQuietItem = { id: 'm', kind: 'mail', reason: 'no-reply', title: 'x', since: now - 5 * DAY }
  const model = buildNeedsYou({
    chats: [],
    quiet: [{ computerId: 'away', item: mail }],
    online: (id) => id !== 'away',
    now,
  })
  expect(model.quiet).toEqual([])
  expect(model.needsYou).toBe(0)
})

it('never hides an approval, question or sign-in, even with a rule learned for it earlier', () => {
  const rules = [rule({ class: 'approval', scope: {} }), rule({ id: 'r2', class: 'thread', scope: {} })]
  const asks = [
    { class: 'thread' as const, scope: {}, since: now - DAY },
    { class: 'approval' as const, scope: {}, since: now - DAY },
  ]
  expect(hiddenByRule(rules, asks, now)).toBe(false)
  expect(hiddenByRule(rules, [asks[0]!], now)).toBe(true)
})
