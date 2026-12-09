import type { ComputerSessionSummary } from '@ramu/shared/api'
import { isTestDevice } from '@ramu/shared/computerStatus'
import type { ViewInput } from '../workspace/workspaceModel'
import { openScreen } from './screenTabs'

// Opening the thread's computer, never its test device, from anywhere: its tab when the thread has a computer, the
// grant dialog when computer use is on but nothing is shared yet, or Settings when computer use is off on this host.
type Invoke = (method: 'computer.status' | 'computer.session', ...args: string[]) => Promise<unknown>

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
  const [status, session] = await Promise.all([
    invoke('computer.status').catch(() => null) as Promise<{ enabled?: boolean } | null>,
    invoke('computer.session', taskId).catch(() => null) as Promise<ComputerSessionSummary | null>,
  ])
  const computer = !!session && !isTestDevice(session.runtime.id)
  if (computer) openScreen(ws, taskId, 'computer')
  else if (!status?.enabled) window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'computer' } }))
  else window.dispatchEvent(new CustomEvent(OPEN_COMPUTER_EVENT, { detail: { taskId } }))
}
