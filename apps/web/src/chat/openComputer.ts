import type { ComputerSessionSummary } from '@ramu/shared/api'
import { isTestDevice } from '@ramu/shared/computerStatus'

// Opening the thread's computer, never its test device, from anywhere: the viewer when the thread has a computer, the grant dialog when computer
// use is on but nothing is shared yet, or Settings when computer use is off on this host.
type Invoke = (method: 'computer.status' | 'computer.session', ...args: string[]) => Promise<unknown>

export const OPEN_COMPUTER_EVENT = 'ramu:open-computer'

export async function openComputer(invoke: Invoke, taskId: string) {
  const [status, session] = await Promise.all([
    invoke('computer.status').catch(() => null) as Promise<{ enabled?: boolean } | null>,
    invoke('computer.session', taskId).catch(() => null) as Promise<ComputerSessionSummary | null>,
  ])
  if ((!session || isTestDevice(session.runtime.id)) && !status?.enabled)
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'computer' } }))
  else window.dispatchEvent(new CustomEvent(OPEN_COMPUTER_EVENT, { detail: { taskId } }))
}
