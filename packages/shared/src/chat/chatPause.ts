import type { RamuMethods } from '../api'
import { translate, type Language } from '../i18n'
import { isUnknownMethodError } from './bulkModelChange'

/** A thread started on a linked host that pausing its chat could not stop. */
export interface StillRunning {
  title: string
  host: string
}

/** Where a person can pause a project: its menu, or the button over its threads. */
export type PauseButton = 'menu' | 'threads'

export interface PausedBy {
  /** The name of the device it was paused from. */
  device?: string
  /** Absent from an app before it said so. */
  button?: PauseButton
}

export interface PauseState {
  paused: boolean
  /** When it was paused and by whom; absent from an older host, and on a pause older than the record of it. */
  at?: number
  by?: PausedBy
  /** What keeps running all the same, named so the person is not told everything stopped when it did not. */
  running: StillRunning[]
}

type Invoke = <M extends 'chats.pause' | 'chats.pauseFrom'>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<PauseState>

/** Pauses a project and tells its host which button did it; a host from before it kept that is asked the old way. */
export async function pauseProject(invoke: Invoke, taskId: string, button: PauseButton): Promise<PauseState> {
  try {
    return await invoke('chats.pauseFrom', taskId, button)
  } catch (error) {
    if (!isUnknownMethodError(error)) throw error
    return invoke('chats.pause', taskId)
  }
}

/** Who paused it and when, such as "Paused from iPhone at 19:32"; empty where the host kept no record of it. */
export function pausedByLine({ at, by }: Pick<PauseState, 'at' | 'by'>, language: Language, now = Date.now()): string {
  if (!at || !by) return ''
  const date = new Date(at)
  const today = date.toDateString() === new Date(now).toDateString()
  const when = date.toLocaleString(language === 'id' ? 'id-ID' : undefined, {
    ...(today ? {} : { day: 'numeric', month: 'short' }),
    hour: 'numeric',
    minute: '2-digit',
  })
  return by.device
    ? translate(language, 'Paused from {0} at {1}', { 0: by.device, 1: when })
    : translate(language, 'Paused at {0}', { 0: when })
}
