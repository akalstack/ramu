import type { AgentEvent, AgentTask } from '../types'
import {
  isHandbackNote,
  latestTasks,
  parseTaskMessage,
  parseTaskReport,
  parseTaskStop,
} from '@ramu/shared/chat/agentTasks'
import { parseAnswerMessage } from '@ramu/shared/chat/questions'
import { effortName } from '@ramu/shared/providers/providers'
import { modelDisplayName, shortModelName } from '@ramu/shared/providers/modelLabel'
import { modelTitle } from '@ramu/shared/usageCost'
import type { StatusKind } from '@ramu/shared/tokens'

export const helperIdentity = (host: string, session: string, helper: string): string =>
  JSON.stringify([host, session, helper])
export const helperActive = (task: AgentTask): boolean => task.status === 'running' && !task.recovered
/**
 * Work the thread waits on: a sub-agent, or a background command the agent said it is waiting on. Other background
 * commands run beside a turn without holding it open.
 */
const turnHelper = (task: AgentTask): boolean => task.taskType !== 'local_bash' || task.awaited === true

/** A sub-agent or awaited command still at work, which keeps its thread working after the main agent's result. */
export const holdsTurn = (task: AgentTask): boolean => turnHelper(task) && helperActive(task)

/**
 * When a turn's work stopped: its result, or later when sub-agents it started or commands it waited on were still
 * finishing, since the person watched them work under it. Never past `before`, the start of the turn after it.
 */
export function turnWorkEnd(
  resultAt: number | undefined,
  helpers: readonly AgentTask[],
  before?: number,
): number | undefined {
  if (resultAt === undefined) return undefined
  const ends = helpers.flatMap((task) => {
    // A helper messaged again long after its turn would stretch that turn to the later visit.
    if (!turnHelper(task) || task.status === 'running' || task.resumedAt !== undefined) return []
    const end =
      task.endedAt ??
      (task.startedAt !== undefined && task.durationMs !== undefined ? task.startedAt + task.durationMs : undefined)
    return end === undefined ? [] : [end]
  })
  const last = Math.max(resultAt, ...ends)
  return before === undefined ? last : Math.max(resultAt, Math.min(last, before))
}

/**
 * Background commands the agent said it was waiting on, running or ended. They are not helpers in the transcript, so
 * a turn's clock reads them from here.
 */
export const awaitedCommands = (events: AgentEvent[]): AgentTask[] =>
  latestTasks(events).filter((task) => task.taskType === 'local_bash' && task.awaited === true)

/**
 * The commands known to have run in the foreground, by id. Hosts up to 1.1.0-beta.9 also recorded the end of these as a
 * background command's, and those rows stay in their threads: a list leaves them out, since each call has its own row.
 */
export const foregroundCommands = (events: AgentEvent[]): Set<string> =>
  new Set(
    latestTasks(events).flatMap((task) =>
      task.taskType === 'local_bash' && task.background === false ? [task.agentId] : [],
    ),
  )

/**
 * Promises to carry on once background work ends ("I'll pick up when they finish", "waiting for the tests to
 * complete"). A promise to continue after the person answers is not one: the agent waits on the person, not a command.
 */
const ANNOUNCED_WAITS = [
  /\b(?:i['’]?ll|i will|i['’]m going to|will)\s+(?:pick (?:it |this |them |that |these |those )?(?:back )?up|continue|resume|carry on|report back|check (?:back|the results?|on (?:it|them))|follow up|come back|get back|look at the results?|finish up)\b[^.!?\n]{0,80}?\b(?:when|once|after|as soon as)\b(?![^.!?\n]{0,30}\byou\b)/i,
  // "I'll report when it finishes", "I'll merge once they pass": any first-person plan, as long as it follows a command.
  /\b(?:i['’]?ll|i will|i['’]m going to)\b[^.!?\n]{0,80}?\b(?:when|once|after|as soon as) (?:it|they|these|those|both|all|everything|the\b[^.!?\n]{0,40}?)\s+(?:(?:has |have |is |are )?(?:finish|complete|end|pass|land)\w*|(?:is|are) done)\b/i,
  /\b(?:when|once|after|as soon as) (?:it|they|these|those|both|all|everything|the\b[^.!?\n]{0,40}?)\s+(?:finish|complete|end|pass)\w*\b[^.!?\n]{0,4}?\bi(?:['’]?ll| will)\b/i,
  // "The build and smoke test are still running", "Checks are running": a report on its own checks, not a dev server.
  /\b(?:checks?|tests?|builds?|smoke|typechecks?|lint|installs?|suites?)\b[^.!?\n]{0,60}?\b(?:is|are) (?:still )?running\b/i,
  /\b(?:waiting|wait) (?:for|on|until) (?:the |these |those |them\b|it\b|its |their |both |all )[^.!?\n]{0,60}?\b(?:finish|complete|end|done|pass|fail|run|build|test|install|check|suite)/i,
]

/** Whether a turn's last reply says the agent will continue when its background commands end. */
export const announcesWait = (text: string): boolean => ANNOUNCED_WAITS.some((pattern) => pattern.test(text))

/** The agent's own background shell commands still running, such as a dev server; they are not helpers in the transcript. */
export const runningCommands = (events: AgentEvent[]): AgentTask[] =>
  latestTasks(events).filter((task) => task.taskType === 'local_bash' && task.background && helperActive(task))
export function helperActions(task: AgentTask, connected: boolean) {
  return {
    canMessage: connected && task.canMessage === true,
    canStop: connected && helperActive(task) && task.canStop === true,
  }
}
/** Why a helper's screen has no message box. */
export type HelperNoticeReason = 'command' | 'recovered' | 'offline' | 'unsupported'

/**
 * The notice in a helper's message box slot when it takes no messages, the same on desktop and phone: its reason, its
 * words, and the next step where there is one (English, for the caller to translate).
 */
export function helperMessageNotice(task: Pick<AgentTask, 'taskType' | 'recovered' | 'canMessage'>): {
  reason: HelperNoticeReason
  text: string
  action?: 'Reconnect' | 'Open main thread'
} {
  if (task.taskType === 'local_bash') return { reason: 'command', text: 'Background commands do not take messages.' }
  if (task.recovered)
    return {
      reason: 'recovered',
      text: 'This sub-agent’s previous process ended. Continue through the main thread.',
      action: 'Open main thread',
    }
  // It takes messages, so only the connection is missing.
  if (task.canMessage) return { reason: 'offline', text: 'Reconnect to message this agent.', action: 'Reconnect' }
  return { reason: 'unsupported', text: 'This agent does not support direct messages.' }
}
export function helperElapsed(task: AgentTask, now: number): number | null {
  if (task.startedAt === undefined) return task.durationMs === undefined ? null : Math.max(0, task.durationMs)
  const end = task.endedAt ?? (task.status === 'running' ? now : undefined)
  return end === undefined ? (task.durationMs ?? null) : Math.max(0, end - task.startedAt)
}
export function helperCounts(tasks: AgentTask[]) {
  return {
    total: tasks.length,
    active: tasks.filter(helperActive).length,
    completed: tasks.filter((t) => t.status === 'completed').length,
    failed: tasks.filter((t) => t.status === 'failed').length,
    stopped: tasks.filter((t) => t.status === 'stopped').length,
    waiting: tasks.filter((t) => helperActive(t) && t.waitingFor).length,
  }
}
export function helperStatusLabel(task: AgentTask): string {
  if (task.recovered && task.status === 'running') return 'Recovered activity'
  if (task.status !== 'running') return { completed: 'Completed', failed: 'Failed', stopped: 'Stopped' }[task.status]
  return task.waitingFor === 'input'
    ? 'Waiting for input'
    : task.waitingFor === 'provider'
      ? 'Waiting for provider'
      : 'Working'
}
/**
 * What kind of helper this is, for the small tag beside its name: a background command, or a sub-agent the agent
 * started (and its type, such as Explore).
 */
export function helperRole(task: Pick<AgentTask, 'taskType' | 'agentType'>): {
  role: 'command' | 'subagent'
  label: string
  detail?: string
} {
  if (task.taskType === 'local_bash') return { role: 'command', label: 'Command' }
  return {
    role: 'subagent',
    label: 'Sub-agent',
    ...(task.agentType && !/^general/i.test(task.agentType) ? { detail: task.agentType } : {}),
  }
}

/** Claude ids and the Agent tool's family names (`opus`), which read as Claude names without "Claude" or a date. */
const CLAUDE_MODEL = /^(?:claude-|opus|sonnet|haiku|fable)/i

/** A helper's model as its rows name it: "Opus 5.5" for `claude-opus-5-5` or "Sonnet" for `sonnet`, "GPT-5.5" for `gpt-5.5`. */
const helperModelName = (model: string): string =>
  CLAUDE_MODEL.test(model) ? shortModelName(modelTitle(model.replace(/-\d{8}(?=$|\[)/, ''))) : modelDisplayName(model)

/**
 * What a helper runs on, beside its name, the same on desktop and phone: its model and effort ("Opus 5.5 · High"),
 * only the effort when its name already says the model, and "High effort" when only the effort is known. Empty when
 * neither is. `translate` puts the words in the reader's language.
 */
export function helperModelLabel(
  task: Pick<AgentTask, 'name' | 'model' | 'effort'>,
  translate: (text: string, values?: Record<string, string>) => string = (text, values) =>
    text.replace('{0}', values?.['0'] ?? ''),
): string {
  const effort = task.effort ? translate(effortName(task.effort)) : ''
  if (!task.model) return effort && translate('{0} effort', { 0: effort })
  const model = helperModelName(task.model)
  const named = task.name.toLowerCase().includes(model.toLowerCase())
  return [named ? '' : model, effort].filter(Boolean).join(' · ')
}

/** The status words a helper's report back uses, the same as its card's. */
export const REPORT_STATUS: Record<string, string> = {
  finished: 'Completed',
  failed: 'Failed',
  stopped: 'Stopped',
  'is still working': 'Still working',
  says: 'Note',
  asks: 'Question',
}

const rank = (task: AgentTask) =>
  task.waitingFor === 'input' && helperActive(task) ? 0 : helperActive(task) ? 1 : task.status === 'failed' ? 2 : 3
export const sortHelpers = (tasks: AgentTask[]): AgentTask[] => [...tasks].sort((a, b) => rank(a) - rank(b))

/** How many finished agents the agents card shows before the rest fold under "Earlier agents". */
export const RECENT_HELPERS = 5

/**
 * A thread's sub-agents as its agents chip and card list them, the same on desktop and phone, however long the history:
 * those at work first (one waiting on the person leading), then the most recently finished up to `recent`, and every
 * older one under "Earlier agents". Background commands have a chip of their own and are left out.
 */
export function helperRoster(
  tasks: readonly AgentTask[],
  recent = RECENT_HELPERS,
): { running: AgentTask[]; recent: AgentTask[]; earlier: AgentTask[] } {
  const helpers = tasks.filter((task) => task.taskType !== 'local_bash')
  const running = sortHelpers(helpers.filter(helperActive))
  const finished = helpers
    .filter((task) => !helperActive(task))
    .map((task, index) => ({ task, index, at: task.endedAt ?? task.startedAt }))
    // Newest first; without times, the later in the thread the newer.
    .sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || b.index - a.index)
    .map((entry) => entry.task)
  return {
    running,
    recent: finished.slice(0, recent),
    earlier: finished.slice(recent),
  }
}
export const isUserTurn = (event: AgentEvent): boolean =>
  event.kind === 'user' &&
  !event.agentId &&
  !parseTaskReport(event.text) &&
  !parseTaskMessage(event.text) &&
  !parseTaskStop(event.text) &&
  !parseAnswerMessage(event.text)

export interface HelperGroup {
  id: string
  anchor: number | null
  launchIndex: number
  tasks: AgentTask[]
}
/** Launch membership stays historical; state always comes from the latest task record. */
export function helperGroups(events: AgentEvent[]): {
  groups: HelperGroup[]
  selected: AgentTask[]
  history: AgentTask[]
} {
  const latest = latestTasks(events).filter((task) => task.taskType !== 'local_bash')
  const launches = new Map<string, number>()
  const tools = new Map<string, number>()
  const anchors: (number | null)[] = []
  let anchor: number | null = null
  events.forEach((event, index) => {
    if (isUserTurn(event)) anchor = index
    anchors[index] = anchor
    if (event.kind === 'tool-use' && !event.agentId && !tools.has(event.toolUseId)) tools.set(event.toolUseId, index)
    if (event.kind === 'agent' && !launches.has(event.agentId)) launches.set(event.agentId, index)
  })
  const groups = new Map<string, HelperGroup>()
  for (const task of latest) {
    const index = launches.get(task.agentId) ?? -1
    const tool = task.toolUseId ? (tools.get(task.toolUseId) ?? -1) : -1
    const start = tool >= 0 ? tool : index
    const knownAnchor = task.recovered && tool < 0 ? null : (anchors[start] ?? null)
    const id = `agents:${knownAnchor ?? 'earlier'}`
    const group = groups.get(id) ?? { id, anchor: knownAnchor, launchIndex: Math.max(0, start), tasks: [] }
    group.tasks.push(task)
    groups.set(id, group)
  }
  const selected = [...groups.values()].flatMap((g) =>
    g.tasks.filter((t) => (g.anchor === anchor && anchor !== null) || helperActive(t)),
  )
  return {
    groups: [...groups.values()].sort((a, b) => a.launchIndex - b.launchIndex),
    selected: sortHelpers(selected),
    history: latest.filter((t) => !selected.includes(t)),
  }
}

/**
 * A helper's report as one plain line for a card: its first paragraph without Markdown marks, so "**Verdict:** yes" reads
 * "Verdict: yes" and a heading or list marker does not lead the line.
 */
export function reportPreview(report: string): string {
  const paragraph =
    report
      .replace(/```[\s\S]*?(```|$)/g, '\n\n')
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .find((block) => block && !/^(#{1,6}\s|[-*_]{3,}$)/.test(block)) ?? ''
  // A list says one thing per item; its first item stands for it.
  const lead = /^(?:[-*+]|\d+[.)])\s/.test(paragraph) ? paragraph.split('\n')[0]! : paragraph
  return lead
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?![\w*])/g, '$1$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A report that only names how the helper ended says nothing its status does not. */
const ONLY_STATUS = /^(?:done|completed|finished|failed|stopped)\.?$/i

/**
 * What a helper that has ended came back with, as one plain line: the first paragraph of its error or report, or
 * nothing when it left none, so its row can say "Finished" and how long it took instead.
 */
export function helperResult(task: Pick<AgentTask, 'status' | 'summary' | 'error'>): string {
  if (task.status === 'running') return ''
  const report = isHandbackNote(task.summary) ? '' : (task.summary ?? '')
  const line = reportPreview((task.status === 'failed' ? task.error || report : report || task.error) ?? '')
  return ONLY_STATUS.test(line) ? '' : line
}

/**
 * Whether a run of helpers in the transcript starts open: one is a row of its own, and several start as one line that
 * says how they stand, so a burst of agents does not push the conversation out of view.
 */
export const helperGroupStartsOpen = (tasks: readonly unknown[]): boolean => tasks.length < 2

/**
 * Where a helper stands, in the status language every Ramu row uses: the breathing dot while it works, amber while it
 * waits on the person, then how it ended. Without the host its work is only last known, so it shows nothing alive.
 */
export function helperGlyph(task: AgentTask, status: AgentTask['status'], offline: boolean): StatusKind {
  if (status === 'running') return offline ? 'idle' : task.waitingFor ? 'needs-you' : 'running'
  return status === 'completed' ? 'done' : status === 'failed' ? 'failed' : 'idle'
}
