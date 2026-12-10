import type { AgentSettings, CreateTaskInput, FileContext } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'
import type { useWorkspace } from './workspace'

/**
 * Starts a thread on the host and opens it as soon as it exists: the host sets it up and starts its agent on its own,
 * and the thread shows how that goes (with Try again when it fails), so leaving the screen that asked loses nothing.
 */
export async function beginThread(
  ws: Pick<ReturnType<typeof useWorkspace>, 'refresh' | 'openTask' | 'showTask'>,
  invoke: RamuBridge['invoke'],
  input: CreateTaskInput,
  prompt: string,
  options: {
    settings?: AgentSettings
    context?: FileContext[]
    link?: { repoId: string; url: string; purpose: 'work' | 'review' }
  } = {},
): Promise<string> {
  const { task } = await invoke(
    'thread.begin',
    input,
    undefined,
    prompt,
    options.settings,
    [],
    options.context ?? [],
    options.link,
  )
  // Shown and opened from the host's answer: reading every list again first left the button working under load.
  ws.showTask(task)
  ws.openTask(task.id)
  void ws.refresh().catch(() => {})
  return task.id
}
