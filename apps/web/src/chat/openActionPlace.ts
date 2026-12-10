import type { ActionPlace } from '@ramu/shared/types'
import { invoke as onThisComputer } from '../ipc'
import { openBrowser } from '../views/browserPane'
import type { useWorkspace } from '../workspace/workspace'
import { OPEN_COMPUTER_EVENT } from './openComputer'
import { openScreen, type ThreadScreen } from './screenTabs'

/**
 * A screen asked for without its thread's workspace at hand (another host's thread in Needs you): the thread's computer
 * or device row opens its tab when the thread shows it, since nothing there listened when it was asked.
 */
const waiting = new Map<string, ThreadScreen>()

/** Whether this thread's `kind` screen was asked for while it could not be opened, taken so it opens once. */
export function takeWaitingScreen(taskId: string, kind: ThreadScreen): boolean {
  if (waiting.get(taskId) !== kind) return false
  waiting.delete(taskId)
  return true
}

/** Asks a thread's browser row, once it shows, to open the browser tab a question named. */
export const OPEN_BROWSER_EVENT = 'ramu:open-browser'
/** The browser asked for without its thread's workspace at hand, by thread: the tab named, or null for the thread's. */
const waitingBrowser = new Map<string, string | null>()

/**
 * The browser tab this thread's question asked for while it could not be opened (`null` for whichever tab the thread
 * shows), taken so it opens once; `undefined` when nothing waits.
 */
export function takeWaitingBrowser(taskId: string): string | null | undefined {
  if (!waitingBrowser.has(taskId)) return undefined
  const tabId = waitingBrowser.get(taskId) ?? null
  waitingBrowser.delete(taskId)
  return tabId
}

/**
 * Takes the person where a thread asked them to act: a web page in their own browser, a section of Settings, or the
 * thread's browser tab, computer or test device. `showThread` brings the thread on screen first when it is not; another
 * host's thread opens its browser, computer or device once its own views show it.
 */
export async function openActionPlace(
  place: ActionPlace,
  {
    taskId,
    ws,
    showThread,
  }: {
    taskId: string
    /**
     * The thread host's workspace. Without it the browser, computer or test device opens its tab once the thread shows
     * it.
     */
    ws?: ReturnType<typeof useWorkspace> | null
    showThread?: () => void
  },
): Promise<void> {
  if (place.kind === 'url') return void (await onThisComputer('app.openExternal', place.url))
  if (place.kind === 'settings') {
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: place.section } }))
    return
  }
  showThread?.()
  if (place.kind === 'browser') {
    if (ws) return openBrowser(ws, taskId, place.tabId ? { id: place.tabId } : undefined)
    waitingBrowser.set(taskId, place.tabId ?? null)
    window.dispatchEvent(new CustomEvent(OPEN_BROWSER_EVENT, { detail: { taskId } }))
    return
  }
  if (ws) return openScreen(ws, taskId, place.kind)
  waiting.set(taskId, place.kind)
  window.dispatchEvent(new CustomEvent(OPEN_COMPUTER_EVENT, { detail: { taskId, device: place.kind === 'device' } }))
}
