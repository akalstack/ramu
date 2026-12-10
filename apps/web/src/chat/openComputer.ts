import type { ComputerSessionSummary } from '@ramu/shared/api'
import { isTestDevice } from '@ramu/shared/computerStatus'
import type { ViewInput } from '../workspace/workspaceModel'
import { openScreen } from './screenTabs'

// Opening the thread's computer, never its test device, from anywhere: its tab when the thread has a computer, else the
// grant dialog, which also says when this host still needs setting up.
type Invoke = (method: 'computer.session', ...args: string[]) => Promise<unknown>

/**
 * Asks the thread's own views for a screen they show themselves: the grant dialog for the computer, or a tray row for a
 * screen asked for where the thread's workspace was not at hand. `device` is set for the test device.
 */
export const OPEN_COMPUTER_EVENT = 'ramu:open-computer'

export async function openComputer(
  invoke: Invoke,
  ws: { openView(taskId: string, view: ViewInput): void },
  taskId: string,
) {
  const session = (await invoke('computer.session', taskId).catch(() => null)) as ComputerSessionSummary | null
  if (session && !isTestDevice(session.runtime.id)) openScreen(ws, taskId, 'computer')
  else window.dispatchEvent(new CustomEvent(OPEN_COMPUTER_EVENT, { detail: { taskId } }))
}
