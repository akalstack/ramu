import type { AgentEvent, ChatGoal } from '@ramu/shared/types'
import { createFinishedGate } from '@ramu/shared/chat/finishedGate'
import { automaticMessage } from '@ramu/shared/chat/turnResult'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'

/**
 * What needs a person's attention, kept on the host so every device agrees: a notice raised while the phone was
 * asleep is waiting on the desktop, and dismissing it on one clears it on the other.
 */
export class NeedsYouNotices {
  private items: NeedsYouNotice[] = []
  private readonly last = new Map<string, string>()
  private readonly finished = createFinishedGate()

  constructor(
    private readonly changed: (items: NeedsYouNotice[]) => void,
    private readonly titleOf: (taskId: string) => string,
    /** These were read or cleared, on whichever device; not the oldest making room for a new one. */
    private readonly read: (ids: string[]) => void = () => {},
    private readonly forgotten: (taskId: string) => void = () => {},
    /** Whether the thread reports its outcome to a chat that tells the person, so its own finish or failure is not news. */
    private readonly reported: (taskId: string) => boolean = () => false,
  ) {}

  list(): NeedsYouNotice[] {
    return this.items
  }

  observe(
    session: { id: string; taskId: string; parentId?: string | null },
    event: AgentEvent,
    context: { goal?: ChatGoal | null; helpers?: number } = {},
  ): void {
    if (session.parentId) return
    if (event.kind === 'user' && !automaticMessage(event)) this.finished.wrote(session.id)
    if (event.kind !== 'state') return
    const before = this.last.get(session.id)
    this.last.set(session.id, event.state)
    const id = `agent:${session.id}`
    // The chat moved on, so an older notice about it is stale. Work the agent picks up by itself after it finished (a
    // command or helper it started ended) is the same piece of work: its notice stays, and its end adds none.
    if (event.state === 'running' || event.state === 'starting') {
      if (!this.finished.announced(session.id)) this.dismiss(id)
      return
    }
    const kind: NeedsYouNotice['kind'] | null =
      event.state === 'needs-input'
        ? 'input'
        : event.state === 'failed'
          ? 'failed'
          : this.finished.settle(session.id, event.state, {
                turnEnded: before === 'running' || before === 'starting' || before === 'needs-input',
                goal: context.goal,
                helpers: context.helpers ?? 0,
              })
            ? 'done'
            : null
    if (!kind) return
    // The chat it reports to says how it went; only a thread stopped on the person is worth its own notice.
    if (kind !== 'input' && this.reported(session.taskId)) return
    const body = kind === 'done' ? 'Finished' : kind === 'failed' ? 'Stopped with an error' : 'Needs your input'
    this.set(
      [
        {
          id,
          taskId: session.taskId,
          sessionId: session.id,
          kind,
          title: this.titleOf(session.taskId),
          body,
          at: Date.now(),
        },
        ...this.items.filter((item) => item.id !== id),
      ].slice(0, 50),
    )
  }

  /** Adds a notice raised by the host itself rather than by a chat, such as a usage limit. */
  raise(notice: NeedsYouNotice): void {
    const fresh = !this.items.some((item) => item.id === notice.id)
    this.set([notice, ...this.items.filter((item) => item.id !== notice.id)].slice(0, 50))
    if (fresh) this.raised?.(notice)
  }

  /**
   * Replaces every notice of one kind with `items` (for example persisted new-model notices whose setting may toggle
   * on or off), without treating removed ones as dismissed.
   */
  syncKind(kind: NeedsYouNotice['kind'], items: readonly NeedsYouNotice[]): void {
    const others = this.items.filter((item) => item.kind !== kind)
    const next = [...items, ...others].sort((a, b) => b.at - a.at).slice(0, 50)
    if (
      next.length === this.items.length &&
      next.every(
        (item, index) =>
          item.id === this.items[index]!.id &&
          item.at === this.items[index]!.at &&
          item.title === this.items[index]!.title &&
          item.body === this.items[index]!.body,
      )
    )
      return
    this.set(next)
  }

  /** Told of each notice the host raises that was not already listed, so Fix it can start what it learned to. */
  raised?: (notice: NeedsYouNotice) => void

  dismiss(id: string): void {
    if (this.items.some((item) => item.id === id)) this.set(this.items.filter((item) => item.id !== id))
    // Even one this host lost in a restart: a phone can still be showing its push.
    this.read([id])
  }
  clear(): void {
    const ids = this.items.map((item) => item.id)
    if (!ids.length) return
    this.set([])
    this.read(ids)
  }
  /**
   * A thread archived or marked done was dealt with: what it said about itself (finished, failed, needs input) goes on
   * every device. Notices the host raised about it for other reasons, such as a reminder, stay.
   */
  settleTask(taskId: string): void {
    const ids = this.items
      .filter((item) => item.taskId === taskId && item.id.startsWith('agent:'))
      .map((item) => item.id)
    if (!ids.length) return
    this.set(this.items.filter((item) => !ids.includes(item.id)))
    this.read(ids)
  }
  /** A deleted chat leaves no notice behind. */
  forgetTask(taskId: string): void {
    if (this.items.some((item) => item.taskId === taskId)) this.set(this.items.filter((item) => item.taskId !== taskId))
    this.forgotten(taskId)
  }
  private set(items: NeedsYouNotice[]) {
    this.items = items
    this.changed(items)
  }
}
