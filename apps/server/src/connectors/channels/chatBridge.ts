import {
  DEFAULT_AGENT_SETTINGS,
  NO_PROJECT,
  type ActionPlace,
  type AgentQuestion,
  type AgentEvent,
  type AgentSessionInfo,
  type Attachment,
  type MessageOrigin,
} from '@ramu/shared/types'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { latestSurfaces, type InlineSurface, type InlineUiActionEvent } from '@ramu/shared/chat/inlineUi'
import type { AgentService } from '../../agent'
import type { Db } from '../../db'
import type { Workspace } from '../../workspace/workspace'
import { REUSE_CONTEXT_PERCENT } from '@ramu/shared/threadReuse'
import { markReadOnly } from '../../agent/readOnlyThreads'
import { isQuietReply } from '@ramu/shared/chat/quietReply'
import { questionKey } from '@ramu/shared/chat/questions'
import { readInputSummaries } from '../../agent/inputSummaries'
import {
  conversationThread,
  markChannelThread,
  keepThread,
  markConversationThread,
  openConversationThreads,
  releaseConversationThreads,
  type ConversationPlace,
} from '../../workspace/channelThreads'
import type { ThreadClear } from '../../background/threadClear'
import { threadOutcome, type ThreadOutcome } from '../../background/threadOutcome'

type Invoke = (method: string, args: unknown[]) => Promise<unknown>

/** A conversation in a chat app as the owner's messages reach it: where it is, its channel, and a title for its thread. */
export interface Conversation {
  place: ConversationPlace
  channel: { id: string; name: string }
  title: string
  /** The owner's direct messages with the app, whose thread is kept while the app is linked. */
  kept: boolean
}

/** The most answers offered as buttons; every app takes this many in a row. */
const BUTTONS = 5
/** A question left open longer than this is no news for a chat app any more. */
const QUESTION_NEWS = 24 * 60 * 60_000

const BUSY = ['starting', 'running', 'needs-input']

/** A conversation's own thread as it stands: how far its transcript goes and whether it waits on the person. */
export interface ConversationThread {
  taskId: string
  sessionId: string
  place: ConversationPlace
  /** The seq of its latest event. */
  revision: number
  waiting: boolean
}

/** One turn a thread finished, whatever started it. */
export interface FinishedTurn {
  /** The seq of the event that ended it. */
  seq: number
  at: number
  failed: boolean
  /** Someone stopped it. */
  interrupted: boolean
  /** The last thing the agent said in it. */
  reply: string | null
  /** It ended with only `(quiet)`: a report that needs nothing from the person, so nothing is sent. */
  quiet: boolean
  /** Inline cards it showed or changed, at their newest version. */
  surfaces: InlineSurface[]
  /** The messages it read, and what each chat app sender wrote in them. */
  messages: { seq: number; from?: MessageOrigin['kind']; details: string[] }[]
}

/** What a channel needs from the rest of the host: conversation threads, read-only threads, costs and Needs you. */
export interface ChannelHost {
  /**
   * Sends the owner's message to the conversation's own thread, made the first time; its answer is that thread's latest
   * reply after `after`.
   */
  toConversation(
    text: string,
    origin: MessageOrigin,
    conversation: Conversation,
    /** Files the message came with, already kept as attachments. */
    attachments?: Attachment[],
  ): Promise<{ sessionId: string; after: number }>
  /** The conversation's own thread, made with no project the first time. */
  conversationThread(conversation: Conversation): Promise<string>
  /** The owner's `/clear`: the conversation's thread starts over, as `/clear` in the app does; false with nothing to clear. */
  clearConversation(place: ConversationPlace): Promise<boolean>
  /** A chat app was unlinked: its conversations' threads become ordinary threads the person can archive or delete. */
  releaseConversations(channelId: string): void
  /**
   * Starts a read-only thread with no project, as a Can ask sender's request runs, listed under its channel in Work.
   * Throws `CannotAnswerOthers` when no agent here can be held to what such a sender may reach.
   */
  readOnlyThread(
    title: string,
    brief: string,
    channel: { id: string; name: string },
    /** The sender, so the request shows as theirs and not as the person's. */
    origin: MessageOrigin,
    attachments?: Attachment[],
  ): Promise<{ taskId: string; sessionId: string }>
  /** Sends a message on to a thread already working, such as an edit of its request; its answer comes after `after`. */
  toThread(sessionId: string, text: string, origin: MessageOrigin): Promise<{ after: number }>
  /** Takes back a channel message still waiting in a thread's queue, found by what the sender wrote; false once sent. */
  withdraw(sessionId: string, detail: string): boolean
  /** Stops a thread's turn, as **Stop** in the app does. */
  stop(sessionId: string): Promise<void>
  /** Every conversation's own thread, so a reply reaches its app whatever started the turn. */
  conversationThreads(): ConversationThread[]
  /** The turns the thread finished after `after`, oldest first. */
  turns(sessionId: string, after: number): FinishedTurn[]
  /**
   * Whether the message reached the thread and how its turn came out, with its latest reply since then and the inline
   * cards it showed.
   */
  progress(
    sessionId: string,
    after: number,
  ): {
    delivered: boolean
    status: ThreadOutcome
    /** An agent is at work on a turn now, so a reply is coming: what "typing…" in a chat app shows. */
    working?: boolean
    reply: string | null
    /** The turn ended with only `(quiet)`: a report that needs nothing from the person, so nothing is sent. */
    quiet?: boolean
    /** Inline cards the turn showed or changed, at their newest version. */
    surfaces?: InlineSurface[]
  }
  /**
   * What the agent wrote first in the turn that read a message, once the turn has gone on to use a tool after it, so it
   * is not the answer. Null while that is not known, once the turn ended, and for a message that joined the turn after
   * its first words. `detail` is what the sender wrote, as `turns` gives it.
   */
  firstLine(sessionId: string, after: number, detail?: string): { seq: number; text: string } | null
  /** The question a thread waits on that a chat app can answer: one question, or a `request_action` with Done or I can't. */
  actionRequest?(sessionId: string): ChannelActionRequest | null
  /** Answers that question as the app's Done or I can't does. */
  answerAction?(sessionId: string, requestId: string, answers: Record<string, string>): void
  /** A button or row the owner pressed on an inline card in a chat app, sent to the thread as a press in the app is. */
  pressCard(sessionId: string, action: InlineUiActionEvent): Promise<{ after: number }>
  /** What those threads used since `since`, in US dollars at API prices. */
  spentUsd(sessionIds: string[], since: number): number
  /** Puts an item in Needs you, on the thread it is about. */
  needsOwner(item: { id: string; taskId: string; title: string; body: string }): void
  resolved(id: string): void
  /** A thread's title, for a notice about it in the owner's direct messages. */
  threadTitle?(taskId: string): string | null
}

/** No agent on this host can answer a Can ask sender: only a provider that keeps their limit may (`askerLimit.ts`). */
export class CannotAnswerOthers extends Error {}

/** What a thread asks the person, with the one-tap answers it takes. */
export interface ChannelActionRequest {
  requestId: string
  task: string
  key: string
  /** Where a thing to do outside the chat app is done; a plain question has none and takes words too. */
  open?: ActionPlace
  options: string[]
}

/** What each chat app sender wrote in a message, which can carry several sent together. */
function channelDetails(from: MessageOrigin | undefined): string[] {
  const origins = from ? [from, ...('also' in from ? (from.also ?? []) : [])] : []
  return origins.flatMap((origin) => (origin.kind === 'channel-message' ? [origin.detail] : []))
}

/** The host side of channels, through the same services a person's messages and threads use. */
export class ChatBridge implements ChannelHost {
  /** Conversation threads being made, so two first messages at once share one thread. */
  private readonly making = new Map<string, Promise<string>>()

  constructor(
    private readonly db: Db,
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly invoke: Invoke,
    private readonly notices: { raise(notice: NeedsYouNotice): void; dismiss(id: string): void },
    private readonly meter: (sessions: string[], since: number) => number,
    private readonly clearing: Pick<ThreadClear, 'clear'>,
  ) {}

  async clearConversation(place: ConversationPlace): Promise<boolean> {
    const taskId = conversationThread(this.db, place)
    if (!taskId) return false
    return (await this.clearing.clear(taskId)).cleared
  }

  releaseConversations(channelId: string): void {
    releaseConversationThreads(this.db, channelId)
  }

  async toConversation(
    text: string,
    origin: MessageOrigin,
    conversation: Conversation,
    attachments: Attachment[] = [],
  ) {
    const taskId = await this.conversationThread(conversation)
    this.workspace.setDone(taskId, false)
    const session = this.agents
      .list(taskId)
      .filter((entry) => !entry.parentId)
      .at(-1)
    if (!session) {
      // Opened by the message it carries, so the first one keeps who wrote it like every later one.
      const started = (await this.invoke('agent.start', [
        taskId,
        text,
        undefined,
        attachments.map((file) => file.id),
        undefined,
        origin,
      ])) as AgentSessionInfo
      return { sessionId: started.id, after: 0 }
    }
    await this.rollIfDue(session.id)
    const after = this.revision(session.id)
    // The owner's own request: it may start a turn like a message typed in the app, but keeps where it came from.
    await this.agents.submit(session.id, text, 'queue', attachments, undefined, true, origin)
    return { sessionId: session.id, after }
  }

  /** The conversation's thread, made with no project the first time and again once the person archived or deleted it. */
  conversationThread(conversation: Conversation): Promise<string> {
    const found = conversationThread(this.db, conversation.place)
    if (found && this.workspace.getTask(found).status !== 'archived') {
      if (conversation.kept) keepThread(this.db, found)
      return Promise.resolve(found)
    }
    const key = JSON.stringify(conversation.place)
    const making =
      this.making.get(key) ??
      (async () => {
        const task = await this.workspace.createTask({
          projectId: NO_PROJECT,
          title: conversation.title,
          mode: 'current',
        })
        // Named as a manual title, so automatic naming keeps the conversation's name on it.
        this.workspace.renameTask(task.id, conversation.title)
        markConversationThread(this.db, task.id, conversation.channel, conversation.place, conversation.kept)
        return task.id
      })().finally(() => this.making.delete(key))
    this.making.set(key, making)
    return making
  }

  /**
   * A conversation's thread lives as long as the conversation, so before a message its provider session starts afresh,
   * carrying the last few exchanges, when it began on an earlier day or its context is as full as a thread Ramu would no
   * longer reuse.
   */
  private async rollIfDue(sessionId: string, now = Date.now()): Promise<void> {
    const session = this.agents.get(sessionId)
    if (BUSY.includes(session.state)) return
    // Read by kind: the conversation's transcript is long, and reading it whole would hold up every message sent to it.
    if (!this.agents.userMessageSeqs(sessionId).length) return
    const fresh = this.agents
      .eventsOfKinds(sessionId, ['settings'])
      .findLast((e) => e.kind === 'settings' && e.handoffInfo?.cause === 'fresh')
    // A fresh session already waits for this message.
    if (fresh?.kind === 'settings' && fresh.handoffInfo?.toSeq === undefined) return
    const began = fresh?.at ?? session.createdAt
    const earlierDay = new Date(began).toDateString() !== new Date(now).toDateString()
    const full = (this.agents.context(sessionId)?.percent ?? 0) >= REUSE_CONTEXT_PERCENT
    if (earlierDay || full) await this.agents.startFresh(sessionId)
  }

  async readOnlyThread(
    title: string,
    brief: string,
    channel: { id: string; name: string },
    origin: MessageOrigin,
    attachments: Attachment[] = [],
  ) {
    // The provider is named here and nothing falls back past those that keep the limit (see FallbackRouter).
    try {
      await this.agents.validateSettings(DEFAULT_AGENT_SETTINGS)
    } catch (error) {
      throw new CannotAnswerOthers(error instanceof Error ? error.message : String(error))
    }
    const task = await this.workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    markReadOnly(this.db, task.id)
    markChannelThread(this.db, task.id, channel)
    const session = (await this.invoke('agent.start', [
      task.id,
      brief,
      DEFAULT_AGENT_SETTINGS,
      attachments.map((file) => file.id),
      undefined,
      origin,
    ])) as AgentSessionInfo
    return { taskId: task.id, sessionId: session.id }
  }

  async toThread(sessionId: string, text: string, origin: MessageOrigin) {
    const after = this.revision(sessionId)
    await this.agents.submit(sessionId, text, 'queue', [], undefined, false, origin)
    return { after }
  }

  withdraw(sessionId: string, detail: string): boolean {
    const waiting = this.agents
      .queued(sessionId)
      .find((message) => message.from?.kind === 'channel-message' && message.from.detail === detail)
    if (!waiting) return false
    try {
      this.agents.removeQueued(sessionId, waiting.id)
      return true
    } catch {
      // It was sent to the agent meanwhile.
      return false
    }
  }

  async stop(sessionId: string) {
    await this.invoke('agent.interrupt', [sessionId])
  }

  conversationThreads(): ConversationThread[] {
    return openConversationThreads(this.db).flatMap(({ taskId, place }) => {
      const session = this.agents
        .list(taskId)
        .filter((entry) => !entry.parentId)
        .at(-1)
      if (!session) return []
      const revision = this.revision(session.id)
      // A question the agent did not stop for waits just the same once its turn has ended.
      const waiting =
        session.state === 'needs-input' || (session.state !== 'restored' && this.asks(session.id, revision))
      return [{ taskId, sessionId: session.id, place, revision, waiting }]
    })
  }

  /** Whether each thread had a recent open question, by how far its transcript went when it was read. */
  private readonly asking = new Map<string, { revision: number; asks: boolean }>()

  private asks(sessionId: string, revision: number): boolean {
    const known = this.asking.get(sessionId)
    if (known?.revision === revision) return known.asks
    const asks = this.agents
      .openQuestions(sessionId)
      .some((question) => Date.now() - (question.at ?? 0) < QUESTION_NEWS)
    this.asking.set(sessionId, { revision, asks })
    return asks
  }

  turns(sessionId: string, after: number): FinishedTurn[] {
    const rows = this.db
      .prepare(
        "SELECT seq, event FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') IN ('user', 'text', 'inline-ui', 'result') AND json_extract(event, '$.agentId') IS NULL ORDER BY seq",
      )
      .all(sessionId, after) as { seq: number; event: string }[]
    const turns: FinishedTurn[] = []
    let reply: string | null = null
    let shown: AgentEvent[] = []
    let messages: FinishedTurn['messages'] = []
    for (const row of rows) {
      const event = JSON.parse(row.event) as AgentEvent
      if (event.kind === 'text') reply = event.text.trim() || reply
      else if (event.kind === 'inline-ui') shown.push(event)
      else if (event.kind === 'user') {
        messages.push({
          seq: row.seq,
          ...(event.from ? { from: event.from.kind } : {}),
          details: channelDetails(event.from),
        })
      } else if (event.kind === 'result') {
        turns.push({
          seq: row.seq,
          at: event.at ?? 0,
          failed: event.isError,
          interrupted: !event.isError && event.text === 'interrupted',
          reply,
          quiet: !!event.quiet,
          surfaces: [...latestSurfaces(shown).values()].filter((surface) => !surface.deleted),
          messages,
        })
        reply = null
        shown = []
        messages = []
      }
    }
    return turns
  }

  firstLine(sessionId: string, after: number, detail?: string) {
    // Each step reads one row by kind, however long the transcript is; only the few messages since `after` are parsed.
    const rows = (kind: 'user' | 'text' | 'tool-use' | 'result', range: string, ...bounds: number[]) =>
      this.db
        .prepare(
          `SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = '${kind}' AND json_extract(event, '$.agentId') IS NULL AND ${range}`,
        )
        .all(sessionId, ...bounds) as { seq: number; event: string }[]
    const message = rows('user', 'seq > ? ORDER BY seq', after)
      .map((row) => ({ seq: row.seq, event: JSON.parse(row.event) as AgentEvent }))
      .find(
        ({ event }) =>
          event.kind === 'user' &&
          (detail === undefined ? event.from?.kind === 'channel-message' : channelDetails(event.from).includes(detail)),
      )
    if (message?.event.kind !== 'user') return null
    if (message.event.steered) {
      const began = rows('result', 'seq < ? ORDER BY seq DESC LIMIT 1', message.seq)[0]?.seq ?? 0
      if (rows('text', 'seq > ? AND seq < ? LIMIT 1', began, message.seq).length) return null
    }
    const [first] = rows(
      'text',
      "seq > ? AND trim(json_extract(event, '$.text')) <> '' ORDER BY seq LIMIT 1",
      message.seq,
    )
    if (!first || !rows('tool-use', 'seq > ? ORDER BY seq LIMIT 1', first.seq).length) return null
    const [ended] = rows('result', 'seq > ? ORDER BY seq DESC LIMIT 1', message.seq)
    if (ended) {
      const result = JSON.parse(ended.event) as AgentEvent
      // Only a turn cut short before it said anything is carried on by a later one.
      const cutShort = result.kind === 'result' && (result.isError || result.text === 'interrupted')
      if (ended.seq > first.seq || !cutShort) return null
    }
    const event = JSON.parse(first.event) as AgentEvent
    if (event.kind !== 'text' || isQuietReply(event.text)) return null
    return { seq: first.seq, text: event.text.trim() }
  }

  progress(sessionId: string, after: number) {
    const delivered = Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'user' LIMIT 1",
        )
        .get(sessionId, after),
    )
    const row = this.db
      .prepare(
        "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'text' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId, after) as { text: string | null } | undefined
    const surfaces = [
      ...latestSurfaces(
        (
          this.db
            .prepare(
              "SELECT event FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'inline-ui' ORDER BY seq",
            )
            .all(sessionId, after) as { event: string }[]
        ).map((entry) => JSON.parse(entry.event) as AgentEvent),
      ).values(),
    ].filter((surface) => !surface.deleted)
    const quiet = this.db
      .prepare(
        "SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'result' AND json_extract(event, '$.quiet') = 1 LIMIT 1",
      )
      .get(sessionId, after)
    return {
      delivered,
      status: threadOutcome(this.db, this.agents, sessionId).status,
      // Narrower than a running status, which covers hours at a usage limit: an agent is at work on a turn now.
      working:
        ['starting', 'running'].includes(this.agents.get(sessionId).state) && !this.agents.providerWait(sessionId),
      reply: row?.text?.trim() || null,
      ...(quiet ? { quiet: true } : {}),
      ...(surfaces.length ? { surfaces } : {}),
    }
  }

  actionRequest(sessionId: string): ChannelActionRequest | null {
    const summary = readInputSummaries(this.db, this.agents.get(sessionId).taskId).get(sessionId)
    const request = summary?.requests.find((entry) => entry.open && entry.choices)
    if (request?.open && request.choices)
      return {
        requestId: request.requestId,
        task: request.title,
        key: request.choices.key,
        open: request.open,
        options: request.choices.options,
      }
    // An approval comes first and is answered in the app, where the person sees all of it.
    const first = summary?.requests[0]
    if (first?.kind !== 'question' || first.source) return null
    let questions: AgentQuestion[]
    try {
      questions = this.agents.questionStatus(sessionId, first.requestId).request.questions
    } catch {
      // A request for a secret, which never goes through a chat app.
      return null
    }
    const question = questions[0]
    // A form of several questions is answered in the app.
    if (!question || questions.length > 1) return null
    const listed = question.options.some((option) => option.description) || question.options.length > BUTTONS
    return {
      requestId: first.requestId,
      task: [
        question.question.trim(),
        ...(listed
          ? [question.options.map((o) => `- ${o.label}${o.description ? `: ${o.description}` : ''}`).join('\n')]
          : []),
      ].join('\n\n'),
      key: questionKey(question),
      options: question.multiSelect || question.options.length > BUTTONS ? [] : question.options.map((o) => o.label),
    }
  }

  answerAction(sessionId: string, requestId: string, answers: Record<string, string>) {
    this.agents.replyQuestion(sessionId, requestId, answers)
  }

  async pressCard(sessionId: string, action: InlineUiActionEvent) {
    const after = this.revision(sessionId)
    this.workspace.setDone(this.agents.get(sessionId).taskId, false)
    await this.agents.inlineUiAction(sessionId, action)
    return { after }
  }

  spentUsd(sessionIds: string[], since: number) {
    return sessionIds.length ? this.meter(sessionIds, since) : 0
  }

  needsOwner(item: { id: string; taskId: string; title: string; body: string }) {
    const sessionId = this.agents.list(item.taskId).at(-1)?.id ?? ''
    this.notices.raise({
      id: item.id,
      taskId: item.taskId,
      sessionId,
      kind: 'input',
      title: item.title,
      body: item.body,
      at: Date.now(),
    })
  }

  resolved(id: string) {
    this.notices.dismiss(id)
  }

  threadTitle(taskId: string): string | null {
    try {
      return this.workspace.getTask(taskId).title
    } catch {
      return null
    }
  }

  private revision(sessionId: string): number {
    const row = this.db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(sessionId) as
      { seq: number | null } | undefined
    return row?.seq ?? 0
  }
}
