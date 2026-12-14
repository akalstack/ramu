// One turn of a Ramu thread, followed from outside: `ramu -p`, `ramu mcp serve` and `ramu acp` all start or continue a
// thread here, hear what it writes and answer what it asks, over the local socket of the running service.
import type { AgentEvent, AgentProvider, AgentSettings, ReasoningEffort } from '@ramu/shared/types'

/** The running service, or a fake of it in tests. */
export interface RunHost {
  call<T>(method: string, args?: unknown[]): Promise<T>
  subscribe(receive: (channel: string, payload: unknown) => void): () => void
}

export interface ThreadChoice {
  access?: AgentSettings['access']
  provider?: AgentProvider
  model?: string
  effort?: ReasoningEffort
}

export type TurnRequest = ThreadChoice &
  (
    | {
        kind: 'start'
        prompt: string
        project?: string
        directories?: string[]
        title?: string
        as?: string
        checkout?: 'current' | 'worktree'
        session?: string
      }
    | { kind: 'continue'; threadId: string; prompt: string; limit: AgentSettings['access'] }
    /** Answers the question a thread waits on, and follows the turn that goes on from it. */
    | { kind: 'answer'; threadId: string; sessionId: string; requestId: string; answers: Record<string, string> }
  )

export interface ThreadInfo {
  threadId: string
  title: string
  project: string | null
  state: string
  error?: string
  latest?: string
  sessionId?: string
  model?: string
  access?: AgentSettings['access']
}

type Asking = Extract<AgentEvent, { kind: 'permission-request' | 'question' | 'secret-request' | 'elicitation' }>
export type Permission = Extract<AgentEvent, { kind: 'permission-request' }>

export interface TurnHandlers {
  /** The thread exists, before anything it writes. */
  started?(info: ThreadInfo): void
  /** Something the thread recorded in this turn. */
  event?(event: AgentEvent): void
  /** More of a reply or thought: only what was not passed on before. */
  delta?(kind: 'text' | 'thinking', messageId: string, text: string, agentId?: string): void
  /** It asks to do something. `wait` leaves the request for the person to answer in Ramu. */
  permission?(request: Permission): Promise<'allow' | 'deny' | 'wait'>
  note?(line: string): void
}

export interface TurnResult {
  status: 'success' | 'error' | 'needs-input' | 'cancelled'
  threadId: string
  sessionId?: string
  /** The last thing the agent wrote in this turn. */
  text: string
  error?: string
  /** What it waits on the person for, one line each. */
  waitingOn: string[]
  /** The question among those, which a client can pass on and answer. */
  question?: Extract<AgentEvent, { kind: 'question' }>
  /** What it asked to do and was refused. */
  denied: { tool: string; title: string }[]
  costUsd: number | null
}

/** The most often the service is asked how the thread stands while nothing arrives. */
const CHECK_MS = 2_000
/** A thread that reads as finished with no result for this long ended without one. */
const QUIET_MS = 6_000
/** Making a worktree and running its setup can take minutes. */
export const CALL_MS = 10 * 60_000

export const WORKING = new Set(['running', 'starting', 'needs-input', 'not started'])

export function askedLine(event: Asking): string {
  if (event.kind === 'permission-request') return `Approval: ${event.title}`
  if (event.kind === 'question') return `Question: ${event.questions.map((q) => q.question).join(' ')}`
  if (event.kind === 'secret-request') return `Secret: ${event.label}`
  return 'A form from a tool server'
}

export async function runTurn(
  host: RunHost,
  request: TurnRequest,
  handlers: TurnHandlers = {},
  options: { signal?: AbortSignal; caller?: { pid: number; owner?: string }; checkMs?: number; quietMs?: number } = {},
): Promise<TurnResult> {
  const { signal, caller, checkMs = CHECK_MS, quietMs = QUIET_MS } = options
  const buffered: { sessionId: string; event: AgentEvent }[] = []
  let wake = () => {}
  // Listening starts before the message is sent, so nothing the turn writes is missed.
  const stop = host.subscribe((channel, payload) => {
    if (channel !== 'agent:event') return
    buffered.push(payload as { sessionId: string; event: AgentEvent })
    wake()
  })
  const onAbort = () => wake()
  signal?.addEventListener('abort', onAbort)

  const texts = new Map<string, string>()
  const asking = new Map<string, Asking>()
  const result: TurnResult = { status: 'success', threadId: '', text: '', waitingOn: [], denied: [], costUsd: null }
  let finished = false
  let failure = ''
  let last: number

  const written = (event: Extract<AgentEvent, { kind: 'text' | 'thinking' }>) => {
    const id = event.messageId ?? `${event.kind}-${texts.size}`
    const before = texts.get(id) ?? ''
    // Each update carries the message whole, so only what is new is passed on.
    const added = event.text.startsWith(before) ? event.text.slice(before.length) : event.text
    texts.set(id, event.text)
    if (added) handlers.delta?.(event.kind, id, added, event.agentId)
    if (event.kind === 'text' && !event.agentId && event.text) result.text = event.text
  }

  const take = async (event: AgentEvent) => {
    if (event.kind === 'text' || event.kind === 'thinking') written(event)
    else if (event.kind === 'result' && !event.agentId) {
      finished = true
      result.costUsd = event.costUsd
      if (event.isError) failure = event.text
      else if (!result.text) result.text = event.text
    } else if (event.kind === 'error') failure = event.message
    else if (event.kind === 'request-resolved') asking.delete(event.requestId)
    else if (event.kind === 'question-state') {
      if (event.answers) asking.delete(event.requestId)
    } else if (
      event.kind === 'permission-request' ||
      event.kind === 'question' ||
      event.kind === 'secret-request' ||
      event.kind === 'elicitation'
    ) {
      asking.set(event.requestId, event)
    }
    handlers.event?.(event)
    if (event.kind !== 'permission-request') return
    const decision = (await handlers.permission?.(event)) ?? 'wait'
    if (decision === 'wait' || signal?.aborted) return
    try {
      await host.call('terminalThreads.answer', [
        {
          sessionId: result.sessionId,
          requestId: event.requestId,
          allow: decision === 'allow',
          ...(caller ? { caller } : {}),
        },
      ])
      asking.delete(event.requestId)
      if (decision === 'deny') result.denied.push({ tool: event.toolName, title: event.title })
    } catch (error) {
      handlers.note?.(error instanceof Error ? error.message : String(error))
    }
  }

  try {
    const who = caller ? { caller } : {}
    if (request.kind === 'start') {
      const { kind: _kind, ...start } = request
      const started = await host.call<{ taskId: string; title: string; error?: string; note?: string }>(
        'terminalThreads.start',
        [{ ...start, ...who }],
      )
      if (!started.taskId || started.error) throw new Error(started.error ?? 'The thread did not start.')
      result.threadId = started.taskId
      if (started.note) handlers.note?.(started.note)
    } else if (request.kind === 'answer') {
      result.threadId = request.threadId
      result.sessionId = request.sessionId
      await host.call('agent.replyQuestion', [request.sessionId, request.requestId, request.answers])
    } else {
      const { kind: _kind, prompt, ...rest } = request
      const sent = await host.call<{ threadId: string; sessionId: string }>('terminalThreads.continue', [
        { ...rest, text: prompt, ...who },
      ])
      result.threadId = sent.threadId
      result.sessionId = sent.sessionId
    }
    last = Date.now()

    let told = false
    let unexplained = 0
    for (;;) {
      if (signal?.aborted) {
        if (result.sessionId) await host.call('agent.interrupt', [result.sessionId]).catch(() => {})
        return { ...result, status: 'cancelled' }
      }
      const info = await host.call<ThreadInfo>('terminalThreads.get', [result.threadId])
      result.sessionId ??= info.sessionId
      if (result.sessionId && !told) {
        told = true
        handlers.started?.(info)
      }
      while (result.sessionId && buffered.length) {
        const next = buffered.shift()!
        if (next.sessionId !== result.sessionId) continue
        last = Date.now()
        await take(next.event)
      }

      if (info.state === 'needs-input') {
        const waiting = [...asking.values()]
        const question = waiting.find((event) => event.kind === 'question')
        // A request this turn never saw is still the person's to answer; two looks give its event time to arrive.
        if (waiting.length || ++unexplained > 1)
          return {
            ...result,
            status: 'needs-input',
            ...(question ? { question } : {}),
            waitingOn: waiting.length ? waiting.map(askedLine) : ['An answer or approval in Ramu'],
          }
      } else unexplained = 0

      if (!WORKING.has(info.state) && !buffered.length) {
        if (finished || info.state !== 'completed' || Date.now() - last >= quietMs) {
          if (!result.text && info.latest) result.text = info.latest
          if (info.state === 'completed') return result
          return {
            ...result,
            status: info.state === 'interrupted' || info.state === 'cancelled' ? 'cancelled' : 'error',
            error: failure || info.error || `The thread ${info.state}.`,
          }
        }
      }

      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, checkMs)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
        if (buffered.length || signal?.aborted) wake()
      })
      wake = () => {}
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    stop()
  }
}
