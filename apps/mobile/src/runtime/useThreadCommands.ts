import { useEffect, useRef, useState } from 'react'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import { backgroundCommands } from '@ramu/shared/chat/backgroundCommands'
import { useLatestStore, useStoreValue } from './store'
import { providerCommands } from './threadActivity'
import type { Chat } from './types'

type Status = 'loading' | 'ready' | 'offline' | 'error'

export const liveCommand = (command: BackgroundTerminalInfo) =>
  command.state === 'running' || command.state === 'stopping'

/** The thread's own commands still running; how a finished one ended stays in the thread's transcript. */
function running(all: BackgroundTerminalInfo[], taskId: string) {
  if (all.some((row) => row.taskId !== taskId))
    throw new Error('Background command details changed. Refresh before continuing.')
  return all.filter(liveCommand)
}

/** The thread's running background commands as one list, whoever runs them, kept current from its host. */
export function useThreadCommands(chat: Chat) {
  const latest = useLatestStore()
  const hostId = chat.computerId,
    taskId = chat.taskId,
    scope = `${hostId}:${taskId}`
  const online = useStoreValue((store) => store.isOnline(hostId))
  const [list, setList] = useState<{ scope: string; rows: BackgroundTerminalInfo[]; status: Status; error?: string }>({
    scope,
    rows: [],
    status: online ? 'loading' : 'offline',
  })
  // What was last known, which stays listed while the host is away or a read fails.
  const known = useRef<{ scope: string; rows: BackgroundTerminalInfo[] } | null>(null)
  const refresh = useRef<{ scope: string; run: () => Promise<void> } | null>(null)
  useEffect(() => {
    let active = true,
      revision = 0
    let previous = known.current?.scope === scope ? known.current.rows : []
    const load = async () => {
      revision += 1
      const mine = revision
      if (!online) {
        setList({ scope, rows: previous, status: 'offline' })
        return
      }
      setList({ scope, rows: previous, status: 'loading' })
      await latest()
        .invoke(hostId, 'term.background.list', taskId)
        .then((all) => {
          if (!active || mine !== revision) return
          const rows = running(all, taskId)
          previous = rows
          known.current = { scope, rows }
          setList({ scope, rows, status: 'ready' })
        })
        .catch((error: unknown) => {
          if (active && mine === revision)
            setList({
              scope,
              rows: previous,
              status: 'error',
              error: error instanceof Error ? error.message : String(error),
            })
        })
    }
    refresh.current = { scope, run: load }
    void load()
    const off = latest().subscribe(hostId, (channel, value) => {
      if (channel === 'background:connection' || (channel === 'term:changed' && value.taskId === taskId)) void load()
    })
    return () => {
      active = false
      off()
    }
  }, [scope, hostId, taskId, online, latest])
  const current = list.scope === scope
  return {
    commands: backgroundCommands(current ? list.rows : [], providerCommands(chat)),
    status: current ? list.status : 'loading',
    error: current ? list.error : undefined,
    refresh: async () => {
      if (refresh.current?.scope === scope) await refresh.current.run()
    },
  }
}
