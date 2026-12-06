import type { ActionPlace } from '@ramu/shared/types'
import { invoke as onThisComputer } from '../ipc'
import { openBrowser } from '../views/browserPane'
import type { useWorkspace } from '../workspace/workspace'
import { OPEN_COMPUTER_EVENT } from './openComputer'

type Screen = Extract<ActionPlace, { kind: 'computer' | 'device' }>['kind']

/**
 * A screen asked for before its thread is on screen (from Needs you): the thread's computer or device section opens it
 * when it shows, since nothing there listened when it was asked.
 */
const waiting = new Map<string, Screen>()

/** Whether this thread's `kind` screen was asked for while it was not showing, taken so it opens once. */
export function takeWaitingScreen(taskId: string, kind: Screen): boolean {
  if (waiting.get(taskId) !== kind) return false
  waiting.delete(taskId)
  return true
}

/**
 * Takes the person where a thread asked them to act: a web page in their own browser, a section of Settings, or the
 * thread's browser tab, computer or test device. `showThread` brings the thread on screen first when it is not.
 */
export async function openActionPlace(
  place: ActionPlace,
  {
    taskId,
    ws,
    showThread,
  }: {
    taskId: string
    /** The thread host's workspace; without it a browser tab is left for the person to pick in the thread. */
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
  if (place.kind === 'browser')
    return ws ? openBrowser(ws, taskId, place.tabId ? { id: place.tabId } : undefined) : undefined
  waiting.set(taskId, place.kind)
  window.dispatchEvent(new CustomEvent(OPEN_COMPUTER_EVENT, { detail: { taskId, device: place.kind === 'device' } }))
}
