import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import {
  COMMAND_POLL_MS,
  NO_COMMAND_READ,
  commandAnswered,
  commandReadFailed,
  type CommandRead,
} from '@ramu/shared/chat/commandRead'
import { useLatestStore } from './store'

/**
 * What a background command has printed: read when it opens, every two seconds while it runs and the app is in front,
 * and once more when it ends. Nothing is read while it is closed.
 */
export function useCommandOutput({
  computerId,
  sessionId,
  commandId,
  running,
  online,
}: {
  computerId: string
  sessionId: string | undefined
  /** Null while closed. */
  commandId: string | null
  running: boolean
  online: boolean
}): { read: CommandRead; retry: () => void } {
  const store = useLatestStore()
  const key = `${computerId}:${sessionId}:${commandId}`
  const [state, setState] = useState({ key, read: NO_COMMAND_READ })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!commandId || !sessionId || !online) return
    let active = true
    let reading = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const change = (next: (before: CommandRead) => CommandRead) =>
      setState((current) => {
        const before = current.key === key ? current.read : NO_COMMAND_READ
        const read = next(before)
        return current.key === key && read === before ? current : { key, read }
      })
    const load = async () => {
      if (reading) return
      reading = true
      let again = running
      try {
        const answer = await store().invoke(computerId, 'agent.commandOutput', sessionId, commandId)
        if (active) change((before) => commandAnswered(before, answer))
      } catch (error) {
        if (active) change((before) => commandReadFailed(before, error))
        again &&= commandReadFailed(NO_COMMAND_READ, error).problem !== 'unsupported'
      }
      reading = false
      clearTimeout(timer)
      if (active && again && AppState.currentState === 'active') timer = setTimeout(() => void load(), COMMAND_POLL_MS)
    }
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'active' && running) void load()
      else clearTimeout(timer)
    })
    void load()
    return () => {
      active = false
      clearTimeout(timer)
      listener.remove()
    }
  }, [store, key, computerId, sessionId, commandId, running, online, attempt])
  return { read: state.key === key ? state.read : NO_COMMAND_READ, retry: () => setAttempt((count) => count + 1) }
}
