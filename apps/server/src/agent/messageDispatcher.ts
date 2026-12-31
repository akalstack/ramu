import { providerName, isAcpProvider } from '@ramu/shared/providers/providers'
import { requestsToCome, waitingNote } from './waitingRequests'
import { isPersons, messageDecision, messageSource, type MessageDecision } from './automatedDelivery'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  agentReadable,
  isResumePrompt,
  isRetry,
  splitHiddenContext,
  withHiddenContext,
} from '@ramu/shared/chat/visibleMessage'
import type {
  AgentEvent,
  AgentSessionInfo,
  QueuedMessage,
  QueuedWait,
  Attachment,
  MessageOrigin,
} from '@ramu/shared/types'
import { combineQueued, reportsOrigin, reportsText, splitReports, userEvent, withUpdates } from './inputQueue'
import { parseAnswerMessage } from '@ramu/shared/chat/questions'
import { WRITING_STATES, type StopMark } from './constants'
import { currentBranch, switchObstacle } from '../workspace/git'
import type { GoalManager, GoalManagerHost } from './goalManager'
import type { ProviderWaits } from './providerWait'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { SessionStarter } from './sessionStarter'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'
import { TurnEnded } from './agentRunner'
import { MessageTooLarge, type SessionProcess } from './sessionProcess'

/** How often feedback waiting for its branch checks whether the checkout is back on it. */
const BRANCH_RECHECK_MS = 15_000

/** Feedback for a branch the checkout is not on and cannot be switched to yet: it waits rather than failing. */
class BranchWait extends Error {}

const WAIT_ERRORS: Record<QueuedWait['reason'], (wait: QueuedWait) => string> = {
  turn: () => 'It sends when the running turn ends.',
  changes: ({ on }) => `Commit or discard the changes on ${on}, then send it.`,
  elsewhere: () => 'That branch is checked out in another folder. Switch that folder away from it, then send.',
  missing: () => 'That branch no longer exists here. Restore it, or remove the message.',
  detached: () => 'Check it out to send it.',
  folder: () => 'Its folder was removed. Remove the message.',
  branch: () => 'Switch to it, or press Send now.',
}

/** Sends feedback to a checkout on another branch: the agent switches, and nothing is stashed or thrown away. */
function withSwitch(text: string, on: string, branch: string): string {
  const { typed, hidden } = splitHiddenContext(text)
  return withHiddenContext(
    typed,
    [
      hidden,
      `This folder is on ${on}, not ${branch}. Before anything else run \`git status --porcelain\`; if it lists anything, stop and tell the person. Otherwise run \`git switch ${branch}\`, and stop if that fails. Never stash, reset or discard anything. When you have finished and committed, run \`git switch ${on}\` to leave the folder as you found it.`,
    ]
      .filter(Boolean)
      .join('\n'),
  )
}

/**
 * What became of a submitted message: it started a turn, went into the running turn, waits to go into it once the
 * current tool call ends (or starts the next turn if that one ends first), or waits in the queue behind it.
 */
export type Delivery = 'started' | 'steered' | 'steering' | 'queued'

/**
 * What became of a waiting message another thread's agent acted on: `steered` into the running turn, `steering` (it goes
 * in when the current tool call ends, or starts the next turn), `sent` as a turn of its own, still `waiting`, or `taken`
 * by a turn before the agent acted.
 */
/** The thread whose agent changes a message it sent; no id when it runs on another host. */
type QueueChanger = Extract<AgentEvent, { kind: 'queue-changed' }>['by']

export type QueuedOutcome = 'steered' | 'steering' | 'sent' | 'waiting' | 'taken'

export interface AgentSend {
  outcomes: Map<string, QueuedOutcome>
  /** The running turn was stopped, once, to send them. */
  stopped: boolean
  /** Why those still waiting were not sent, when it was more than the thread's own state. */
  refused?: string
}

/** The agent that acts on a thread's waiting messages; `named` when some are not its own, so the transcript says who did it. */
export interface QueueActor {
  taskId?: string
  title: string
  named: boolean
}

/** How long Send now waits for a stopped turn to end before giving up. */
const STOP_WAIT_MS = 15_000

function withHold(message: QueuedMessage, held: boolean): QueuedMessage {
  const { held: _wasHeld, ...rest } = message
  return held ? { ...rest, held: true } : rest
}

/** Waits to go along with another message, unless the person chose to send it now. */
const joins = (message: QueuedMessage) => !!message.joins && message.mode !== 'steer'

/** Older "Checks passed" notices stored before they set `joins` still change no files. */
const isChecksPassedNotice = (message: QueuedMessage) =>
  message.from?.kind === 'ramu' && message.from.title === 'Checks passed on {0}'

/** A slash command would read an update behind it as its arguments. */
const takesUpdates = (message: { text: string }) => !message.text.trimStart().startsWith('/')

/** Joined into another request, a command would be read as text, and a second review's feedback would lose its review. */
function goesTogether(messages: QueuedMessage[]): QueuedMessage[] {
  if (messages[0] && !takesUpdates(messages[0])) return messages.slice(0, 1)
  const end = messages.findIndex(
    (message, index) =>
      !takesUpdates(message) || (!!message.reviewId && messages.slice(0, index).some((before) => before.reviewId)),
  )
  return end < 0 ? messages : messages.slice(0, end)
}

/** What MessageDispatcher needs from the rest of the service. */
export interface MessageDispatcherHost
  extends
    Pick<GoalManager, 'controlGoal' | 'getGoal' | 'offersGoals' | 'setGoal'>,
    Pick<ProviderWaits, 'providerWait' | 'scheduleProvider'>,
    Pick<SessionRecorder, 'activeTools' | 'record' | 'requestStop'>,
    Pick<SessionRegistry, 'live' | 'runners' | 'transitioning'>,
    Pick<GoalManagerHost, 'admitStart'>,
    Pick<SessionProcess, 'fail'>,
    Pick<SessionStarter, 'send'>,
    Pick<SessionStore, 'get' | 'has' | 'isRecoveryPending' | 'latestEvent' | 'queuePaused' | 'queued' | 'threadDone'> {
  shutdown(): AgentService['shutdown']
  /** The session rests after a turn the person stopped. */
  stoppedByPerson(id: string): boolean
  /** The person's last Stop of the session, or the resume since; null when neither holds. */
  stopMark(id: string): StopMark | null
  markStop(id: string, mark: StopMark): void
  /** The session's thread is archived. */
  threadArchived?(id: string): boolean
  /** A paused chat holds the session's thread: its messages wait, and nothing starts a turn there. */
  pauseHeld?(id: string): boolean
  /** Makes a folder change that waits for the thread to rest; null when none does. */
  folderDue?(id: string): Promise<void> | null
  /** The person acted in a held thread, so it runs; false for the paused chat itself. */
  pauseExempt?(id: string): void
  /** Whether the thread answers someone who may only ask, and so has no work of its own. */
  asksOnly?(id: string): boolean
  /** Takes such a thread back to the provider it left; see `FallbackRouter.switchBack`. */
  switchBack?(id: string): Promise<boolean>
  /** Whether a paused project takes the person's own messages, while everything else there waits for Resume. */
  pauseAnswers?(id: string): boolean
  /** A person's command handled by the host instead of the agent, such as `/clear`; true when `text` was one. */
  threadCommand?(id: string, text: string): boolean
  /** Ramu queued it about a pull request that has since merged, closed or recovered. */
  feedbackStale?(message: QueuedMessage): Promise<boolean>
  /** `cwd` is the thread's own worktree, which Ramu may have its agent switch without asking. */
  ownsCheckout?(id: string, cwd: string): boolean
  /** Another thread's turn is running in this folder. */
  checkoutBusy?(id: string, cwd: string): boolean
}

/** The durable message queue: queuing, steering a running turn, sending queued messages once the checkout is free, and workspace reservations. */
export class MessageDispatcher {
  constructor(private readonly host: MessageDispatcherHost) {}

  private readonly sendingMessages = new Set<string>()
  /** Sessions whose turn is being stopped only so a message can start the next one. */
  readonly redirecting = new Set<string>()

  /** Sessions with a send in flight that has not reached 'running' yet; later submits must queue behind it. */
  readonly startingSends = new Set<string>()
  /**
   * Threads whose queue was woken while a message was starting, with whether that wake resumes a stopped thread. The
   * wake is kept, since nothing else may wake the queue again.
   */
  private readonly wokenWhileStarting = new Map<string, boolean>()

  readonly steering = new Set<string>()
  /** The pass over a session's waiting steers under way, which also takes one chosen meanwhile. */
  private readonly steeringPass = new Map<string, Promise<boolean>>()

  /**
   * Messages the person chose to send now, by session, with the mode each had: only these skip the wait for the running
   * tools, each as its own message, and one the agent refuses goes back to waiting as it did.
   */
  private readonly sendNow = new Map<string, Map<string, QueuedMessage['mode']>>()

  /** The id of the message each session is being sent, until it is recorded; see `sentId`. */
  private readonly sentIds = new Map<string, { sent: string; id: string }>()

  /** Updates going out with a message, until it is recorded: one request, but each keeps its own row. */
  private readonly joining = new Map<
    string,
    {
      sent: string
      text: string
      updates: QueuedMessage[]
      brief?: string
      /** Sent with Send all: the first message's own files, and the messages that went with it. */
      group?: { attachments: Attachment[]; others: QueuedMessage[] }
    }
  >()

  /** Queued messages found too large to start a session with, until another one of the queue gets through. */
  private readonly refusedSizes = new Map<string, Set<string>>()

  workspaceReservations = new Set<string>()

  capturing = new Set<string>()

  workspaceQueue = new Set<string>()

  private wakingWorkspace = false

  /** A wake that arrived mid-pass; the pass already visited the sessions it could have helped, so it runs again. */
  private wakeAgain = false

  /** Threads whose queue checks the branch again soon, since nothing reports a checkout switching branches. */
  private readonly branchRechecks = new Map<string, ReturnType<typeof setTimeout>>()

  async withWorkspaceReservation<T>(covers: string[], action: () => Promise<T>): Promise<T> {
    if (covers.some((cwd) => this.workspaceReservations.has(cwd) || this.capturing.has(cwd)))
      throw new Error('Wait for the workspace operation to finish')
    covers.forEach((cwd) => this.workspaceReservations.add(cwd))
    try {
      return await action()
    } finally {
      covers.forEach((cwd) => this.workspaceReservations.delete(cwd))
      this.wakeWorkspaceQueue()
    }
  }

  /** `by` is the thread that takes back its own message; the transcript says so. */
  removeQueued(id: string, messageId: string, by?: QueueChanger): void {
    this.host.get(id)
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    const messages = this.host.queued(id)
    if (!messages.some((message) => message.id === messageId))
      throw new Error('That message has already been sent or removed.')
    this.updateQueue(
      id,
      messages.filter((message) => message.id !== messageId),
    )
    if (by) this.host.record(id, { kind: 'queue-changed', by, change: 'removed' })
    this.tellNoneWaiting(id)
  }

  /** What the agent was last told waits behind its message; kept only while that is more than none. */
  private readonly toldWaiting = new Map<string, number>()

  private toCome(id: string): number {
    if (this.host.queuePaused(id) || this.host.providerWait(id) || this.holdsAll(id)) return 0
    return requestsToCome(
      this.host.queued(id).filter((message) => this.passesPause(id, message)),
      this.sendingMessages,
    )
  }

  /** The note about waiting requests for a message about to go; `told` says it went, so the next one knows. */
  waitingNote(id: string, text: string): { note: string; told: () => void } | null {
    // A slash command keeps its message to itself, and someone who may only ask has no work to check.
    if (text.trimStart().startsWith('/') || this.host.get(id).parentId || this.host.asksOnly?.(id)) return null
    const count = this.toCome(id)
    const note = waitingNote(count, this.toldWaiting.get(id) ?? 0)
    if (!note) return null
    return { note, told: () => void (count ? this.toldWaiting.set(id, count) : this.toldWaiting.delete(id)) }
  }

  /**
   * The last waiting request was taken back while the agent works, so nothing brings it the word that its checks are
   * due: it goes into the running turn by itself, with no message in the transcript. Where that cannot be done, or the
   * turn ended first, the next message says it.
   */
  private tellNoneWaiting(id: string): void {
    if (this.host.get(id).state !== 'running' || !this.toldWaiting.has(id) || this.toCome(id)) return
    if (this.host.queued(id).some((message) => message.held)) return
    const runner = this.host.runners.get(id)
    const live = this.host.live.get(id)
    // Cursor may make it a turn of its own.
    if (runner && (runner.steerInterrupts || this.host.get(id).provider === 'cursor')) return
    const next = this.waitingNote(id, '')
    if (!next || (!runner && !live)) return
    if (live) {
      live.input.push(next.note)
      next.told()
    } else void runner!.steer(next.note).then(next.told, () => {})
  }

  /** Keeps a waiting steer for when the turn is done, in its place in the queue. */
  deferQueued(id: string, messageId: string): void {
    this.host.get(id)
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    const messages = this.host.queued(id)
    if (!messages.some((message) => message.id === messageId))
      throw new Error('That message has already been sent or removed.')
    this.updateQueue(
      id,
      messages.map((message) => (message.id === messageId ? { ...message, mode: 'queue' } : message)),
    )
    this.sendNow.get(id)?.delete(messageId)
    this.release(id)
  }

  /** A held message waits while the person edits it; releasing it sends it at its usual moment. */
  holdQueued(id: string, messageId: string, held: boolean): void {
    this.host.get(id)
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    const messages = this.host.queued(id)
    if (!messages.some((message) => message.id === messageId))
      throw new Error('That message has already been sent or removed.')
    this.updateQueue(
      id,
      messages.map((message) => (message.id === messageId ? withHold(message, held) : message)),
    )
    if (!held) this.release(id)
  }

  /**
   * Saving an edit changes the message where it is: it keeps its place in the queue and goes out at its usual moment.
   * Its files stay as they are unless `attachments` gives the new ones. A message no longer held was saved or released
   * on another device meanwhile, so it is refused rather than overwritten.
   */
  editQueued(id: string, messageId: string, text: string, attachments?: Attachment[]): void {
    this.host.get(id)
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    const messages = this.host.queued(id)
    const message = messages.find((entry) => entry.id === messageId)
    if (!message) throw new Error('That message has already been sent or removed.')
    if (!message.held) throw new Error('That message is no longer held for this edit. Save it again.')
    const { attachments: current = [], ...rest } = withHold(message, false)
    const files = attachments ?? current
    if (!text.trim() && !files.length) throw new Error('Enter a message, or remove it instead.')
    const taken = message.from?.kind === 'thread-message' && text !== message.text
    const edited = {
      ...rest,
      text,
      ...(files.length ? { attachments: files } : {}),
      ...(taken ? { personEdited: true as const } : {}),
    }
    this.updateQueue(
      id,
      messages.map((entry) => (entry.id === messageId ? edited : entry)),
    )
    this.release(id)
  }

  private release(id: string): void {
    void this.dispatchSteering(id)
    queueMicrotask(() => {
      void this.dispatchQueued(id)
    })
  }

  /** Puts the queue in the given order. Messages missing from `order` keep their place at the end; unknown ids are ignored. */
  reorderQueued(id: string, order: string[]): void {
    this.host.get(id)
    const messages = this.host.queued(id)
    const rank = new Map(order.map((messageId, index) => [messageId, index]))
    const sorted = [...messages].sort(
      (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    )
    if (sorted.every((message, index) => message.id === messages[index]!.id)) return
    this.updateQueue(id, sorted)
  }

  /**
   * Sends one queued message ahead of the rest, and nothing else: steers a running turn, or starts a turn now even
   * while the queue is paused. With `interrupt`, it does not wait for the running tools, and a turn on a provider that
   * takes no input is stopped first.
   */
  async sendQueuedNow(id: string, messageId: string, interrupt = false): Promise<void> {
    this.host.pauseExempt?.(id)
    await this.turnStarted(id)
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    const message = this.host.queued(id).find((entry) => entry.id === messageId)
    if (!message) throw new Error('That message has already been sent or removed.')
    let switchFrom: string | undefined
    if (message.checkout) {
      this.sendingMessages.add(messageId)
      try {
        switchFrom = await this.validateCheckout(id, message, true)
      } catch (error) {
        // The row now says why, in place of a button that fails.
        if (error instanceof BranchWait) await this.markWaits(id)
        throw error
      } finally {
        this.sendingMessages.delete(messageId)
      }
    }
    await this.choosing(id, async () => {
      const session = this.host.get(id)
      if (WRITING_STATES.includes(session.state)) {
        // Send now on a provider that takes input mid-turn steers at once, without waiting for the running tools and
        // without stopping the turn; only a provider that cannot steer has its turn stopped first.
        if (!this.canSteer(session, true)) {
          if (interrupt) return this.interruptAndSend(id, [message])
          throw this.takesNone(session)
        }
        if (await this.steerChosen(id, [message], interrupt)) return
      }
      await this.startChosen(id, [message.id], switchFrom)
    })
  }

  /**
   * Sends the queued messages the person saw when they pressed Send all, in order, each kept as its own message: into
   * the running turn, or as one turn. A provider that would stop its turn for each has it stopped once. A message being
   * edited or waiting for its branch stays; once one fails, it and those after it stay too. As with Send now, a paused
   * queue does not hold them.
   */
  sendAllQueuedNow(id: string, messageIds: readonly string[]): Promise<void> {
    return this.sendAllChosen(id, messageIds, true)
  }

  /**
   * Steers the queued messages the person saw when they pressed Steer all, in order, each as its own message, once the
   * running tools finish. It leaves what Send all leaves, and never stops the turn; if that ends first they start the
   * next one together.
   */
  steerAllQueued(id: string, messageIds: readonly string[]): Promise<void> {
    return this.sendAllChosen(id, messageIds, false)
  }

  private async sendAllChosen(id: string, messageIds: readonly string[], now: boolean): Promise<void> {
    this.host.pauseExempt?.(id)
    await this.turnStarted(id)
    const pressed = new Set(messageIds)
    /** Feedback the agent has to switch branches for goes out by itself, or the others would be worked on over there. */
    const alone = new Set<string>()
    const waiting = () =>
      this.host
        .queued(id)
        .filter(
          (message) =>
            pressed.has(message.id) &&
            !message.held &&
            !message.waits &&
            !alone.has(message.id) &&
            !this.sendingMessages.has(message.id),
        )
    let refused: unknown
    for (const message of waiting()) {
      if (!message.checkout) continue
      try {
        if (await this.validateCheckout(id, message)) alone.add(message.id)
      } catch (error) {
        refused ??= error
        if (!(error instanceof BranchWait)) alone.add(message.id)
      }
    }
    // Their rows now say what they wait for, which also leaves them out here.
    if (refused) await this.markWaits(id)
    if (!waiting().length) {
      if (refused) throw refused
      const [first] = alone
      return first === undefined ? undefined : this.sendQueuedNow(id, first, now)
    }
    await this.choosing(id, async () => {
      const session = this.host.get(id)
      if (WRITING_STATES.includes(session.state)) {
        // The same test as for Ramu's own messages: false where a steer cancels the turn, which would happen for each.
        if (!this.canSteer(session)) {
          if (now) return this.interruptAndSend(id, waiting())
          throw this.takesNone(session)
        }
        if (await this.steerChosen(id, waiting(), now, !now)) return
      }
      await this.startChosen(
        id,
        waiting().map((message) => message.id),
      )
    })
  }

  /**
   * Steers or sends now messages that wait in a thread, for another thread's agent. It uses the person's own sends, but
   * only on a turn that runs: in a resting thread a message waits for something no agent gets past (a Stop, a pause,
   * room, a usage limit, its branch), so there it stays where it is. Nothing here throws for a message that stays, or
   * its sender would send it a second time.
   */
  async sendForAgent(
    id: string,
    messageIds: readonly string[],
    how: 'steer' | 'now',
    by: QueueActor,
  ): Promise<AgentSend> {
    const asked = new Set(messageIds)
    const present = new Set(this.host.queued(id).flatMap((message) => (asked.has(message.id) ? [message.id] : [])))
    let went: QueuedOutcome = 'waiting'
    let stopped = false
    let refused: string | undefined
    let chosen: QueuedMessage[] = []
    try {
      await this.turnStarted(id)
      await this.choosing(id, async () => {
        const session = this.host.get(id)
        if (!WRITING_STATES.includes(session.state) || this.heldFromAgents(id) || this.host.providerWait(id)) return
        chosen = this.host.queued(id).filter(
          (message) =>
            asked.has(message.id) &&
            !message.held &&
            // Ramu sends feedback for a branch itself, once the checkout is on it.
            !message.checkout &&
            !this.sendingMessages.has(message.id),
        )
        if (!chosen.length) return
        const steers = this.canSteer(session)
        if (!steers && how === 'steer') {
          refused = `${providerName(session.provider)} can't take a message mid-turn.`
          return
        }
        if (!steers && session.state === 'needs-input') {
          refused = 'The turn waits for the person’s answer, so it was not stopped.'
          return
        }
        if (by.named || !steers)
          this.host.record(id, {
            kind: 'queue-sent',
            by: { ...(by.taskId ? { taskId: by.taskId } : {}), title: by.title },
            ...(steers ? {} : { stopped: true as const }),
          })
        if (!steers) {
          went = 'sent'
          stopped = true
          return this.interruptAndSend(id, chosen)
        }
        went = 'steered'
        await this.steerChosen(id, chosen, how === 'now', how === 'steer')
      })
    } catch (error) {
      refused = error instanceof Error ? error.message : String(error)
    }
    const acted = new Set(chosen.map((message) => message.id))
    const left = new Map(this.host.queued(id).map((message) => [message.id, message]))
    return {
      outcomes: new Map(
        messageIds.map((messageId): [string, QueuedOutcome] => {
          const waits = left.get(messageId)
          if (waits) return [messageId, acted.has(messageId) && waits.mode === 'steer' ? 'steering' : 'waiting']
          return [messageId, present.has(messageId) && acted.has(messageId) ? went : 'taken']
        }),
      ),
      stopped,
      ...(refused ? { refused } : {}),
    }
  }

  /** Whether the thread is stopped, paused, done or put away, or in a paused project: only the person sends there. */
  heldFromAgents(id: string): boolean {
    return (
      this.decide(id, false, { kind: 'thread-message', title: '' }, false) !== 'deliver' || !!this.host.pauseHeld?.(id)
    )
  }

  /** Changes a waiting message its own sender corrects, in its place; one the person is editing is theirs to finish. */
  rewriteQueued(id: string, messageId: string, change: Pick<QueuedMessage, 'text' | 'from'>, by: QueueChanger): void {
    if (this.sendingMessages.has(messageId)) throw new Error('This message is already being sent.')
    this.updateQueue(
      id,
      this.host.queued(id).map((entry) => (entry.id === messageId ? { ...entry, ...change } : entry)),
    )
    this.host.record(id, { kind: 'queue-changed', by, change: 'edited' })
  }

  private takesNone({ provider }: AgentSessionInfo): Error {
    return new Error(`${providerName(provider)} can't take a message mid-turn. Stop the turn to send it now.`)
  }

  /** Runs a send the person chose; meanwhile nothing else in the queue may start a turn ahead of it. */
  private async choosing(id: string, send: () => Promise<void>): Promise<void> {
    this.startingSends.add(id)
    try {
      await send()
    } finally {
      this.startingSends.delete(id)
      this.wakeAfterStart(id)
    }
  }

  /** A message chosen while the turn before it is still starting waits for that turn, then joins it. */
  private async turnStarted(id: string): Promise<void> {
    const deadline = Date.now() + STOP_WAIT_MS
    while (this.startingSends.has(id)) {
      if (this.host.shutdown() || Date.now() > deadline)
        throw new Error('The turn is still starting. Try again in a moment.')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }

  /** Resolves once the running turn is over. */
  private async turnOver(id: string): Promise<void> {
    const deadline = Date.now() + STOP_WAIT_MS
    while (WRITING_STATES.includes(this.host.get(id).state)) {
      if (this.host.shutdown() || Date.now() > deadline)
        throw new Error('The turn did not stop in time. Stop it, then send the message.')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }

  /**
   * Steers the chosen messages into the running turn; false when that turn ended first, with them still queued. With
   * `together` each stays a message of its own, and they start the next turn as one if this one ends first.
   */
  private async steerChosen(id: string, chosen: QueuedMessage[], now: boolean, together = false): Promise<boolean> {
    const ids = new Set(chosen.map((message) => message.id))
    if (now) {
      const marked = this.sendNow.get(id) ?? new Map<string, QueuedMessage['mode']>()
      for (const message of chosen) if (!marked.has(message.id)) marked.set(message.id, message.mode)
      this.sendNow.set(id, marked)
    }
    this.updateQueue(
      id,
      this.host
        .queued(id)
        .map((entry) =>
          ids.has(entry.id)
            ? { ...withHold(entry, false), mode: 'steer', ...(together ? { together: true as const } : {}) }
            : entry,
        ),
    )
    if (!(await (this.steeringPass.get(id) ?? this.dispatchSteering(id))) || !now) return true
    await this.turnOver(id)
    return false
  }

  /** Starts a turn with the chosen messages ahead of the rest of the queue, which keeps its order and its pause. */
  private async startChosen(id: string, messageIds: string[], switchFrom?: string): Promise<void> {
    const before = this.host.queued(id)
    const chosen = before.filter((message) => messageIds.includes(message.id))
    if (!chosen.length) return
    const paused = this.host.queuePaused(id)
    if (this.host.providerWait(id)) {
      if (paused)
        throw new Error(
          'The provider is at its limit and the queue is paused. Resume it to send when the limit resets.',
        )
      // First in line for when the limit resets.
      this.updateQueue(id, [...chosen, ...before.filter((message) => !chosen.includes(message))])
      this.host.scheduleProvider(id)
      return
    }
    const group = goesTogether(chosen)
    // Steers left by the turn a Stop ended would go into this one, though the pause holds them.
    const rest = before
      .filter((entry) => !group.includes(entry))
      .map((entry): QueuedMessage => (paused && entry.mode === 'steer' ? { ...entry, mode: 'queue' } : entry))
    this.updateQueue(id, rest, rest.length > 0 && paused)
    try {
      await this.sendGroup(id, group, switchFrom)
    } catch (error) {
      this.putBack(id, group, before, paused)
      throw error
    }
    // What could not be part of the message that started the turn joins it, where the agent takes input.
    const later = chosen.slice(group.length)
    const session = this.host.get(id)
    if (later.length && WRITING_STATES.includes(session.state) && this.canSteer(session))
      await this.steerChosen(id, later, true)
  }

  /** Messages that were not sent return to where they were among those still waiting. */
  private putBack(id: string, messages: QueuedMessage[], before: QueuedMessage[], paused: boolean): void {
    const place = new Map(before.map((message, index) => [message.id, index]))
    const at = (message: QueuedMessage) => place.get(message.id) ?? before.length
    this.updateQueue(
      id,
      [...messages, ...this.host.queued(id)].sort((a, b) => at(a) - at(b)),
      paused,
    )
  }

  /**
   * Stops the running turn once and sends `messages` as the next one. The rest of the queue is held meanwhile so it
   * cannot go out first, and keeps its own paused state afterwards; if the send fails, the messages return to their
   * places in a paused queue. Goals keep running: this redirects the turn, not the goal.
   */
  private async interruptAndSend(id: string, chosen: QueuedMessage[]): Promise<void> {
    let paused = this.host.queuePaused(id)
    const messages = goesTogether(chosen)
    const before = this.host.queued(id)
    const ids = new Set(messages.map((message) => message.id))
    messages.forEach((message) => this.sendingMessages.add(message.id))
    this.redirecting.add(id)
    this.updateQueue(
      id,
      before.filter((entry) => !ids.has(entry.id)),
      true,
    )
    try {
      // The turn ends as an interrupted one, not as the failure some providers report for it.
      this.host.requestStop(id)
      const runner = this.host.runners.get(id)
      if (runner) await runner.interrupt()
      else await this.host.live.get(id)?.query.interrupt()
      await this.turnOver(id)
      await this.sendGroup(id, messages)
    } catch (error) {
      paused = true
      this.putBack(id, messages, before, true)
      throw error
    } finally {
      messages.forEach((message) => this.sendingMessages.delete(message.id))
      this.redirecting.delete(id)
      if (!this.host.shutdown()) this.updateQueue(id, this.host.queued(id), paused)
    }
  }

  /** Remembers the id `text` goes out under, for the transcript entry recorded once the agent is handed it. */
  nameSent(id: string, text: string, messageId: string | undefined): void {
    if (messageId) this.sentIds.set(id, { sent: text, id: messageId })
    else this.sentIds.delete(id)
  }

  /** The id `text` was sent under, when it was named, so a message put back in the queue keeps it. */
  sentId(id: string, text: string): string | undefined {
    const known = this.sentIds.get(id)
    return known?.sent === text ? known.id : undefined
  }

  /**
   * Claude and Codex always steer; other runners say so themselves once running. Where steering cancels the turn,
   * Ramu's own messages (advice, answers, helper reports) are queued so they never throw away the agent's work.
   */
  canSteer(session: AgentSessionInfo, fromUser = false): boolean {
    if (!isAcpProvider(session.provider)) return true
    const runner = this.host.runners.get(session.id)
    return !!runner?.canSteer && (fromUser || !runner.steerInterrupts)
  }

  updateQueue(id: string, messages: QueuedMessage[], paused = this.host.queuePaused(id)): void {
    const stoppedAt = paused && messages.length ? this.stoppedAt(id) : undefined
    this.host.record(id, {
      kind: 'queue',
      messages,
      paused,
      ...(stoppedAt === undefined ? {} : { stoppedAt }),
      ...(messages.length ? { steers: this.canSteer(this.host.get(id)) } : {}),
    })
  }

  /** When the person stopped what is now held, or undefined when no Stop of theirs holds it. */
  private stoppedAt(id: string): number | undefined {
    const mark = this.host.stopMark(id)
    if (mark && !mark.resumed) return mark.at
    const queue = this.host.latestEvent(id, 'queue')
    // A thread stopped by an earlier release has no time for its Stop.
    return queue?.stoppedAt ?? (this.host.stoppedByPerson(id) ? 0 : undefined)
  }

  /**
   * Durable background input; preserve a user's paused queue. An update joins the next request. Anything else reaches a
   * running turn as soon as it is on its branch, on an agent that takes input without stopping: waiting for the turn to
   * end held check results for as long as a goal kept the agent going.
   */
  enqueueBackground(
    id: string,
    text: string,
    checkout: NonNullable<QueuedMessage['checkout']>,
    from?: MessageOrigin,
    update = false,
    about?: string,
    chosen = false,
  ): void {
    this.host.get(id)
    // A Ramu row folds the whole message, so what the agent was told stays one click away.
    const origin = from?.kind === 'ramu' ? { ...from, detail: agentReadable(text).slice(0, 20_000) } : from
    const message: QueuedMessage = {
      id: randomUUID(),
      text,
      mode: 'queue',
      checkout,
      ...(origin ? { from: origin } : {}),
      ...(update ? { joins: true as const } : {}),
      ...(about ? { about } : {}),
      ...(chosen ? { chosen: true as const } : {}),
    }
    // A waiting message about the same thing is out of date: the agent reads only the newest.
    const queued = this.host
      .queued(id)
      .filter((entry) => !about || entry.about !== about || entry.held || entry.sending)
    const decision = this.decide(id, false, from, false)
    if (decision === 'drop') return
    if (decision === 'hold') {
      this.updateQueue(id, [...queued, message], true)
      return void this.markWaits(id)
    }
    this.updateQueue(id, [...queued, message])
    this.workspaceQueue.add(id)
    this.wakeWorkspaceQueue()
    if (!update && !this.host.queuePaused(id)) void this.steerBackground(id, message.id)
  }

  /** Threads holding finished reports that go out together, and the timer that sends them. */
  private readonly gathering = new Map<string, ReturnType<typeof setTimeout>>()

  /**
   * A finished thread's report to the thread that started or follows it. It asks for nothing at once, so it waits in
   * the queue for `delayMs` and goes with whatever else arrives meanwhile, as one turn: other finished reports, a
   * report that needs the person (which wakes the thread at once and takes these along), or the person's own message.
   * A thread at work gets it when its turn ends, as any update. Several read as one digest of their `brief` lines.
   */
  submitGathered(id: string, text: string, from: MessageOrigin, brief: string, delayMs: number): Delivery {
    const session = this.host.get(id)
    const decision = this.decide(id, false, from, false)
    if (decision === 'drop') return 'queued'
    const message: QueuedMessage = { id: randomUUID(), text, mode: 'queue', from, joins: true, brief }
    if (decision === 'hold') {
      this.updateQueue(id, [...this.host.queued(id), message], true)
      return 'queued'
    }
    this.updateQueue(id, [...this.host.queued(id), message])
    if (!WRITING_STATES.includes(session.state)) this.gather(id, delayMs)
    return 'queued'
  }

  /** Sends the reports gathered for a thread once `delayMs` has passed; one timer a thread, set by its first report. */
  gather(id: string, delayMs: number): void {
    if (this.gathering.has(id) || !this.host.queued(id).some((message) => message.brief)) return
    const timer = setTimeout(
      () => {
        this.gathering.delete(id)
        this.dispatchLater(id)
      },
      Math.max(0, delayMs),
    )
    timer.unref?.()
    this.gathering.set(id, timer)
  }

  /** Whether a message may reach the thread in the state it is in; see `messageDecision`. */
  private decide(id: string, fromUser: boolean, from: MessageOrigin | undefined, review: boolean): MessageDecision {
    const source = messageSource(fromUser, from, review)
    if (source === 'person') return 'deliver'
    return messageDecision(source, {
      done: this.host.threadDone(id),
      archived: this.host.threadArchived?.(id) ?? false,
      paused: this.host.queuePaused(id),
      stopped: this.host.stoppedByPerson(id),
      writing: WRITING_STATES.includes(this.host.get(id).state),
    })
  }

  /** Steers a background message into the running turn once its checkout is on its branch; otherwise it stays queued. */
  private async steerBackground(id: string, messageId: string): Promise<void> {
    const waiting = () =>
      this.host.queued(id).find((entry) => entry.id === messageId && !entry.held && !this.sendingMessages.has(entry.id))
    const message = waiting()
    const session = this.host.get(id)
    if (!message || !WRITING_STATES.includes(session.state) || !this.canSteer(session)) return
    if (await this.host.feedbackStale?.(message)) return this.dropQueued(id, [messageId])
    try {
      await this.validateCheckout(id, message)
    } catch {
      // On another branch it waits in the queue, as it does for an idle thread: nothing switches under a running turn.
      await this.markWaits(id)
      return
    }
    const now = this.host.get(id)
    if (this.host.shutdown() || !waiting() || !WRITING_STATES.includes(now.state) || this.host.queuePaused(id)) return
    this.updateQueue(
      id,
      this.host.queued(id).map((entry) => (entry.id === messageId ? { ...entry, mode: 'steer' } : entry)),
    )
    await this.dispatchSteering(id)
  }

  /** Re-register durable background messages after a service restart without unpausing user input. */
  wakeBackground(id: string): void {
    if (this.host.queuePaused(id) || !this.host.queued(id).some((message) => message.checkout)) return
    if (['needs-input', 'stopped', 'failed'].includes(this.host.get(id).state)) return
    this.workspaceQueue.add(id)
    this.wakeWorkspaceQueue()
  }

  /**
   * Whether feedback's checkout can take it: on its branch, or on another one it can safely be switched from (`on`,
   * with `own` when that may happen without the person). Updates change no files, so they are true on any branch.
   */
  private async checkoutState(
    id: string,
    message: QueuedMessage,
  ): Promise<{ wait?: QueuedWait; on?: string; own?: boolean }> {
    if (message.joins || isChecksPassedNotice(message)) return {}
    const { checkout } = message
    if (!checkout) return {}
    const { cwd, branch } = checkout
    const on = await currentBranch(cwd)
    if (on === branch) return {}
    const wait = (reason: QueuedWait['reason']) => ({ wait: { reason, branch, ...(on ? { on } : {}) } })
    // A removed folder has no branch to come back to: waiting for one would try again for ever.
    if (!existsSync(cwd)) return wait('folder')
    if (!on) return wait('detached')
    if (WRITING_STATES.includes(this.host.get(id).state) || this.host.checkoutBusy?.(id, cwd)) return wait('turn')
    const obstacle = await switchObstacle(cwd, branch)
    return obstacle ? wait(obstacle) : { on, own: !!this.host.ownsCheckout?.(id, cwd) }
  }

  /** The branch the agent has to switch from, if any; throws while the message has to wait. */
  private async validateCheckout(id: string, message: QueuedMessage, byPerson = false): Promise<string | undefined> {
    const state = await this.checkoutState(id, message)
    if (state.wait?.reason === 'folder')
      throw new Error(`The folder this message is for, ${message.checkout!.cwd}, was removed.`)
    const wait =
      state.wait ??
      (state.on && !state.own && !byPerson ? { reason: 'branch' as const, branch: message.checkout!.branch } : null)
    if (wait)
      throw new BranchWait(
        `Pull request feedback is waiting for branch ${wait.branch}. ${WAIT_ERRORS[wait.reason](wait)}`,
      )
    return state.on
  }

  /** Writes on each waiting message why it cannot go out, so its row says so before anyone presses Send now. */
  async markWaits(id: string): Promise<void> {
    if (this.host.shutdown()) return
    const waits = new Map<string, QueuedWait | undefined>()
    for (const message of this.host.queued(id)) {
      if (!message.checkout) continue
      const state = await this.checkoutState(id, message).catch(() => null)
      if (!state) continue
      const { branch } = message.checkout
      waits.set(
        message.id,
        state.wait ?? (state.on && !state.own ? { reason: 'branch', branch, on: state.on } : undefined),
      )
    }
    if (this.host.shutdown()) return
    const messages = this.host.queued(id)
    const next = messages.map((message): QueuedMessage => {
      if (!waits.has(message.id)) return message
      const { waits: _before, ...rest } = message
      const wait = waits.get(message.id)
      return wait ? { ...rest, waits: wait } : rest
    })
    if (next.some((message, index) => JSON.stringify(message.waits) !== JSON.stringify(messages[index]!.waits)))
      this.updateQueue(id, next)
    // Nothing reports a commit or a branch switch, so what waits is looked at again.
    if (next.some((message) => message.waits)) this.recheckBranch(id)
  }

  /** Takes out feedback that no longer applies. A pause over an empty queue would only block what comes later. */
  dropQueued(id: string, messageIds: readonly string[]): void {
    const messages = this.host.queued(id)
    const left = messages.filter((message) => !messageIds.includes(message.id) || this.sendingMessages.has(message.id))
    if (left.length === messages.length) return
    this.updateQueue(id, left, left.length > 0 && this.host.queuePaused(id))
    if (left.length) this.release(id)
  }

  private recheckBranch(id: string): void {
    if (this.branchRechecks.has(id)) return
    const timer = setTimeout(() => {
      this.branchRechecks.delete(id)
      if (this.host.shutdown()) return
      // Sending looks again itself; a paused or busy thread only has its rows brought up to date.
      void this.markWaits(id).then(() => this.dispatchLater(id))
    }, BRANCH_RECHECK_MS)
    timer.unref?.()
    this.branchRechecks.set(id, timer)
  }

  /** Stop holds queued messages so they do not fire at a stopped chat. An empty queue has nothing to hold, and a hidden pause would block later resumes. */
  pauseQueue(id: string): void {
    if (this.host.queued(id).length) this.updateQueue(id, this.host.queued(id), true)
  }

  /**
   * Lifts the hold a Stop put on a thread, until it is stopped again. `by` is the thread that did it for the person:
   * the transcript says so, and the thread waits for room like any work one thread hands another.
   */
  resumeQueue(id: string, by?: { taskId: string; title: string }): void {
    this.host.get(id)
    // Resume on a thread's own queue is the person acting there.
    if (!by) this.host.pauseExempt?.(id)
    if (by || this.host.stoppedByPerson(id))
      this.host.markStop(id, { at: 0, resumed: true, ...(by ? { room: true as const } : {}) })
    this.updateQueue(id, this.host.queued(id), false)
    if (by) this.host.record(id, { kind: 'queue-resumed', by })
    // Its place in line is taken now, so whoever resumed it can be told which.
    if (by && !WRITING_STATES.includes(this.host.get(id).state) && !this.hasRoom(id)) return
    void this.dispatchSteering(id)
    queueMicrotask(() => {
      void this.dispatchQueued(id, true)
    })
  }

  async submit(
    id: string,
    text: string,
    mode: 'queue' | 'steer',
    attachments: Attachment[] = [],
    reviewId?: string,
    fromUser = false,
    from?: MessageOrigin,
    update = false,
    /** The sending device's id for the message, which its queue entry and transcript entry carry. */
    messageId: string = randomUUID(),
  ): Promise<Delivery> {
    // Only the person sets a goal: it starts turns by itself, so a message from a paired host, a terminal, a helper or
    // another agent is never read as one.
    if (fromUser && !from && this.goalCommand(id, text, attachments, reviewId, messageId)) return 'started'
    if (fromUser && !from && !attachments.length && this.host.threadCommand?.(id, text)) return 'started'
    if (!text.trim() && !attachments.length) throw new Error('Enter a message or attach a file first.')
    if (fromUser && !from && isRetry(text) && (await this.host.switchBack?.(id))) return 'started'
    // A turn being started holds the same mark while its files are read; a message sent then waits in the queue.
    if (this.host.transitioning.has(id) && !this.startingSends.has(id))
      throw new Error('Provider switch in progress. Try again in a moment.')
    const session = this.host.get(id)
    // Continue pressed again before the thread reads as working: what it asks for is already under way.
    if (
      isResumePrompt(text) &&
      !attachments.length &&
      !reviewId &&
      (WRITING_STATES.includes(session.state) ||
        this.startingSends.has(id) ||
        this.host.queued(id).some((message) => isResumePrompt(message.text)))
    )
      return 'started'
    if (update) mode = 'queue'
    const entry = (how: 'queue' | 'steer'): QueuedMessage => ({
      id: messageId,
      text,
      mode: how,
      ...(attachments.length ? { attachments } : {}),
      ...(reviewId ? { reviewId } : {}),
      ...(from ? { from } : {}),
      ...(from?.kind === 'thread-message' ? { sentAt: Date.now() } : {}),
      ...(update ? { joins: true as const } : {}),
    })
    // A thread the person finished, put away, stopped or paused takes no turn they did not start or ask for: the
    // message waits in the paused queue, and their next message there sends it along.
    const decision = this.decide(id, fromUser, from, !!reviewId)
    if (decision === 'drop') return 'queued'
    if (decision === 'hold') {
      this.updateQueue(id, [...this.host.queued(id), entry('queue')], true)
      return 'queued'
    }
    // A paused project holds what would start or join a turn. The person writing there is answered, and writing in one
    // of its threads runs that thread.
    if (fromUser && isPersons({ from })) this.host.pauseExempt?.(id)
    else if (this.host.pauseHeld?.(id)) {
      this.updateQueue(id, [...this.host.queued(id), entry('queue')], this.host.queuePaused(id))
      return 'queued'
    }
    if (!this.canSteer(session, fromUser)) mode = 'queue'
    if (!WRITING_STATES.includes(session.state)) {
      // The person's message keeps its order behind their own and others' messages, but not behind Ramu's feedback
      // waiting for its branch or in a held queue: that waited on, and blocked, everything the person sent after it.
      const ahead = this.host.queued(id).some((message) => !fromUser || !message.checkout)
      if (this.workspaceBusy(session.covers) || ahead || this.startingSends.has(id)) {
        this.updateQueue(id, [...this.host.queued(id), entry('queue')], false)
        this.workspaceQueue.add(id)
        this.wakeWorkspaceQueue()
        return 'queued'
      }
      if (!fromUser && from?.kind === 'thread-message') {
        // It joins the queue first, so the line finds it there while it waits.
        this.updateQueue(id, [...this.host.queued(id), entry('queue')], false)
        if (!this.hasRoom(id)) return 'queued'
        this.updateQueue(
          id,
          this.host.queued(id).filter((message) => message.id !== messageId),
        )
      }
      this.updateQueue(id, this.host.queued(id), false)
      this.startingSends.add(id)
      try {
        await this.sendMessage(id, { text, attachments, reviewId, from, messageId })
        return 'started'
      } catch (error) {
        if (!(error instanceof MessageTooLarge)) throw error
        this.keepTooLarge(id, entry('queue'), error)
        return 'queued'
      } finally {
        this.startingSends.delete(id)
        this.wakeAfterStart(id)
        // Messages that arrived while this one was starting go out together once the turn is idle.
        if (this.host.queued(id).length) {
          this.workspaceQueue.add(id)
          this.wakeWorkspaceQueue()
        }
      }
    }
    const queued = entry(mode)
    this.updateQueue(id, [...this.host.queued(id), queued], false)
    if (mode !== 'steer') return 'queued'
    // Keep steering visible in the queue until all active tools have finished.
    // Native steering then applies the input without interrupting the current turn.
    await this.dispatchSteering(id)
    return this.host.queued(id).some((message) => message.id === queued.id) ? 'steering' : 'steered'
  }

  /**
   * Steers waiting messages into the running turn once its running tools finish; one the person chose to send now goes
   * at once and by itself, and leaves the others waiting. True when the turn ended before taking one. A paused queue
   * does not hold them: the pause keeps a stopped thread from starting a turn by itself, while a steer is for the
   * turn running now. Held after a Stop, one never reached the work the agent then carried on with.
   */
  async dispatchSteering(id: string): Promise<boolean> {
    if (
      this.host.shutdown() ||
      (!this.sendNow.has(id) && (this.host.activeTools.get(id)?.size || this.holdsAll(id))) ||
      this.steering.has(id) ||
      this.host.transitioning.has(id)
    )
      return false
    // With no turn in progress there is nothing to steer; holding the flag would stop dispatchQueued from resuming a failed or stopped chat.
    if (!WRITING_STATES.includes(this.host.get(id).state)) return false
    this.steering.add(id)
    const pass = this.steerWaiting(id)
    this.steeringPass.set(id, pass)
    return pass
  }

  private async steerWaiting(id: string): Promise<boolean> {
    let ended = false
    try {
      // Brief window so messages sent within milliseconds of each other are steered as one request.
      await new Promise((resolve) => setTimeout(resolve, 75))
      while (!this.host.shutdown() && this.host.get(id).state === 'running') {
        const steers = this.host
          .queued(id)
          .filter(
            (message) =>
              message.mode === 'steer' &&
              !message.held &&
              (this.passesPause(id, message) || this.sendNow.get(id)?.has(message.id)),
          )
        const chosen = steers.find((message) => this.sendNow.get(id)?.has(message.id))
        const waits = this.host.activeTools.get(id)?.size
        const waiting = chosen ? [chosen] : waits ? [] : steers
        if (!waiting.length) break
        // An answer to a question goes as its own message: joined to what the person typed next, their words would
        // read in the chat as part of the answer.
        // A message someone else sent goes alone too, so the transcript shows each under who sent it: only the
        // person's own messages are joined. Those steered with Steer all go one by one, as they were written.
        const other = waiting.findIndex(
          (message, index) => index > 0 && (parseAnswerMessage(message.text) || !!message.from || !!message.together),
        )
        const batch =
          parseAnswerMessage(waiting[0]!.text) || waiting[0]!.from || waiting[0]!.together
            ? [waiting[0]!]
            : other < 0
              ? waiting
              : waiting.slice(0, other)
        const codex = this.host.runners.get(id)
        const live = this.host.live.get(id)
        if (!codex && !live) break
        const combined = combineQueued(batch)
        // The person's message is a request anyway, so updates that were waiting go with it.
        const updates = chosen ? [] : this.updatesFor(id, combined)
        const sending = [...batch, ...updates]
        const text = withUpdates({ text: combined.text }, updates)
        sending.forEach((message) => this.sendingMessages.add(message.id))
        const behind = this.waitingNote(id, text)
        const handed = behind ? `${text}\n\n${behind.note}` : text
        try {
          if (codex) await codex.steer(handed, combined.attachments)
          else live!.input.push(handed, combined.attachments)
          behind?.told()
        } catch (error) {
          // Keep unsent input visible and recoverable; a finishing turn may win the race. A turn that ended first is
          // not an error: the message stays in the queue and starts the next turn.
          ended = error instanceof TurnEnded
          if (!ended) {
            this.host.record(id, { kind: 'error', message: `Steering message is still pending: ${String(error)}` })
            // Those chosen with it stay too, each waiting as it did before.
            const modes = this.sendNow.get(id)
            if (chosen && modes)
              this.updateQueue(
                id,
                this.host
                  .queued(id)
                  .map((entry) => (modes.has(entry.id) ? { ...entry, mode: modes.get(entry.id)! } : entry)),
              )
          }
          this.sendNow.delete(id)
          break
        } finally {
          sending.forEach((message) => this.sendingMessages.delete(message.id))
        }
        const sent = new Set(sending.map((message) => message.id))
        this.updateQueue(
          id,
          this.host.queued(id).filter((entry) => !sent.has(entry.id)),
        )
        this.host.record(id, {
          ...userEvent(combined.text, combined.attachments, batch[0]!.from, batch[0]!.id),
          ...(batch.length > 1 ? { mergedIds: batch.slice(1).map((message) => message.id) } : {}),
          steered: true,
        })
        this.recordUpdates(id, updates)
        if (chosen && this.sendNow.get(id)?.delete(chosen.id) && !this.sendNow.get(id)!.size) this.sendNow.delete(id)
      }
    } finally {
      this.steering.delete(id)
      this.steeringPass.delete(id)
      const state = this.host.shutdown() ? null : this.host.get(id).state
      if (state === 'idle')
        queueMicrotask(() => {
          void this.dispatchQueued(id)
        })
      // A failed or stopped chat that is waiting on the workspace queue (e.g. a late answer) was refused while this flag was held.
      else if (state && !WRITING_STATES.includes(state) && this.workspaceQueue.has(id)) this.wakeWorkspaceQueue()
    }
    return ended
  }

  /** Whether a pause holds every message here, the person's own among them until they write there again. */
  private holdsAll(id: string): boolean {
    return !!this.host.pauseHeld?.(id) && !this.host.pauseAnswers?.(id)
  }

  /** A paused project takes only what the person wrote themselves. */
  private passesPause(id: string, message: QueuedMessage): boolean {
    return isPersons(message) || !this.host.pauseHeld?.(id)
  }

  /** A wait that ends. Its chat may have been deleted meanwhile, which leaves nothing queued and no session to read, or
   * the host closed with its database. */
  private dispatchLater(id: string): void {
    if (!this.host.shutdown() && this.host.queued(id).length) void this.dispatchQueued(id)
  }

  async dispatchQueued(id: string, resumeStopped = false, folderSettled = false): Promise<void> {
    // Wakes come late: from timers, freed room and settled work. Its thread may have been deleted meanwhile.
    if (this.host.shutdown() || !this.host.has(id)) return
    // A thread stays idle while its next turn starts (limits are checked and its files read first), so its state alone would let a second
    // message out into the same turn.
    if (this.startingSends.has(id)) {
      this.wokenWhileStarting.set(id, resumeStopped || !!this.wokenWhileStarting.get(id))
      return
    }
    // Held by a paused project: the queue stays as it is until Resume.
    if (this.holdsAll(id)) return
    const state = this.host.get(id).state
    if (this.host.providerWait(id)) {
      this.host.scheduleProvider(id)
      return
    }
    if (
      this.host.shutdown() ||
      this.host.queuePaused(id) ||
      this.steering.has(id) ||
      this.host.transitioning.has(id) ||
      (state !== 'idle' && (!resumeStopped || WRITING_STATES.includes(state)))
    )
      return
    // A folder chosen during the turn comes first, so what was queued behind it already runs there.
    const folder = folderSettled ? null : this.host.folderDue?.(id)
    if (folder) {
      await folder
      return this.dispatchQueued(id, resumeStopped, true)
    }
    // An earlier version queued notes for one turn only; one still stored never starts a turn of its own.
    const stale = this.host
      .queued(id)
      .filter((message) => message.whileWorking && !this.sendingMessages.has(message.id))
    if (stale.length)
      this.updateQueue(
        id,
        this.host.queued(id).filter((message) => !stale.includes(message)),
      )
    const messages = this.host.queued(id).filter((message) => this.passesPause(id, message)),
      head = messages[0],
      ahead = messages.find((message) => !joins(message) && !message.waits)
    // Updates at the front go with the first message behind them; with none ready, they go together.
    // Steer all whose turn ended first: those messages start the next one, ahead of what waited before them.
    const together = messages.filter(
      (message) =>
        message.together &&
        message.mode === 'steer' &&
        !message.held &&
        !message.waits &&
        !this.sendingMessages.has(message.id),
    )
    const first =
      together[0] ??
      (head &&
      !head.held &&
      joins(head) &&
      ahead &&
      !ahead.held &&
      !this.sendingMessages.has(ahead.id) &&
      takesUpdates(ahead)
        ? ahead
        : head)
    // Order holds: a message the person is editing keeps everything after it waiting too.
    if (!first || first.held || this.sendingMessages.has(first.id)) return
    if (this.workspaceBusy(this.host.get(id).covers)) {
      this.workspaceQueue.add(id)
      return
    }
    // Something Ramu noticed on its own never reopens a thread marked done (it was queued before the mark): it waits in
    // the paused queue for the person.
    if (this.host.threadDone(id) && first.from && messageSource(false, first.from, false) === 'watch') {
      this.workspaceQueue.delete(id)
      this.pauseQueue(id)
      return
    }
    this.workspaceQueue.delete(id)
    if ((first.from?.kind === 'thread-message' || this.host.stopMark(id)?.room) && !this.hasRoom(id)) return
    // Like Codex and Claude Code, each queued message gets its own turn; the rest wait for that turn to finish.
    this.startingSends.add(id)
    let removed = false
    let group = [first]
    let before = this.host.queued(id)
    try {
      if (await this.host.feedbackStale?.(first)) {
        this.dropQueued(id, [first.id])
        return
      }
      // Validate before removing so a BranchWait does not churn the queue log every recheck interval.
      const switchFrom = first.checkout ? await this.validateCheckout(id, first) : undefined
      if (first === together[0] && switchFrom === undefined) {
        group = await this.startTogether(id, together)
        // Edited or removed just now; the others still go.
        if (!group.some((message) => message.id === first.id)) return void this.wokenWhileStarting.set(id, true)
      }
      const current = this.host.queued(id)
      if (!current.some((message) => message.id === first.id)) return
      before = current
      const going = new Set(group.map((message) => message.id))
      this.updateQueue(
        id,
        current.filter((message) => !going.has(message.id)),
      )
      removed = true
      if (group.length > 1) await this.sendGroup(id, group)
      else await this.sendQueued(id, first, switchFrom)
      this.refusedSizes.delete(id)
    } catch (error) {
      if (error instanceof BranchWait) {
        // Waiting for a branch is not a failure: what has to wait goes behind everything that can go now.
        await this.markWaits(id)
        const current = this.host.queued(id)
        const free = current.filter((message) => !message.waits)
        if (free.length && free.length < current.length) {
          this.updateQueue(id, [...free, ...current.filter((message) => message.waits)])
          this.wokenWhileStarting.set(id, !!this.wokenWhileStarting.get(id))
        }
        this.recheckBranch(id)
        return
      }
      if (error instanceof MessageTooLarge && group.length > 1) {
        // Too much for one message: they go one by one, the first starting the turn and the others joining it.
        const apart = group.map(({ together: _together, ...message }) => message)
        this.putBack(id, apart, before, this.host.queuePaused(id))
        this.wokenWhileStarting.set(id, true)
        return
      }
      if (error instanceof MessageTooLarge) {
        const refused = (this.refusedSizes.get(id) ?? new Set<string>()).add(first.id)
        const current = this.host.queued(id)
        const heldAt = current.findIndex((message) => message.held)
        const next = current
          .slice(0, heldAt < 0 ? current.length : heldAt)
          .filter((message) => !refused.has(message.id) && !message.waits && !joins(message))
        const goOn = next.length > 0 && !this.host.queuePaused(id)
        const ahead = goOn ? next : []
        // Those refused before it came before it, and stay so.
        const earlier = current.filter((message) => refused.has(message.id))
        const rest = current.filter((message) => !ahead.includes(message) && !earlier.includes(message))
        this.updateQueue(id, [...ahead, ...earlier, first, ...rest], !goOn)
        if (goOn) {
          // It never holds up what was sent after it: the next one that fits starts a session, which then takes this one.
          this.refusedSizes.set(id, refused)
          this.wokenWhileStarting.set(id, true)
        } else {
          this.refusedSizes.delete(id)
          this.failTooLarge(id, error)
        }
        return
      }
      this.refusedSizes.delete(id)
      if (removed && group.length > 1)
        this.putBack(id, group, before, this.host.queuePaused(id) || group.some(({ checkout }) => checkout))
      else if (removed)
        this.updateQueue(
          id,
          [first, ...this.host.queued(id)],
          first.reviewId || (first.checkout && !first.joins) ? true : this.host.queuePaused(id),
        )
      else if (first.reviewId || (first.checkout && !first.joins)) this.pauseQueue(id)
      this.host.record(id, { kind: 'error', message: `Queued message was not sent: ${String(error)}` })
    } finally {
      this.startingSends.delete(id)
      this.wakeAfterStart(id)
    }
  }

  /** Which of the messages steered with Steer all can start a turn together, in order. */
  private async startTogether(id: string, chosen: QueuedMessage[]): Promise<QueuedMessage[]> {
    const ready = new Set<string>()
    for (const message of chosen) {
      // Feedback the agent has to switch branches for goes out by itself.
      const here =
        !message.checkout ||
        (await this.validateCheckout(id, message).then(
          (on) => !on,
          () => false,
        ))
      if (here) ready.add(message.id)
    }
    // Checked again: one may have been edited or removed meanwhile.
    return goesTogether(this.host.queued(id).filter((message) => ready.has(message.id) && !message.held))
  }

  /**
   * Whether another agent's message may wake this resting thread now. It hands the thread new work, like starting one,
   * so it waits for room; a message of the person's queued with it takes it along at once.
   */
  private hasRoom(id: string): boolean {
    if (this.host.queued(id).some((message) => !message.from)) return true
    return this.host.admitStart(
      this.host.get(id).taskId,
      this.roomWake(id),
      () => {
        try {
          return (
            !WRITING_STATES.includes(this.host.get(id).state) &&
            !this.host.queuePaused(id) &&
            this.host
              .queued(id)
              .some((message) => message.from?.kind === 'thread-message' || !!this.host.stopMark(id)?.room)
          )
        } catch {
          // Its chat was deleted.
          return false
        }
      },
      'delegated',
    )
  }

  private readonly roomWakes = new Map<string, () => void>()

  /** One wake a session, so asking again while in line adds no callers. */
  private roomWake(id: string): () => void {
    const known = this.roomWakes.get(id)
    if (known) return known
    const wake = () => void this.dispatchQueued(id, true)
    this.roomWakes.set(id, wake)
    return wake
  }

  /** The line lives in memory: after a restart, messages that were waiting for room take their places again. */
  wakeWaitingMessages(ids: readonly string[]): void {
    for (const id of ids)
      // A stopped or failed thread keeps its queue for the person; a paused one is left alone by the dispatch itself.
      if (
        this.host.queued(id).length &&
        // One a thread resumed still waits its turn, though its state reads as stopped until it runs.
        (!['stopped', 'failed'].includes(this.host.get(id).state) || this.host.stopMark(id)?.resumed) &&
        !this.host.isRecoveryPending(id)
      )
        void this.dispatchQueued(id, true)
  }

  /** Runs the wake that arrived while a message was starting; a steer sent meanwhile joins the turn that started. */
  private wakeAfterStart(id: string): void {
    const resumeStopped = this.wokenWhileStarting.get(id)
    if (resumeStopped === undefined) return
    this.wokenWhileStarting.delete(id)
    if (this.host.shutdown()) return
    void this.dispatchSteering(id)
    queueMicrotask(() => {
      void this.dispatchQueued(id, resumeStopped)
    })
  }

  private updatesFor(id: string, message: { id?: string; text: string }): QueuedMessage[] {
    // Reports wait for Resume while the project answers the person.
    if (!takesUpdates(message) || this.host.pauseHeld?.(id)) return []
    return this.host
      .queued(id)
      .filter((entry) => entry.id !== message.id && joins(entry) && !entry.held && !this.sendingMessages.has(entry.id))
  }

  /**
   * Records the updates that went along with a message. Several threads' reports are one entry, so the person reads
   * one card for the batch: the first report's origin carries the others, and its text is what the agent read.
   */
  private recordUpdates(id: string, updates: QueuedMessage[]): void {
    const { reports, rest } = splitReports(updates)
    if (reports.length > 1)
      this.host.record(id, {
        ...userEvent(reportsText(reports), [], reportsOrigin(reports), reports[0]!.id),
        steered: true,
        joined: true,
      })
    for (const update of reports.length > 1 ? rest : updates)
      this.host.record(id, { ...userEvent(update.text, [], update.from, update.id), steered: true, joined: true })
  }

  /** Records a message as it goes to the agent, with each update sent along as its own entry after it. */
  recordSent(id: string, sent: string, attachments: Attachment[], from?: MessageOrigin): void {
    const messageId = this.sentId(id, sent)
    this.sentIds.delete(id)
    const joining = this.joining.get(id)
    this.joining.delete(id)
    const joined = joining?.sent === sent ? joining : undefined
    const updates = joined?.updates ?? []
    const text = joined?.text ?? sent
    const { reports, rest } = splitReports(updates)
    // A report that went out with other reports behind it is one card with them.
    if (from?.kind === 'thread-report' && reports.length) {
      const all = [{ text, from, ...(joining?.brief ? { brief: joining.brief } : {}) }, ...reports]
      this.host.record(id, userEvent(reportsText(all), attachments, reportsOrigin(all), messageId))
      return this.recordUpdates(id, rest)
    }
    this.host.record(id, userEvent(text, joined?.group?.attachments ?? attachments, from, messageId))
    for (const other of joined?.group?.others ?? [])
      this.host.record(id, { ...userEvent(other.text, other.attachments ?? [], other.from, other.id), steered: true })
    this.recordUpdates(id, updates)
  }

  /** Sends a message taken off the queue with the updates waiting there; if it is not sent, they stay queued. */
  private async sendQueued(id: string, queued: QueuedMessage, switchFrom?: string): Promise<void> {
    const message =
      switchFrom && queued.checkout
        ? { ...queued, text: withSwitch(queued.text, switchFrom, queued.checkout.branch) }
        : queued
    const updates = this.updatesFor(id, message)
    const taken = new Set(updates.map((update) => update.id))
    const sent = withUpdates(message, updates)
    if (updates.length) {
      this.updateQueue(
        id,
        this.host.queued(id).filter((entry) => !taken.has(entry.id)),
      )
      this.joining.set(id, { sent, text: message.text, updates, ...(message.brief ? { brief: message.brief } : {}) })
    }
    try {
      await this.sendMessage(id, {
        text: sent,
        attachments: message.attachments ?? [],
        ...(message.reviewId ? { reviewId: message.reviewId } : {}),
        from: message.from,
        messageId: message.id,
      })
    } catch (error) {
      if (updates.length) {
        this.joining.delete(id)
        this.updateQueue(id, [...updates, ...this.host.queued(id)])
      }
      throw error
    }
  }

  /** Sends messages taken off the queue as one request, without the updates still waiting there. */
  private async sendGroup(id: string, messages: QueuedMessage[], switchFrom?: string): Promise<void> {
    const words = messages.filter((message) => !message.joins)
    const [first, ...others] = words.length ? words : messages.slice(0, 1)
    const updates = messages.filter((message) => message !== first && !others.includes(message))
    const text =
      switchFrom && first!.checkout ? withSwitch(first!.text, switchFrom, first!.checkout.branch) : first!.text
    const combined = combineQueued([{ ...first!, text }, ...others])
    const sent = withUpdates({ ...first!, text: combined.text }, updates)
    if (updates.length || others.length)
      this.joining.set(id, {
        sent,
        text,
        updates,
        ...(first!.brief ? { brief: first!.brief } : {}),
        ...(others.length ? { group: { attachments: first!.attachments ?? [], others } } : {}),
      })
    try {
      await this.sendMessage(id, {
        text: sent,
        attachments: combined.attachments,
        ...(combined.reviewId ? { reviewId: combined.reviewId } : {}),
        from: first!.from,
        messageId: first!.id,
      })
    } catch (error) {
      this.joining.delete(id)
      throw error
    }
  }

  /** A message no session could take waits first in the held queue, where it can be edited, and the thread says why. */
  private keepTooLarge(id: string, message: QueuedMessage, error: MessageTooLarge): void {
    this.updateQueue(id, [message, ...this.host.queued(id)], true)
    this.failTooLarge(id, error)
  }

  private failTooLarge(id: string, error: MessageTooLarge): void {
    this.host.fail(id, new Error(`${error.message} It waits in the queue.`))
  }

  private sendMessage(
    id: string,
    message: { text: string; attachments?: Attachment[]; reviewId?: string; from?: MessageOrigin; messageId: string },
  ): Promise<void> {
    this.nameSent(id, message.text, message.messageId)
    // A person's `/goal` is handled when they submit it, so a queued or steered message is never a goal command.
    return this.host.send(
      id,
      message.text,
      message.attachments,
      message.reviewId,
      true,
      undefined,
      false,
      message.from,
      false,
    )
  }

  /**
   * Threads in one checkout work side by side; each turn's changes are told apart by who wrote them. A message waits
   * only while an undo, commit or branch switch rewrites that checkout's files.
   */
  workspaceBusy(covers: string[]): boolean {
    return covers.some((cwd) => this.workspaceReservations.has(cwd))
  }

  wakeWorkspaceQueue(): void {
    if (this.host.shutdown()) return
    if (this.wakingWorkspace) {
      this.wakeAgain = true
      return
    }
    this.wakingWorkspace = true
    queueMicrotask(() => {
      void (async () => {
        try {
          for (const id of this.workspaceQueue) {
            if (this.host.queuePaused(id) || !this.host.queued(id).length) {
              this.workspaceQueue.delete(id)
              continue
            }
            if (!this.workspaceBusy(this.host.get(id).covers)) await this.dispatchQueued(id, true)
          }
        } finally {
          this.wakingWorkspace = false
          if (this.wakeAgain) {
            this.wakeAgain = false
            this.wakeWorkspaceQueue()
          }
        }
      })().catch(() => {})
    })
  }

  goalCommand(
    id: string,
    text: string,
    attachments: Attachment[] = [],
    reviewId?: string,
    messageId: string = randomUUID(),
  ): boolean {
    const match = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.split('\n\n<ramu-context>')[0]!.trim())
    if (!match) return false
    const arg = match[1]?.trim()
    // A chat takes no goal: its agent reads the words as a message, and starts a thread with that goal.
    if (!this.host.get(id).parentId && !this.host.offersGoals(id)) return false
    if (attachments.length && (!arg || ['pause', 'resume', 'clear'].includes(arg)))
      throw new Error('Goal controls cannot include attachments.')
    if (!arg) {
      this.host.getGoal(id)
      return true
    }
    // Earlier releases took `/goal verify: <command>` on its own; it is accepted and ignored, never a new objective.
    if (/^verify:/i.test(arg)) return true
    if (arg === 'pause' || arg === 'resume' || arg === 'clear') this.host.controlGoal(id, arg)
    else {
      this.host.setGoal(id, arg, true)
      this.updateQueue(
        id,
        [
          ...this.host.queued(id),
          {
            id: messageId,
            text: text.replace(/^\s*\/goal\s+/, 'Work toward this Ramu goal: '),
            mode: 'queue',
            ...(attachments.length ? { attachments } : {}),
            ...(reviewId ? { reviewId } : {}),
          },
        ],
        false,
      )
      this.workspaceQueue.add(id)
      this.wakeWorkspaceQueue()
    }
    return true
  }
}
