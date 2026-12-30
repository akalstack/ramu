import { useMemo, useSyncExternalStore } from 'react'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import { effectiveStatus } from '@ramu/shared/chat/agentTasks'
import { backgroundCommands, commandStatus, type BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { toolAsk, type ToolAsk } from '@ramu/shared/chat/toolLog'
import { helperGlyph } from '@ramu/shared/chat/helperPresentation'
import type { StatusKind } from '@ramu/shared/tokens'
import type { AgentEvent, AgentProvider, AgentTask, ViewDescriptor } from '@ramu/shared/types'
import { t } from '../i18n'
import type { ToolResult } from '../views/agent/types'
import type { ViewInput } from '../workspace/workspaceModel'

/** A conversation's Agents tab (shared list + switcher, or one agent in its own tab). */
export type AgentsView = Extract<ViewDescriptor, { kind: 'agents' }>
/** A conversation's background command output tab. */
export type CommandView = Extract<ViewDescriptor, { kind: 'command' }>

/** Live data and actions the conversation supplies to its Agents and Command tabs. */
export interface AgentsHost {
  taskId?: string
  provider?: AgentProvider
  cwd: string
  live: boolean
  offline: boolean
  readOnly: boolean
  tasks: AgentTask[]
  providerCommands: AgentTask[]
  events: AgentEvent[]
  /** The thread has turns older than `events`, and reads some of them. */
  earlierLeft: boolean
  readEarlier: (reach: 'page' | 'wide') => Promise<void>
  results: Map<string, ToolResult>
  backgroundTerminals: {
    all: BackgroundTerminalInfo[]
    stale: boolean
    error: string | null
    open: (terminal: BackgroundTerminalInfo) => void
  }
  onStopTask: (task: AgentTask) => void
  onBackground?: (toolUseId: string) => void | Promise<void>
  onStopCommand: (command: BackgroundCommand, force: boolean) => void
  onMessageTask: (task: AgentTask, text: string) => Promise<void>
}

export interface AgentsTabMeta {
  /** Agent name when showing a single existing agent; null for the list or when missing. */
  name: string | null
  /** Highest-priority status glyph for the tab lead, or null when no agent has a notable state. */
  status: StatusKind | null
}

export interface CommandTabMeta {
  name: string | null
  status: StatusKind | null
}

const hosts = new Map<string, AgentsHost>()
const histories = new Map<string, string[]>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const announce = () => {
  for (const listener of listeners) listener()
}

/** The conversation mounted beside its tabs registers its live agent/command data; the returned undo removes it. */
export function registerAgentsHost(sessionId: string, host: AgentsHost): () => void {
  hosts.set(sessionId, host)
  announce()
  return () => {
    if (hosts.get(sessionId) === host) {
      hosts.delete(sessionId)
      announce()
    }
  }
}

/** Updates a mounted conversation's registered host data without unmounting it. */
export function updateAgentsHost(sessionId: string, host: AgentsHost): void {
  hosts.set(sessionId, host)
  announce()
}

export const useAgentsHost = (sessionId: string) =>
  useSyncExternalStore(
    subscribe,
    () => hosts.get(sessionId),
    () => hosts.get(sessionId),
  )

const STATUS_PRIORITY: readonly StatusKind[] = ['needs-you', 'running', 'failed', 'done', 'idle']

function rosterStatus(host: AgentsHost): StatusKind | null {
  if (!host.tasks.length) return null
  const glyphs = host.tasks.map((task) => helperGlyph(task, effectiveStatus(task, host.live), host.offline))
  return STATUS_PRIORITY.find((kind) => glyphs.includes(kind)) ?? null
}

function agentsTabMetaKey(host: AgentsHost | undefined, agentId?: string): string {
  if (!host) return ''
  if (agentId && agentId !== '*') {
    const task = host.tasks.find((entry) => entry.agentId === agentId)
    if (task) {
      const status = helperGlyph(task, effectiveStatus(task, host.live), host.offline)
      return `${status}\n${task.name}`
    }
  }
  const status = rosterStatus(host)
  return status ? `${status}\n` : ''
}

function parseMeta(key: string): AgentsTabMeta {
  if (!key) return { name: null, status: null }
  const idx = key.indexOf('\n')
  const status = (key.slice(0, idx) || null) as StatusKind | null
  const name = key.slice(idx + 1) || null
  return { name, status }
}

/** Focused tab-strip subscription: re-renders only when the tab's name or status glyph changes. */
export function useAgentsTabMeta(sessionId: string, agentId?: string): AgentsTabMeta {
  const read = () => agentsTabMetaKey(hosts.get(sessionId), agentId)
  const key = useSyncExternalStore(subscribe, read, read)
  return useMemo(() => parseMeta(key), [key])
}

function findCommand(host: AgentsHost, commandId: string, commandKind: 'terminal' | 'provider') {
  return backgroundCommands(host.backgroundTerminals.all, host.providerCommands).find(
    (entry) => entry.kind === commandKind && entry.id === commandId,
  )
}

function commandTabMetaKey(
  host: AgentsHost | undefined,
  commandId: string,
  commandKind: 'terminal' | 'provider',
): string {
  if (!host) return ''
  const command = findCommand(host, commandId, commandKind)
  if (!command) return ''
  const status = commandStatus(command, host.offline || (command.kind === 'terminal' && host.backgroundTerminals.stale))
  return `${status}\n${command.name}`
}

/** Focused tab-strip subscription for a command tab. */
export function useCommandTabMeta(
  sessionId: string,
  commandId: string,
  commandKind: 'terminal' | 'provider',
): CommandTabMeta {
  const read = () => commandTabMetaKey(hosts.get(sessionId), commandId, commandKind)
  const key = useSyncExternalStore(subscribe, read, read)
  return useMemo(() => parseMeta(key), [key])
}

/** Reads the navigation history for the shared Agents tab (e.g. ['*', parentAgentId]). */
export function agentHistory(sessionId: string): string[] {
  return histories.get(sessionId) ?? []
}

export function clearAgentHistory(sessionId: string) {
  histories.delete(sessionId)
}

export function popAgentHistory(sessionId: string): string {
  const stack = histories.get(sessionId)
  if (!stack || stack.length === 0) return '*'
  const previous = stack.pop()!
  if (!stack.length) histories.delete(sessionId)
  return previous
}

function pushAgentHistory(sessionId: string, fromAgentId: string | undefined) {
  if (!fromAgentId) {
    histories.delete(sessionId)
    return
  }
  const stack = [...(histories.get(sessionId) ?? [])]
  if (stack.at(-1) !== fromAgentId) stack.push(fromAgentId)
  histories.set(sessionId, stack.slice(-20))
}

type Api = {
  openView(taskId: string, view: ViewInput): void
  activateView(taskId: string, viewId: string): void
  closeView(taskId: string, viewId: string): void
  taskUi: Record<string, { views: ViewDescriptor[]; activeViewId: string | null } | undefined>
}

/** The shared Agents tab of the conversation, if open. */
export function agentsTab(ws: Pick<Api, 'taskUi'>, taskId: string, sessionId: string): AgentsView | undefined {
  return ws.taskUi[taskId]?.views.find(
    (v): v is AgentsView => v.kind === 'agents' && v.sessionId === sessionId && !v.dedicated,
  )
}

/** Whether the conversation's shared Agents tab is currently on screen. */
export function agentsTabShowing(ws: Pick<Api, 'taskUi'>, taskId: string, sessionId: string): boolean {
  const tab = agentsTab(ws, taskId, sessionId)
  return !!tab && ws.taskUi[taskId]?.activeViewId === tab.id
}

/**
 * Opens the conversation's Agents tab, or updates the one already open to show `agentId` (`'*'` or absent for the
 * list). Passing `newTab: true` opens a dedicated tab for that agent so two can be kept in separate tabs.
 * Passing `fromAgent` records a path back for nested agents opened from inside another agent's transcript.
 */
export function openAgentsTab(
  ws: Pick<Api, 'openView'>,
  taskId: string,
  sessionId: string,
  agentId?: string | null,
  options?: { newTab?: boolean; fromAgent?: string },
) {
  if (agentId === null) return
  const target = agentId || '*'
  const dedicated = !!options?.newTab && target !== '*'
  if (!dedicated) {
    if (target === '*') clearAgentHistory(sessionId)
    else pushAgentHistory(sessionId, options?.fromAgent)
  }
  ws.openView(taskId, {
    kind: 'agents',
    sessionId,
    taskId,
    agentId: target,
    ...(dedicated ? { dedicated: true } : {}),
  })
}

/** Toggle Agents tab: closes it while it is on screen, otherwise opens or focuses it on the list. */
export function toggleAgentsTab(ws: Api, taskId: string, sessionId: string) {
  const tab = agentsTab(ws, taskId, sessionId)
  if (tab && ws.taskUi[taskId]?.activeViewId === tab.id) ws.closeView(taskId, tab.id)
  else openAgentsTab(ws, taskId, sessionId, '*')
}

/**
 * Opens a background command's output: if a terminal tab already shows this exact terminal command, activates it;
 * otherwise opens or updates the conversation's command output tab.
 */
export function openCommandTab(
  ws: Pick<Api, 'openView' | 'activateView' | 'closeView' | 'taskUi'> & { workspaceOf?: (taskId: string) => string },
  taskId: string,
  sessionId: string,
  command: BackgroundCommand,
  shellOf?: (viewId: string) => string | undefined,
) {
  if (command.kind === 'terminal') {
    const owner = ws.workspaceOf ? ws.workspaceOf(taskId) : taskId
    const views = ws.taskUi[owner]?.views ?? ws.taskUi[taskId]?.views ?? []
    const shown = views.find(
      (view) =>
        view.kind === 'terminal' &&
        (view.backgroundId === command.id || (shellOf ? shellOf(view.id) === command.id : false)),
    )
    if (shown) {
      ws.activateView(taskId, shown.id)
      return
    }
  }
  ws.openView(taskId, {
    kind: 'command',
    sessionId,
    taskId,
    commandId: command.id,
    commandKind: command.kind,
    name: command.name,
  })
}

/** What a command was given: the command itself and where it runs, or the call that started it. */
export function commandInput(command: BackgroundCommand, events: AgentEvent[]): ToolAsk {
  if (command.kind === 'terminal')
    return { command: command.name, fields: [{ name: t('Folder'), value: command.terminal.cwd }] }
  const { toolUseId } = command.task
  const call = toolUseId
    ? events.find((event) => event.kind === 'tool-use' && event.toolUseId === toolUseId)
    : undefined
  return (call?.kind === 'tool-use' && toolAsk(call.input, true)) || { command: command.name, fields: [] }
}
