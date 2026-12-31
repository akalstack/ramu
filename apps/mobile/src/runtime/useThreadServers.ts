import { useEffect, useRef, useState } from 'react'
import { threadServerGroups } from '@ramu/shared/resources'
import { serverUrl, type ThreadServer } from '@ramu/shared/servers'
import { useLatestStore, useStoreValue } from './store'
import type { Chat } from './types'

/**
 * How often the thread's servers are read. Every few seconds only while the person has the list open: a request that
 * often, for as long as a thread is on screen, keeps a phone's radio awake and the phone warm. A working thread, where
 * a server may start, is read now and then, and a resting one rarely.
 */
export const pollEvery = (open: boolean, running: boolean): number => (open ? 3000 : running ? 20_000 : 60_000)

/** "localhost:3000", as the person would type it. */
export const serverAddress = (server: Pick<ThreadServer, 'port' | 'host'>) => serverUrl(server).replace('http://', '')

const serverKey = (server: ThreadServer) => `${server.pid}:${server.port}`

/**
 * What a thread's work is listening on, for the row above the composer and the sheet it opens. Read only while the
 * thread is on screen; a view-only device neither reads nor stops them. `commands` names the thread's running commands,
 * since one that starts or ends may bring or take a server with it.
 */
export function useThreadServers(chat: Chat, open: boolean, commands: string) {
  const hostId = chat.computerId
  const taskId = chat.taskId
  const online = useStoreValue((store) => store.isOnline(hostId))
  const owner = useStoreValue(
    (store) => store.computers.find((computer) => computer.id === hostId)?.access !== 'viewer',
  )
  const latest = useLatestStore()
  const pace = pollEvery(open, chat.status === 'running')
  const every = useRef(pace)
  useEffect(() => {
    every.current = pace
  }, [pace])
  const readNow = useRef<(() => void) | null>(null)
  const [all, setAll] = useState<ThreadServer[]>([])
  const [stopping, setStopping] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setAll([])
    if (!online || !owner || !taskId) return
    let active = true
    // A read a busy host has not answered by the next poll is left to finish rather than asked for again.
    let reading = false
    const read = () => {
      if (reading) return
      reading = true
      void latest()
        .invoke(hostId, 'servers.list', taskId)
        .then(
          (list) => {
            if (active) setAll(list.filter((server) => server.taskId === taskId))
          },
          // A host without the call, or a read that failed, shows nothing rather than a stale list.
          () => {
            if (active) setAll([])
          },
        )
        .finally(() => (reading = false))
    }
    read()
    readNow.current = read
    // Rescheduled each time, so the pace follows the sheet opening and the thread starting or resting.
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(() => {
        read()
        next()
      }, every.current)
    }
    next()
    return () => {
      active = false
      readNow.current = null
      clearTimeout(timer)
    }
  }, [hostId, taskId, online, owner, latest])
  // Opening the list, or a command starting or ending, reads it at once rather than at the slower pace it was on.
  useEffect(() => {
    readNow.current?.()
  }, [open, commands])
  const stop = (server: ThreadServer) => {
    setStopping(serverKey(server))
    setError(null)
    void latest()
      .invoke(hostId, 'servers.stop', server.taskId, server.pid, server.port)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => {
        setStopping(null)
        readNow.current?.()
      })
  }
  // A build's own processes are not servers to open: they stand under their build, and Ramu stops them once the thread
  // rests.
  const { servers, daemons: helpers } = threadServerGroups(all)
  return {
    servers,
    helpers,
    stopping: stopping !== null,
    isStopping: (server: ThreadServer) => stopping === serverKey(server),
    error,
    stop,
  }
}
