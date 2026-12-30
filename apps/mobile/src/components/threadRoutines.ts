import { Alert } from 'react-native'
import { translate, type Language, type TranslationValues } from '@ramu/shared/i18n'
import {
  askToArchive,
  offerResume,
  reopensLine,
  type Archiving,
  type HostCall,
  type RoutineQuestion,
} from '@ramu/shared/chat/threadRoutines'
import { showError } from '../runtime/toast'

interface RoutineStore {
  language: Language
  invoke: (computerId: string, ...call: Parameters<HostCall>) => ReturnType<HostCall>
}
interface HostThread {
  computerId: string
  taskId: string
}
/** `useStore`'s own `invoke` is generic by method; the shared question only names the ones it calls. */
type AnyStore = { language: Language; invoke: unknown }

const ask = (question: RoutineQuestion): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      question.title,
      question.lines.join('\n\n'),
      [
        { text: question.cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: question.confirm, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )

const words =
  ({ language }: AnyStore) =>
  (text: string, values?: TranslationValues) =>
    translate(language, text, values)

/** The threads with their host's calls, one caller for each host so that each is asked once. */
export function threadsWithCalls(store: () => AnyStore, threads: readonly HostThread[]) {
  const calls = new Map<string, HostCall>()
  return threads.map(({ computerId, taskId }) => {
    const call =
      calls.get(computerId) ??
      (((...args: Parameters<HostCall>) => (store() as RoutineStore).invoke(computerId, ...args)) as HostCall)
    calls.set(computerId, call)
    return { call, taskId }
  })
}

/** Archives and brings back threads as the person agreed to it. */
export interface ThreadArchiving {
  archive(thread: HostThread): Promise<unknown>
  undo(thread: HostThread): Promise<unknown>
  pauses: boolean
}

/**
 * Asks before archiving threads whose routines or waits that would stop, once for all of them, as the desktop does.
 * Null when the person keeps the threads.
 */
export async function confirmArchive(
  store: () => AnyStore,
  threads: readonly HostThread[],
): Promise<ThreadArchiving | null> {
  const archiving: Archiving | null = await askToArchive(threadsWithCalls(store, threads), ask, words(store()))
  if (!archiving) return null
  const one = (thread: HostThread) => threadsWithCalls(store, [thread])[0]!
  return {
    pauses: archiving.pauses,
    archive: (thread) => archiving.archive(one(thread)),
    undo: (thread) => archiving.undo(one(thread)),
  }
}

/** Once threads are back from the archive, offers to resume the routines archiving them paused. */
export const offerRoutines = (store: () => AnyStore, threads: readonly HostThread[]): void =>
  void offerResume(threadsWithCalls(store, threads), ask, words(store())).catch((error: unknown) =>
    showError(error instanceof Error ? error.message : String(error)),
  )

/** What the Undo toast says of threads just marked done, with when a routine opens one of them again. */
export async function doneWords(store: () => AnyStore, threads: readonly HostThread[]): Promise<string> {
  const say = words(store())
  const done = threads.length === 1 ? say('Marked done') : say('Marked {0} threads done', { 0: threads.length })
  const reopens = await reopensLine(threadsWithCalls(store, threads), say, store().language)
  return reopens ? `${done}. ${reopens}` : done
}
