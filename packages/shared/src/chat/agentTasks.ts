import type { AgentEvent, AgentProvider, AgentTask, AgentTaskStatus, AgentWork } from '../types'
import { fileToolLine } from '@ramu/shared/chat/fileTools'

// Neither SDK lets a client write to a sub-agent directly, so a message for one goes to the main
// agent, which relays it with its own tool: Claude's SendMessage or Codex's send_input.
const MESSAGE = /^Message for the agent "(.+?)" \((.+?)\)\. Relay it to that agent unchanged with [^\n]*\n\n([\s\S]*)$/

export function taskMessagePrompt(provider: AgentProvider, task: AgentTask, text: string): string {
  const address = task.address ?? task.agentId
  const tool = provider === 'codex' ? `send_input (id ${address})` : `SendMessage (to: "${address}")`
  return `Message for the agent "${task.name.replace(/"/g, "'")}" (${address}). Relay it to that agent unchanged with ${tool}, then carry on; do not act on it yourself.\n\n${text}`
}

export function taskStopPrompt(task: AgentTask): string {
  return `Stop the sub-agent "${task.name.replace(/"/g, "'")}" (${task.address ?? task.agentId}) now with close_agent, then carry on.`
}

const STOP = /^Stop the sub-agent "(.+?)" \((.+?)\) now with close_agent, then carry on\.$/
/** A stop request for a Codex sub-agent, recognised so the chat shows it as a note, not as something you typed. */
export function parseTaskStop(text: string): { name: string } | null {
  const match = STOP.exec(text)
  return match ? { name: match[1]! } : null
}

/** A relayed message, recognised so the chat can show it as addressed to the agent. */
export function parseTaskMessage(text: string): { name: string; address: string; body: string } | null {
  const match = MESSAGE.exec(text)
  return match ? { name: match[1]!, address: match[2]!, body: match[3]! } : null
}

/**
 * Progress that arrives after a sub-agent has stopped, failed or finished is stale and must not bring it back to life.
 * Only a resume that is newer than the end counts.
 */
export function isStaleProgress(
  previous: Pick<AgentTask, 'status' | 'endedAt' | 'resumedAt'> | null | undefined,
  next: Partial<Pick<AgentTask, 'status' | 'resumedAt'>>,
): boolean {
  return (
    !!previous &&
    previous.status !== 'running' &&
    next.status === 'running' &&
    !(next.resumedAt && next.resumedAt > (previous.endedAt ?? previous.resumedAt ?? 0))
  )
}

// Claude Code delivers a report a sub-agent hands back with SubagentHandback as a message of its own, and leaves this
// note in its place as the task's summary.
const HANDBACK_NOTE = /^This agent's report was delivered to you as a message from /

/** Whether a sub-agent's summary is only Claude Code's note that its report was delivered as a separate message. */
export const isHandbackNote = (text: string | undefined): boolean => !!text && HANDBACK_NOTE.test(text.trimStart())

/** The report in a sub-agent's SubagentHandback call. */
function handbackText(event: AgentEvent): string | undefined {
  if (event.kind !== 'tool-use' || event.name !== 'SubagentHandback' || !event.input) return undefined
  try {
    const message = (JSON.parse(event.input) as { message?: unknown }).message
    return typeof message === 'string' && message.trim() ? message : undefined
  } catch {
    // A report too long to keep whole is cut, and its JSON with it; the agent's own transcript still has it.
    return undefined
  }
}

/** The report a sub-agent handed back with SubagentHandback, its latest when it handed back more than once. */
export function handbackReport(events: readonly AgentEvent[], agentId: string): string | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId !== agentId) continue
    const report = handbackText(event)
    if (report) return report
  }
  return undefined
}

/**
 * The latest state of every sub-agent in a transcript, in the order they started. A summary that only says the report
 * was delivered elsewhere is replaced by that report.
 */
export function latestTasks(events: AgentEvent[]): AgentTask[] {
  const tasks = new Map<string, AgentTask>()
  const reports = new Map<string, string>()
  for (const event of events)
    if (event.kind === 'agent') {
      const task: AgentTask & { kind?: string; at?: number } = { ...event }
      delete task.kind
      delete task.at
      const previous = tasks.get(task.agentId)
      if (isStaleProgress(previous, task)) continue
      tasks.set(task.agentId, task)
    } else if (event.agentId) {
      const report = handbackText(event)
      if (report) reports.set(event.agentId, report)
    }
  return [...tasks.values()].map((task) => {
    if (!isHandbackNote(task.summary)) return task
    const { summary: _, ...rest } = task
    const report = reports.get(task.agentId)
    return report ? { ...rest, summary: report } : rest
  })
}

/** An advisor consultation's own transcript. */
export const advisorTranscript = (events: AgentEvent[], agentId: string): AgentEvent[] =>
  events.filter((event) => event.agentId === agentId && event.kind !== 'agent')

/**
 * One helper's own conversation, as its screen shows it: its messages, thoughts and tool calls, plus what was sent to it
 * through the thread's agent. A background command's is the Bash call that started it and that call's output.
 */
export function helperConversation(
  events: AgentEvent[],
  task: Pick<AgentTask, 'agentId' | 'address' | 'taskType' | 'toolUseId'>,
): AgentEvent[] {
  if (task.taskType === 'local_bash')
    return events.filter((event) => event.kind === 'tool-use' && event.toolUseId === task.toolUseId)
  const address = task.address ?? task.agentId
  return (task.taskType === 'advisor' ? advisorTranscript(events, task.agentId) : events).flatMap(
    (event): AgentEvent[] => {
      if (event.kind === 'user' && !event.agentId) {
        const relay = parseTaskMessage(event.text)
        return relay?.address === address ? [{ ...event, text: relay.body }] : []
      }
      if (event.kind === 'agent' || event.agentId !== task.agentId) return []
      const { agentId: _, ...rest } = event
      return [rest as AgentEvent]
    },
  )
}

/** A report that only names how the helper ended says nothing its state does not. */
const STATUS_WORD = /^(?:done|completed|failed|stopped)\.?$/i

/**
 * A helper's conversation as a thread reads: what it was asked opens it as the person's message does, and once it has
 * ended its report closes it as an answer and its turn ends there, so its work folds into "Worked for" (or "Stopped
 * after") as a thread's turn does. `status` is how it stands now; anything but running ends the turn.
 */
export function helperThread(
  conversation: readonly AgentEvent[],
  task: Pick<AgentTask, 'name' | 'prompt' | 'taskType' | 'summary' | 'error' | 'startedAt' | 'endedAt' | 'durationMs'>,
  status: AgentTaskStatus,
): AgentEvent[] {
  const prompt = task.prompt?.trim() ?? ''
  const firstUser = conversation.find((event) => event.kind === 'user')
  const asked =
    prompt &&
    !(task.taskType === 'local_bash' && prompt === task.name.trim()) &&
    !(firstUser?.kind === 'user' && firstUser.text.trim() === prompt)
      ? [{ kind: 'user' as const, text: task.prompt!, ...(task.startedAt !== undefined ? { at: task.startedAt } : {}) }]
      : []
  const lastUser = conversation.findLastIndex((event) => event.kind === 'user')
  const after = conversation.slice(lastUser + 1)
  if (status === 'running' || after.some((event) => event.kind === 'result')) return [...asked, ...conversation]
  const at =
    task.endedAt ??
    (task.startedAt !== undefined && task.durationMs !== undefined ? task.startedAt + task.durationMs : undefined) ??
    conversation.findLast((event) => event.at !== undefined)?.at
  const stamp = at !== undefined ? { at } : {}
  const summary = isHandbackNote(task.summary) ? '' : (task.summary?.trim() ?? '')
  const reported =
    status === 'completed' &&
    summary &&
    !STATUS_WORD.test(summary) &&
    !after.some((event) => event.kind === 'text' && event.text.trim() === summary)
      ? [{ kind: 'text' as const, text: task.summary!, ...stamp }]
      : []
  const end: AgentEvent = {
    kind: 'result',
    isError: status === 'failed',
    // A stop reads as one ("Stopped after"), and a failure carries its reason to the thread's error card.
    text: status === 'completed' ? '' : status === 'failed' ? (task.error ?? '') : 'interrupted',
    costUsd: null,
    ...stamp,
  }
  return [...asked, ...conversation, ...reported, end]
}

/** A message to a helper, shown as sent until the host's own copy of it arrives. */
export interface PendingTaskMessage {
  agentId: string
  text: string
  at: number
  /** How many messages with the same words came before it, those still on their way included. */
  after: number
}

const sameWords = (conversation: readonly AgentEvent[], text: string) =>
  conversation.filter((event) => event.kind === 'user' && event.text.trim() === text).length

/** Whether the host's own copy has not arrived. Checked as events come, so a later rewind never brings a message back. */
export const stillPending = (conversation: readonly AgentEvent[], message: PendingTaskMessage) =>
  sameWords(conversation, message.text) <= message.after

export function pendingTaskMessage(
  conversation: readonly AgentEvent[],
  pending: readonly PendingTaskMessage[],
  agentId: string,
  text: string,
  at: number,
): PendingTaskMessage {
  const waiting = withPendingMessages(conversation, pending, agentId)
  return { agentId, text, at, after: sameWords(waiting, text) }
}

/** One helper's conversation with its messages still on their way at the end. */
export function withPendingMessages(
  conversation: readonly AgentEvent[],
  pending: readonly PendingTaskMessage[],
  agentId: string,
): AgentEvent[] {
  return [
    ...conversation,
    ...pending
      .filter((message) => message.agentId === agentId && stillPending(conversation, message))
      .map((message): AgentEvent => ({ kind: 'user', text: message.text, at: message.at })),
  ]
}

/** Parent turn state cannot settle independently owned helpers. The server records actual stops. */
export function effectiveStatus(task: AgentTask, _sessionLive: boolean): AgentTaskStatus {
  return task.status
}

// A sub-agent Ramu runs reports back to its chat through a message the chat shows as a report, not as something you typed.
const REPORT = /^\[Sub-agent "(.+?)" (finished|failed|stopped|is still working|says|asks)\]\n([\s\S]*)$/
const ANSWER_HINT = /\n\n\(Reply with answer_subagent, agent "[^"\n]*"\.\)$/

export function taskReportPrompt(name: string, status: AgentTaskStatus | 'running', text: string): string {
  const verb = status === 'completed' ? 'finished' : status === 'running' ? 'is still working' : status
  return `[Sub-agent "${name.replace(/"/g, "'")}" ${verb}]\n${text.trim() || 'It left no report.'}`
}

export function parseTaskReport(text: string): { name: string; verb: string; body: string } | null {
  const match = REPORT.exec(text)
  return match ? { name: match[1]!, verb: match[2]!, body: match[3]!.replace(ANSWER_HINT, '') } : null
}

/** A note or question a running sub-agent sends its chat before it has finished. A question tells the chat how to answer. */
export function subagentNotePrompt(name: string, kind: 'says' | 'asks', agentId: string, text: string): string {
  return `[Sub-agent "${name.replace(/"/g, "'")}" ${kind}]\n${text.trim()}${kind === 'asks' ? `\n\n(Reply with answer_subagent, agent "${agentId}".)` : ''}`
}

// Ramu's advisor shows as a card like a sub-agent; advice it delivers later arrives as a message the chat shows as a link to that card.
export const advisorAgentId = (requestId: string) => `advisor-${requestId}`
const ADVICE = /^Advice from Ramu's advisor \((.+), request ([\w-]+)\)\. [^\n]*\n\n([\s\S]*)$/
const ADVICE_FAILED =
  /^Ramu's advisor could not answer request ([\w-]+): ([\s\S]*?)\. Continue with your own judgment\.$/

export function adviceMessage(status: {
  requestId: string
  status: 'ready' | 'failed' | 'pending'
  advice?: string
  advisor?: string
  error?: string
}): string {
  return status.status === 'ready'
    ? `Advice from Ramu's advisor (${status.advisor}, request ${status.requestId}). Weigh it against what you have since learned; if work is already complete, explain any changes it calls for.\n\n${status.advice}`
    : `Ramu's advisor could not answer request ${status.requestId}: ${status.error}. Continue with your own judgment.`
}

export function parseAdvice(
  text: string,
): { requestId: string; advisor?: string; body: string; failed: boolean } | null {
  const ready = ADVICE.exec(text)
  if (ready) return { advisor: ready[1]!, requestId: ready[2]!, body: ready[3]!, failed: false }
  const failed = ADVICE_FAILED.exec(text)
  return failed ? { requestId: failed[1]!, body: failed[2]!, failed: true } : null
}

/** What a sub-agent is told, so it works as a helper and ends with something its parent can use. */
/** Appended to the agent's instructions when long commands may run in the background. */
export const BACKGROUND_PREAMBLE =
  "Long-running commands: when a command may take more than about 30 seconds (dev servers, watchers, full builds, large test suites, installs) and you have other work to do, start it in the background with your shell tool's background option instead of waiting for it. Carry on with the other work, then read its output or wait for it to finish before you rely on its result. Run short commands in the foreground. Ramu itself moves a foreground command to the background once it has run for a while: the result then says it was moved, and it keeps running. So never wait with a foreground command that sleeps or polls: it is moved too and stays as one more running command. Wait for the background command itself. Before you run a command again, stop its earlier run with your shell tool's stop, since ending one of its processes leaves the rest of it running."
export const SUBAGENT_PREAMBLE = `You are a sub-agent. Another agent working in the same workspace started you for the task below; you do not see its conversation, only this brief.

How to work:
- Do the whole task, then stop. Stay inside the scope you were given: do not fix unrelated things, refactor or add extras. Note anything out of scope you noticed in your report instead.
- Use the files and commands the brief points to before searching wider. Check your work the way the task calls for (run the tests or typecheck it names) before you report.
- Do not commit, push, delete or overwrite anything unless the brief asks. Never print or store secrets.
- If you are blocked, use ask_parent (it waits for an answer). For a short progress note that should not stop you, use message_parent. Otherwise ask nothing.

Your final message is your report. It goes straight back to the agent that started you, who will act on it. Make it:
- Specific: what you did and found, with full file paths and line numbers; the checks you ran and their results, failures included; what is left open or uncertain.
- Honest: say plainly what you did not finish or could not verify. Do not claim something works unless you checked it.
- Short: lead with the answer, without narrating each step.`

/** Files the card lists by name; the counts still cover every file. */
const WORK_PATHS = 20

/** What a helper's own session did: files its edits and writes changed with line counts, its turns and reported cost. */
export function helperWork(events: readonly AgentEvent[]): AgentWork {
  const uses = new Map<string, Extract<AgentEvent, { kind: 'tool-use' }>>()
  const files = new Set<string>()
  let added = 0
  let removed = 0
  let turns = 0
  let costUsd: number | null = null
  for (const event of events) {
    if (event.kind === 'tool-use') uses.set(event.toolUseId, event)
    else if (event.kind === 'tool-result' && !event.isError && !event.running) {
      const use = uses.get(event.toolUseId)
      const line = use && fileToolLine(use, event)
      if (!line || line.verb === 'Read') continue
      files.add(line.path)
      added += line.added ?? 0
      removed += line.removed ?? 0
    } else if (event.kind === 'result') {
      turns++
      if (event.costUsd !== null) costUsd = (costUsd ?? 0) + event.costUsd
    }
  }
  return { files: files.size, paths: [...files].slice(0, WORK_PATHS), added, removed, turns, costUsd }
}
