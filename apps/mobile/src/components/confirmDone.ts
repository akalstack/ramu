import { Alert } from 'react-native'
import { combinedImpact, doneStopsWork, markDoneArgs, type ThreadDoneImpact } from '@ramu/shared/chat/threadDone'
import type { RamuMethods } from '@ramu/shared/api'

type Invoke = <M extends keyof RamuMethods>(
  computerId: string,
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>

const NOTHING_RUNNING: ThreadDoneImpact = {
  commands: 0,
  helpers: 0,
  computer: false,
  browserTabs: 0,
  servers: 0,
  turn: false,
}

/**
 * Asks before marking threads done when that would stop running work, as the desktop does: done stops a thread's
 * background commands (and the servers they run), servers it left running, its agent's turn, its working helpers,
 * computer use and browser tabs. Resolves with each thread's `tasks.done` arguments when there is nothing to stop or the
 * person agrees; null keeps everything running and the threads open.
 */
export async function confirmDone(
  invoke: Invoke,
  say: (text: string, values?: Record<string, string | number>) => string,
  threads: { computerId: string; taskId: string }[],
): Promise<((taskId: string) => [string, boolean, boolean?]) | null> {
  const impacts = await Promise.all(
    threads.map(({ computerId, taskId }) =>
      // A host that cannot answer is marked done without asking.
      invoke(computerId, 'tasks.doneImpact', taskId).catch(() => NOTHING_RUNNING),
    ),
  )
  const args = (taskId: string) =>
    markDoneArgs(taskId, impacts[threads.findIndex((thread) => thread.taskId === taskId)] ?? NOTHING_RUNNING)
  const impact = combinedImpact(impacts)
  if (!doneStopsWork(impact)) return args
  const lines = [
    impact.turn ? `• ${say('The agent, which is still working')}` : '',
    impact.commands ? `• ${say('{0} background commands, with any servers they run', { 0: impact.commands })}` : '',
    impact.helpers ? `• ${say('{0} helper agents still working', { 0: impact.helpers })}` : '',
    impact.computer ? `• ${say('Using the computer')}` : '',
    impact.browserTabs ? `• ${say('{0} browser tabs', { 0: impact.browserTabs })}` : '',
    impact.servers ? `• ${say('{0} servers left running', { 0: impact.servers })}` : '',
  ].filter(Boolean)
  return new Promise((resolve) =>
    Alert.alert(
      say('Stop running work and mark done?'),
      [
        say('Marking this done stops:'),
        ...lines,
        '',
        say('Reopening the thread later starts the work again as it needs.'),
      ].join('\n'),
      [
        { text: say('Cancel'), style: 'cancel', onPress: () => resolve(null) },
        { text: say('Stop and mark done'), style: 'destructive', onPress: () => resolve(args) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    ),
  )
}
