import { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react'
import { AppState } from 'react-native'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import { threadScreens } from '@ramu/shared/computerStatus'
import { useStore } from './store'

/** How often hosts are asked for computer sessions while one is on, and while none is. */
const COMPUTER_SESSION_POLL_MS = 2000
const COMPUTER_IDLE_POLL_MS = 15_000

type Sessions = Record<string, (ComputerSessionSummary & { threadId: string; testDevice?: ComputerSessionSummary })[]>
const Context = createContext<{ sessions: Sessions; refresh(host: string): Promise<void> } | null>(null)

/** One metadata poll per connected owner host, shared by every visible thread row. Never captures a screen. */
export function ComputerUseProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  const io = useRef(store)
  io.current = store
  const [sessions, setSessions] = useState<Sessions>({})
  const hosts = store.computers
    .filter((host) => host.status === 'online' && host.access !== 'viewer')
    .map((host) => host.id)
  const key = JSON.stringify(hosts)
  const refresh = useCallback(async (host: string) => {
    const next = await io.current.invoke(host, 'computer.sessions')
    setSessions((previous) =>
      JSON.stringify(previous[host]) === JSON.stringify(next) ? previous : { ...previous, [host]: next },
    )
  }, [])
  const value = useMemo(() => ({ sessions, refresh }), [sessions, refresh])
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  useEffect(() => {
    let active = true
    const pending = new Set<string>()
    const load = async () => {
      if (AppState.currentState !== 'active') return
      await Promise.all(
        hosts.map(async (host) => {
          if (pending.has(host)) return
          pending.add(host)
          try {
            const next = await io.current.invoke(host, 'computer.sessions')
            if (active)
              setSessions((previous) =>
                JSON.stringify(previous[host]) === JSON.stringify(next) ? previous : { ...previous, [host]: next },
              )
          } catch {
            /* Older/offline hosts do not advertise access they cannot confirm. */
          } finally {
            pending.delete(host)
          }
        }),
      )
    }
    // Every 2 s while a session is on, so its controls follow it; otherwise every 15 s, since the phone's radio never
    // rested under a 2 s poll of every host. A session an agent starts is read at once: a thread re-reads on the
    // agent's computer tool calls.
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = () => {
      const busy = Object.values(sessionsRef.current).some((list) => list.length > 0)
      timer = setTimeout(
        () => void load().finally(() => active && next()),
        busy ? COMPUTER_SESSION_POLL_MS : COMPUTER_IDLE_POLL_MS,
      )
    }
    void load().finally(() => active && next())
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load()
    })
    return () => {
      active = false
      clearTimeout(timer)
      subscription.remove()
    }
    // Only connection membership restarts polling; the current store stays in the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** The thread's screens in use: its computer, its own test device, or both. */
export function useComputerUse(host: string, thread: string) {
  const context = useContext(Context)
  const session = context?.sessions[host]?.find((entry) => entry.threadId === thread)
  return {
    screens: threadScreens(session, session?.testDevice),
    refresh: () => context?.refresh(host),
  }
}
