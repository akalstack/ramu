import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import {
  COMMAND_POLL_MS,
  NO_COMMAND_READ,
  commandAnswered,
  commandReadFailed,
  type CommandRead,
} from '@ramu/shared/chat/commandRead'
import type { BackgroundTerminalInfo, CommandOutput } from '@ramu/shared/api'
import { terminalLog } from '@ramu/shared/chat/backgroundCommands'
import { useLatestStore, type useStore } from './store'
import { liveCommand } from './useThreadCommands'

/** What the host holds of a command's output, and for one Ramu runs itself how the command stands. */
async function readOutput(
  invoke: ReturnType<typeof useStore>['invoke'],
  command: { computerId: string; sessionId?: string; commandId: string; terminalOf?: string },
): Promise<{ answer: CommandOutput | null; info?: BackgroundTerminalInfo }> {
  const { computerId, sessionId, commandId, terminalOf } = command
  if (!terminalOf) return { answer: await invoke(computerId, 'agent.commandOutput', sessionId!, commandId) }
  const { output, ...info } = await invoke(computerId, 'term.background.inspect', terminalOf, commandId)
  return { answer: { output: terminalLog(output), truncated: info.cursor > output.length }, info }
}

/**
 * What a background command has printed: read when it opens, every two seconds while it runs and the app is in front,
 * and once more when it ends. Nothing is read while it is closed.
 */
export function useCommandOutput({
  computerId,
  sessionId,
  commandId,
  terminalOf,
  running,
  online,
}: {
  computerId: string
  sessionId: string | undefined
  /** Null while closed. */
  commandId: string | null
  /** The thread of a command Ramu runs itself; the host says how that one stands with its output. */
  terminalOf?: string
  running: boolean
  online: boolean
}): { read: CommandRead; terminal: BackgroundTerminalInfo | null; retry: () => void } {
  const store = useLatestStore()
  const key = `${computerId}:${sessionId}:${commandId}`
  const [state, setState] = useState({ key, read: NO_COMMAND_READ })
  const [terminal, setTerminal] = useState<BackgroundTerminalInfo | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!commandId || !online || (!sessionId && !terminalOf)) return
    let active = true
    let goesOn = running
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
      try {
        const next = await readOutput(store().invoke, { computerId, sessionId, commandId, terminalOf })
        if (active) {
          if (next.info) {
            goesOn = liveCommand(next.info)
            setTerminal(next.info)
          }
          change((before) => commandAnswered(before, next.answer))
        }
      } catch {
        if (active) change(commandReadFailed)
      }
      reading = false
      clearTimeout(timer)
      if (active && goesOn && AppState.currentState === 'active') timer = setTimeout(() => void load(), COMMAND_POLL_MS)
    }
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'active' && goesOn) void load()
      else clearTimeout(timer)
    })
    void load()
    return () => {
      active = false
      clearTimeout(timer)
      listener.remove()
    }
  }, [store, key, computerId, sessionId, commandId, terminalOf, running, online, attempt])
  return {
    read: state.key === key ? state.read : NO_COMMAND_READ,
    terminal: terminal?.id === commandId ? terminal : null,
    retry: () => setAttempt((count) => count + 1),
  }
}
