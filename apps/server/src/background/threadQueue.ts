import { z } from 'zod'
import { oneLine } from '@ramu/shared/chat/queueActions'
import { clipText } from '@ramu/shared/text'
import type { AgentSessionInfo, MessageOrigin, PausedMessages, QueuedMessage } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import { WRITING_STATES } from '../agent/constants'
import type { QueuedOutcome } from '../agent/messageDispatcher'

export const QUEUE_DESCRIPTION = `See and act on your messages already waiting in another thread, one thread_message may reach. When the person changes their mind, edit or take back the waiting message instead of sending a correction. list shows each of yours: id, its text shortened, mode and why it waits; of the messages the person, Ramu or other threads sent, only how many (others). steer puts them into the running turn once the running tool calls end; send does not wait for those, and where the agent there cannot take a message mid-turn it stops the running turn first, so use it only when waiting would waste or harm the work. Without ids, steer and send act on all of your own messages, in order, each still a message of its own. edit replaces the text of one of yours (any approval passed on with it included) and remove takes yours back, while they wait. everyone true lets steer and send also act on messages that are not yours: only when the person asked for that in this conversation, in the turn that answers them. Messages of the person or of others are never shown, edited or removed, and one of yours the person edited is theirs. Nothing here resumes a thread the person stopped or paused, or passes a usage limit, room or a branch wait: those messages stay, and the reply says why. The reply says what happened to each: steered, steering (goes in when the tool call ends, or starts the next turn), sent, waiting, or taken (already read or removed). Do not send a message again because it still waits.`

const ids = z.array(z.string().min(1).max(200)).min(1).max(200)

/** What an agent, or a paired host for one, asks of the messages waiting in a thread. */
export const queueRequest = z.object({
  action: z.enum(['list', 'steer', 'send', 'edit', 'remove']).default('list'),
  ids: ids.optional().describe('From list. Without them steer and send take all of your own.'),
  text: z.string().min(1).max(20_000).optional().describe('The new text, for edit.'),
  everyone: z
    .boolean()
    .optional()
    .describe('Also messages that are not yours; only when the person asked for it here.'),
})
export type QueueRequest = z.infer<typeof queueRequest>

const row = z.object({
  id: z.string().max(200),
  from: z.string().max(300).optional(),
  sentAt: z.string().max(40).optional(),
  text: z.string().max(1000).optional(),
  mode: z.enum(['queue', 'steer']).optional(),
  result: z.enum(['steered', 'steering', 'sent', 'waiting', 'taken', 'edited', 'removed']).optional(),
  why: z.string().max(1000).optional(),
})
/** What a thread's host answers; a paired host's is checked against it. */
export const queueAnswer = z.object({
  title: z.string().max(500).optional(),
  state: z.string().max(40).optional(),
  messages: z.array(row).max(1000),
  /** How many wait there that are not the caller's. */
  others: z.number().int().nonnegative().optional(),
  turnStopped: z.boolean().optional(),
  note: z.string().max(1000).optional(),
})
export type QueueAnswer = z.infer<typeof queueAnswer>
type Row = z.infer<typeof row>

/** A message that waits outside the queue: for another thread to be delivered, or with a brief not started yet. */
export interface AsideMessage {
  id: string
  text: string
  from?: MessageOrigin
  sentAt?: number
  mode: 'queue' | 'steer'
  why: string
  /** Changes it where it is kept, or takes it out with null. */
  change(text: string | null): void
}

export interface QueueTarget {
  title: string
  /** The thread's agent; none while it has not started. */
  session?: AgentSessionInfo
  aside: AsideMessage[]
  /** Why the thread waits for room, while it does. */
  room: string | null
}

/** Who asks: which messages are theirs, and what the server checks before anything is sent. */
export interface QueueCaller {
  taskId?: string
  title: string
  mine(from: MessageOrigin | undefined): boolean
  /** Throws unless the person asked for messages that are not the caller's. */
  personAsked(): void
  /** Counts a send for the loop guard, or throws. */
  count(key: string): void
}

/** Why a thread's messages are held, as an agent reads it. */
export const PAUSE_REASONS: Record<PausedMessages['why'], string> = {
  stopped: 'the person stopped it',
  done: 'it is marked done',
  held: 'a message could not be sent',
}

/**
 * The message with its sender's new words. What frames them for the receiving agent stays: who sent it, and whether it
 * adds to that thread's brief.
 */
export function rewritten(message: { text: string; from?: MessageOrigin }, text: string) {
  const { from } = message
  if (from?.kind !== 'thread-message') throw new Error('Only a message a thread sent can be edited this way.')
  const old = from.detail ?? ''
  const at = old ? message.text.indexOf(old) : -1
  // A long message keeps only its start in `detail`, so its frame is found by what surrounds the words.
  const start = at >= 0 ? at : message.text.indexOf('\n\n') + 2
  const end = at >= 0 ? at + old.length : Math.max(start, message.text.lastIndexOf('\n\n'))
  return {
    text: `${message.text.slice(0, start)}${text}${message.text.slice(end)}`,
    from: { ...from, detail: clipText(text, 4000) },
  }
}

type Waiting = QueuedMessage | AsideMessage

/** What waits for a thread's agent, in the order it goes. */
export const waitingIn = (agents: AgentService, { session, aside }: QueueTarget): Waiting[] => [
  ...(session ? agents.queued(session.id).filter((message) => !message.sending) : []),
  ...aside,
]

/** Whether an agent sent it and it is still that agent's: what the person has rewritten is theirs. */
export const sentBy = (message: Waiting, mine: QueueCaller['mine']) =>
  mine(message.from) && !('personEdited' in message && message.personEdited)

export const waitsBecause = (agents: AgentService, { session, room }: QueueTarget, message: Waiting) =>
  'why' in message ? message.why : whyWaiting(agents, session!, message, room)

/** One of the caller's own messages, with its words. Never for a message someone else sent. */
export const ownRow = (message: Waiting, chars = 200) => {
  const text = message.from?.kind === 'thread-message' ? (message.from.detail ?? message.text) : message.text
  return {
    id: message.id,
    ...(message.sentAt ? { sentAt: new Date(message.sentAt).toISOString() } : {}),
    text: chars > 200 ? clipText(text, chars) : clipText(oneLine(text), chars),
  }
}

/** Lists, steers, sends, edits or takes back messages waiting in a thread, within what `caller` may touch. */
export async function actOnQueue(
  agents: AgentService,
  target: QueueTarget,
  request: QueueRequest,
  caller: QueueCaller,
): Promise<QueueAnswer> {
  const { action, everyone } = request
  const { session, aside } = target
  const known = new Map<string, Waiting>(waitingIn(agents, target).map((entry) => [entry.id, entry]))
  const own = (message: Waiting) => sentBy(message, caller.mine)
  // Words are only ever given back to whoever wrote them.
  const shown = (message: Waiting): Row => ({
    id: message.id,
    from: own(message) ? 'you' : sender(message.from),
    ...(own(message) ? ownRow(message) : {}),
    mode: message.mode ?? 'queue',
  })
  const why = (message: Waiting) => waitsBecause(agents, target, message)
  const answer = (messages: Row[], rest: Partial<QueueAnswer> = {}): QueueAnswer => ({
    title: target.title,
    state: session
      ? !WRITING_STATES.includes(agents.get(session.id).state) && agents.pausedMessages(session.id)
        ? 'paused'
        : agents.get(session.id).state
      : 'not started',
    messages,
    ...rest,
  })

  if (action === 'list') {
    const listed = [...known.values()].filter(own).map((message) => ({ ...shown(message), why: why(message) }))
    const others = known.size - listed.length
    return answer(listed, {
      ...(others ? { others } : {}),
      ...(listed.length
        ? {}
        : { note: others ? 'None of the messages waiting there is yours.' : 'No messages wait there.' }),
    })
  }

  const named = request.ids ? [...new Set(request.ids)] : undefined
  const others = (named ?? []).filter((id) => known.has(id) && !own(known.get(id)!))
  const gone = (id: string): Row => ({
    id,
    result: 'taken',
    why: 'It was already read by the agent there, or removed.',
  })

  if (action === 'edit' || action === 'remove') {
    if (!named) throw new Error(`Name the ids to ${action}; action list shows them.`)
    if (others.length)
      throw new Error(
        `Nothing was changed: ${others.join(', ')} is not yours. Only the thread that sent a message edits it or takes it back, and one the person edited is theirs.`,
      )
    if (action === 'edit' && (named.length > 1 || !request.text?.trim()))
      throw new Error('edit takes one id and its new text.')
    const by = { ...(caller.taskId ? { taskId: caller.taskId } : {}), title: caller.title }
    return answer(
      named.map((id): Row => {
        const message = known.get(id)
        if (!message) return gone(id)
        if ('held' in message && message.held)
          return { ...shown(message), result: 'waiting', why: 'Not changed: the person is editing it.' }
        const text = action === 'edit' ? request.text! : null
        try {
          if ('change' in message) message.change(text)
          else if (text === null) agents.removeQueued(session!.id, id, by)
          else agents.rewriteQueued(session!.id, id, rewritten(message, text), by)
        } catch (error) {
          return { ...shown(message), result: 'waiting', why: `Not changed: ${(error as Error).message}` }
        }
        return text === null
          ? { ...shown(message), result: 'removed' }
          : { ...shown(message), text: clipText(oneLine(text), 200), result: 'edited', why: why(message) }
      }),
    )
  }

  if (everyone) caller.personAsked()
  else if (others.length)
    throw new Error(
      `Nothing was sent: ${others.join(', ')} is not yours. Pass everyone true only when the person asked you in this conversation to send messages that are not yours.`,
    )
  const chosen = named ?? [...known.values()].filter((entry) => everyone || own(entry)).map(({ id }) => id)
  if (!chosen.some((id) => known.has(id)))
    return answer(chosen.map(gone), {
      note: chosen.length ? 'Nothing was left to send.' : `No messages${everyone ? '' : ' of yours'} wait there.`,
    })
  caller.count(`${action} ${[...chosen].sort().join(' ')}`)
  const sent = session
    ? await agents.sendForAgent(session.id, chosen, action === 'send' ? 'now' : 'steer', {
        ...(caller.taskId ? { taskId: caller.taskId } : {}),
        title: caller.title,
        named: chosen.some((id) => known.has(id) && !own(known.get(id)!)),
      })
    : null
  const asideIds = new Set(aside.map(({ id }) => id))
  // In the order they wait, which is the order they went.
  const order = [...known.keys()]
  const rows = [...chosen]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((id): Row => {
      const message = known.get(id)
      const result: QueuedOutcome = asideIds.has(id) ? 'waiting' : (sent?.outcomes.get(id) ?? 'taken')
      if (!message || result === 'taken') return { ...(message ? shown(message) : {}), ...gone(id) }
      return {
        ...shown(message),
        result,
        ...(result === 'waiting'
          ? { why: [asideIds.has(id) ? '' : sent?.refused, why(message)].filter(Boolean).join(' ') }
          : {}),
      }
    })
  return answer(rows, sent?.stopped ? { turnStopped: true, note: 'The running turn was stopped to send them.' } : {})
}

function sender(from: MessageOrigin | undefined): string {
  if (!from) return 'the person'
  if (from.kind === 'ramu') return 'Ramu'
  if (from.kind === 'channel-message') return from.owner ? 'the person' : clipText(from.sender, 200)
  return clipText(`thread "${from.title}"`, 200)
}

/** Why a queued message has not reached the agent yet, as another agent reads it. */
export function whyWaiting(
  agents: AgentService,
  { id }: AgentSessionInfo,
  message: QueuedMessage,
  room: string | null,
): string {
  const { state } = agents.get(id)
  if (message.held) return 'The person is editing it.'
  const paused = agents.pausedMessages(id)
  if (paused)
    return `The messages there are paused because ${PAUSE_REASONS[paused.why]}; only the person, or an agent they ask, resumes them.`
  if (agents.heldFromAgents(id)) return 'The person stopped or paused that thread; it goes on when they resume it.'
  if (message.checkout)
    return `Ramu sends it once the checkout is on branch ${message.waits?.branch ?? message.checkout.branch}.`
  if (agents.providerWait(id)) return 'The agent there is at its usage limit; it goes when the limit resets.'
  if (room) return `It waits for room ${room}.`
  if (state === 'needs-input') return 'The turn there waits for the person’s answer.'
  if (!WRITING_STATES.includes(state)) return 'It starts the next turn there.'
  return message.mode === 'steer'
    ? 'It goes into the running turn when the current tool call ends, or starts the next one.'
    : 'It waits for the running turn to end.'
}
