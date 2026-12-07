import { randomUUID } from 'node:crypto'
import {
  hiddenByRule,
  MAX_NOT_URGENT_RULES,
  notUrgentDays,
  quietTargets,
  quietThreadItems,
  ruleFor,
  ruleText,
  sameKind,
  type GoneQuietItem,
  type NotUrgentRule,
  type NotUrgentTarget,
  type QuietSnapshot,
  type QuietThread,
} from '@ramu/shared/goneQuiet'
import {
  LATER_LEARN_AFTER,
  LATER_LEARN_WINDOW_MS,
  liveLater,
  MAX_LATER,
  type LaterEntry,
  type LaterRequest,
} from '@ramu/shared/needsYouLater'
import type { QuietUntilNeeded } from '@ramu/shared/chat/noticeRouting'
import type { UnansweredMail } from '../connectors/suites/watch'

/** What Gone quiet reads from the host, and how it tells the person. */
export interface GoneQuietHost {
  preferences(): QuietUntilNeeded
  threads(): Promise<QuietThread[]>
  /** When a pull request last changed, as its service last said. */
  pullRequestUpdated(url: string): number | undefined
  /** Whether a mailbox is on and signed in. */
  mailboxes(): Promise<boolean>
  unansweredMail(afterDays: number, now: number): Promise<UnansweredMail[]>
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Saves the rule's memory note, or updates the one it has; its id, or null with memory off. */
  remember(rule: NotUrgentRule, text: string): string | null
  /** Archives the rule's memory note, when the person undoes the rule. */
  forget(memoryId: string): void
  /** Whether the rule's note is still active: forgetting it in Memory ends the rule. */
  remembered(memoryId: string): boolean
  /** Tells the person about newly quiet items, as one notice. */
  notify(items: GoneQuietItem[]): void
  changed(): void
}

const RULES_KEY = 'learned-rules'
/** Where rules made by Not urgent were kept before Later; read once and moved to `RULES_KEY`. */
const OLD_RULES_KEY = 'not-urgent-rules'
const LATER_KEY = 'needs-you-later'
/** Each Later with a kind and place, kept for `LATER_LEARN_WINDOW_MS` so a repeat can be learned. */
const LATER_HISTORY_KEY = 'needs-you-later-history'
const STATE_KEY = 'gone-quiet'
/** Items the person was already told about, kept so a restart does not tell them again. */
const TOLD_MAX = 500

interface State {
  /** When mail was last read. */
  checkedAt: number | null
  mail: UnansweredMail[]
  /** Item ids with their wait's start, already told. */
  told: string[]
}

const EMPTY: State = { checkedAt: null, mail: [], told: [] }

/**
 * Gone quiet, from the host's own state with no model call: pull requests of its threads waiting on review or checks,
 * threads waiting on the person, and (read on Quiet until needed's interval) mail the person sent without a reply.
 * The Later list and learned rules are kept here, each rule with a memory note, and every device applies them.
 */
export class GoneQuiet {
  private checking: Promise<void> | null = null

  constructor(private readonly host: GoneQuietHost) {}

  private state(): State {
    return { ...EMPTY, ...this.host.getState<Partial<State>>(STATE_KEY, {}) }
  }

  /** Every stored rule, moving Not urgent's rules over the first time. */
  private allRules(): NotUrgentRule[] {
    const old = this.host.getState<NotUrgentRule[] | null>(OLD_RULES_KEY, null)
    if (old) {
      const current = this.host.getState<NotUrgentRule[]>(RULES_KEY, [])
      const merged = [...current, ...old.filter((rule) => !current.some((entry) => entry.id === rule.id))]
      this.host.setState(RULES_KEY, merged.slice(-MAX_NOT_URGENT_RULES))
      this.host.setState(OLD_RULES_KEY, null)
    }
    return this.host.getState<NotUrgentRule[]>(RULES_KEY, [])
  }

  /** The rules still in force: one whose memory note was forgotten is over. */
  rules(): NotUrgentRule[] {
    return this.allRules().filter((rule) => !rule.memoryId || this.host.remembered(rule.memoryId))
  }

  /** What is in Later and not yet back. */
  later(now = Date.now()): LaterEntry[] {
    return liveLater(this.host.getState<LaterEntry[]>(LATER_KEY, []), now)
  }

  async snapshot(now = Date.now()): Promise<QuietSnapshot> {
    const state = this.state()
    const preferences = this.host.preferences()
    const [threads, mail] = await Promise.all([this.host.threads(), this.host.mailboxes().catch(() => false)])
    const items = [
      ...quietThreadItems({
        threads,
        afterDays: preferences.afterDays,
        prSince: (url) => this.host.pullRequestUpdated(url),
        now,
      }),
      ...(mail ? state.mail.map(mailItem) : []),
    ].sort((a, b) => b.since - a.since)
    return { items, rules: this.rules(), later: this.later(now), checkedAt: mail ? state.checkedAt : null, mail }
  }

  /** Reads mail and tells the person what newly went quiet, once Quiet until needed's interval has passed. */
  tick(now = Date.now()): Promise<void> {
    const state = this.state()
    const every = this.host.preferences().checkEveryHours * 3_600_000
    if (this.checking || (state.checkedAt !== null && now - state.checkedAt < every))
      return this.checking ?? Promise.resolve()
    this.checking = this.check(now).finally(() => {
      this.checking = null
    })
    return this.checking
  }

  private async check(now: number) {
    const { afterDays } = this.host.preferences()
    const mail = (await this.host.mailboxes().catch(() => false))
      ? await this.host.unansweredMail(afterDays, now).catch(() => this.state().mail)
      : []
    this.host.setState(STATE_KEY, { ...this.state(), checkedAt: now, mail })
    const { items, rules } = await this.snapshot(now)
    const told = new Set(this.state().told)
    const later = new Set(this.later(now).map((entry) => entry.key))
    const fresh = items.filter(
      (item) =>
        !told.has(toldKey(item)) && !hiddenByRule(rules, quietTargets(item), now) && !later.has(`quiet:${item.id}`),
    )
    const next = [...told, ...fresh.map(toldKey)].slice(-TOLD_MAX)
    this.host.setState(STATE_KEY, { ...this.state(), told: next })
    if (fresh.length) this.host.notify(fresh)
    this.host.changed()
  }

  /**
   * **Later**: puts one item away until its time comes or it changes. Putting the same kind of thing, in the same place,
   * away `LATER_LEARN_AFTER` times within `LATER_LEARN_WINDOW_MS` learns a rule, returned so the device can offer Undo.
   */
  putLater(request: LaterRequest, now = Date.now()): { entry: LaterEntry; rule: NotUrgentRule | null } {
    const entry: LaterEntry = {
      id: randomUUID(),
      key: request.key,
      title: request.title,
      until: request.until,
      fingerprint: request.fingerprint,
      createdAt: now,
      ...(request.target ? { target: request.target } : {}),
    }
    const kept = this.later(now).filter((existing) => existing.key !== request.key)
    this.host.setState(LATER_KEY, [...kept, entry].slice(-MAX_LATER))
    let rule: NotUrgentRule | null = null
    const target = request.target
    if (target) {
      const history = this.host
        .getState<{ target: NotUrgentTarget; key: string; at: number }[]>(LATER_HISTORY_KEY, [])
        .filter((past) => now - past.at < LATER_LEARN_WINDOW_MS)
      const same = history.filter((past) => past.key !== request.key && sameKind(past.target, target))
      const next = [...history.filter((past) => past.key !== request.key), { target, key: request.key, at: now }]
      if (same.length + 1 >= LATER_LEARN_AFTER && !ruleFor(this.rules(), target)) {
        rule = this.learn(target, same.length + 1, now)
        this.host.setState(
          LATER_HISTORY_KEY,
          next.filter((past) => !sameKind(past.target, target)),
        )
      } else this.host.setState(LATER_HISTORY_KEY, next.slice(-MAX_LATER))
    }
    this.host.changed()
    return { entry, rule }
  }

  /** **Bring back** in Later: the item shows on Waiting again now. */
  bringBack(entryId: string, now = Date.now()): void {
    this.host.setState(
      LATER_KEY,
      this.later(now).filter((entry) => entry.id !== entryId),
    )
    this.host.changed()
  }

  /**
   * A learned rule: hides what the person kept putting away, and everything like it, until it has waited longer, with a
   * memory note saying so. Learning the same kind of thing again extends its rule.
   */
  learn(target: NotUrgentTarget, laterCount: number, now = Date.now()): NotUrgentRule {
    const all = this.allRules()
    const existing = ruleFor(this.rules(), target)
    const days = Math.max(existing?.days ?? 0, notUrgentDays(target.since, now))
    const rule: NotUrgentRule = existing
      ? { ...existing, days, updatedAt: now, ...(target.label ? { label: target.label } : {}) }
      : {
          id: randomUUID(),
          class: target.class,
          scope: target.scope,
          days,
          createdAt: now,
          updatedAt: now,
          laterCount,
          ...(target.label ? { label: target.label } : {}),
        }
    const line = ruleText(rule)
    const text = line.text.replace(/\{(\d)\}/g, (_, index: string) => String(line.values[index] ?? ''))
    const memoryId = this.host.remember(rule, text)
    const saved = { ...rule, ...(memoryId ? { memoryId } : {}) }
    this.host.setState(RULES_KEY, [...all.filter((entry) => entry.id !== saved.id), saved].slice(-MAX_NOT_URGENT_RULES))
    this.host.changed()
    return saved
  }

  /** **Undo** in Learned: the rule ends, its memory note is archived, and what it hid shows again. */
  undo(ruleId: string): void {
    const all = this.allRules()
    const rule = all.find((entry) => entry.id === ruleId)
    if (!rule) return
    if (rule.memoryId) this.host.forget(rule.memoryId)
    this.host.setState(
      RULES_KEY,
      all.filter((entry) => entry.id !== ruleId),
    )
    this.host.changed()
  }
}

const toldKey = (item: GoneQuietItem) => `${item.id}@${item.since}`

const mailItem = (mail: UnansweredMail): GoneQuietItem => ({
  id: `mail:${mail.key}`,
  kind: 'mail',
  reason: 'no-reply',
  title: mail.subject,
  since: mail.sentAt,
  to: mail.to,
  mailbox: mail.mailbox,
  ...(mail.url ? { url: mail.url } : {}),
})
