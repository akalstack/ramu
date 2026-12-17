import { useSyncExternalStore } from 'react'
import type { AgentSettings, ViewDescriptor } from '@ramu/shared/types'
import type { AsideTarget } from '../views/agent/types'
import type { ViewInput } from '../workspace/workspaceModel'

/** A conversation's Aside, the tab beside it. */
export type AsideView = Extract<ViewDescriptor, { kind: 'aside' }>

/** What the thread's chat hands to its aside tab: the model choice in its composer, and what "Add to message" and "New thread" do. */
export interface AsideHost {
  settings?: AgentSettings
  onQuote(text: string): void
  onPromote(draft: string): void
}

/** With nothing to quote, the next question is about the whole chat. */
export const WHOLE_CHAT: AsideTarget = { quote: '', from: 'assistant' }

const targets = new Map<string, AsideTarget>()
const hosts = new Map<string, AsideHost>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const announce = () => {
  for (const listener of listeners) listener()
}

/** The chat shown beside its aside registers what the tab needs from it; the returned undo removes it. */
export function registerAsideHost(sessionId: string, host: AsideHost): () => void {
  hosts.set(sessionId, host)
  announce()
  return () => {
    if (hosts.get(sessionId) === host) hosts.delete(sessionId)
    announce()
  }
}

export const useAsideHost = (sessionId: string) => useSyncExternalStore(subscribe, () => hosts.get(sessionId))

/** Each ask is a new target, even on the same passage, so the tab focuses its box again. */
export const useAsideTarget = (sessionId: string) =>
  useSyncExternalStore(subscribe, () => targets.get(sessionId) ?? WHOLE_CHAT)

type Api = {
  openView(taskId: string, view: ViewInput): void
  closeView(taskId: string, viewId: string): void
  taskUi: Record<string, { views: ViewDescriptor[]; activeViewId: string | null } | undefined>
  ui: { launcher?: boolean }
}

/** Opens the conversation's Aside tab, or shows the one already open, about the passage when there is one. */
export function openAside(ws: Pick<Api, 'openView'>, taskId: string, sessionId: string, target?: AsideTarget) {
  if (target) targets.set(sessionId, target)
  else targets.delete(sessionId)
  announce()
  ws.openView(taskId, { kind: 'aside', sessionId, taskId })
}

/** The open Aside tab of the conversation, if any. */
export function asideTab(ws: Pick<Api, 'taskUi'>, taskId: string, sessionId: string): AsideView | undefined {
  return ws.taskUi[taskId]?.views.find((v): v is AsideView => v.kind === 'aside' && v.sessionId === sessionId)
}

/** Toggle aside: closes the tab while it is the one on screen, otherwise opens or focuses it. */
export function toggleAside(ws: Api, taskId: string, sessionId: string) {
  const tab = asideTab(ws, taskId, sessionId)
  if (tab && ws.taskUi[taskId]?.activeViewId === tab.id && !ws.ui.launcher) ws.closeView(taskId, tab.id)
  else openAside(ws, taskId, sessionId)
}

/** Whether the conversation's Aside tab is the one on screen. */
export function asideShowing(ws: Pick<Api, 'taskUi' | 'ui'>, taskId: string, sessionId: string): boolean {
  const tab = asideTab(ws, taskId, sessionId)
  return !!tab && ws.taskUi[taskId]?.activeViewId === tab.id && !ws.ui.launcher
}
