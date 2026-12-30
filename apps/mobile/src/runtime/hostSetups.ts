// What Customize has on each connected host, read side by side: a host that is slow or fails keeps nothing of the others
// from showing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { carryChanges, type CustomizeCall } from '@ramu/shared/customizeActions'
import type { CustomizeKind, HostSetup } from '@ramu/shared/customizeList'
import { messageOf } from './customize'
import { saysChanged } from './hostSubscription'
import { useStore } from './store'

type Read = { setup?: HostSetup; error?: string }

/** One host's calls, for the actions both apps share. */
export function useCallOf() {
  const store = useStore()
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  }, [store])
  return useCallback(
    (hostId: string): CustomizeCall =>
      (method, ...args) =>
        latest.current.invoke(hostId, method, ...args),
    [],
  )
}

/** Reads what one kind's list needs, and no more: a phone may be on a slow connection. */
export function useHostSetups(kind: CustomizeKind, hostIds: readonly string[]) {
  const store = useStore()
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  }, [store])
  const [reads, setReads] = useState<Record<string, Read>>({})
  const rounds = useRef<Record<string, number>>({})
  const read = useCallback(
    (hostId: string) => {
      const round = (rounds.current[hostId] ?? 0) + 1
      rounds.current[hostId] = round
      const { invoke } = latest.current
      const list =
        kind === 'connector'
          ? invoke(hostId, 'connectors.list').then((connectors) => ({ connectors }))
          : kind === 'plugin'
            ? invoke(hostId, 'plugins.installed').then((plugins) => ({ plugins }))
            : kind === 'skill'
              ? invoke(hostId, 'learning.get').then(({ skills }) => ({ skills }))
              : Promise.resolve({})
      void Promise.all([
        list,
        invoke(hostId, 'mcpConnectors.status'),
        // A host too old to answer is still listed; it only cannot be given anything.
        invoke(hostId, 'toolSync.status').catch(() => undefined),
      ])
        .then(
          ([lists, mcp, sync]): Read => ({ setup: { hostId, mcp, ...lists, ...(sync ? { sync } : {}) } }),
          (reason: unknown): Read => ({ error: messageOf(reason) }),
        )
        .then((next) => {
          if (rounds.current[hostId] !== round) return
          // What was read before stays on screen when a later read fails.
          setReads((all) => (next.error && all[hostId]?.setup ? all : { ...all, [hostId]: next }))
        })
    },
    [kind],
  )
  const listed = hostIds.join(',')
  useEffect(() => {
    const stops = listed
      .split(',')
      .filter(Boolean)
      .map((hostId) => {
        read(hostId)
        return latest.current.subscribe(hostId, (...[channel]) => {
          if (saysChanged(channel, 'connectors:changed', 'mcp:changed', 'memory:changed', 'toolSync:changed'))
            read(hostId)
        })
      })
    return () => stops.forEach((stop) => stop())
  }, [listed, read])
  const setups = hostIds.flatMap((hostId) => reads[hostId]?.setup ?? [])

  // A change kept for a host that is back goes there now rather than with the hosts' own next round.
  const callOf = useCallOf()
  const carrying = useRef(false)
  const pairs = setups.flatMap((from) => setups.filter((to) => to !== from).map((to) => ({ from, to })))
  const due = pairs.filter(({ from, to }) => {
    const durable = store.computers.find((computer) => computer.id === to.hostId)?.hostId
    return (
      !!durable &&
      from.sync?.pending?.some((change) => change.to.hostId === durable && (to.sync?.asked || change.want.do === 'add'))
    )
  })
  const dueKey = due.map(({ from, to }) => `${from.hostId}>${to.hostId}`).join(',')
  const handOver = useRef(due)
  const newest = useRef(dueKey)
  useEffect(() => {
    handOver.current = due
    newest.current = dueKey
  })
  const [again, setAgain] = useState(0)
  useEffect(() => {
    if (!dueKey || carrying.current) return
    carrying.current = true
    void Promise.allSettled(
      handOver.current.map(({ from, to }) =>
        carryChanges(
          callOf,
          { id: from.hostId, pending: from.sync?.pending },
          {
            id: to.hostId,
            hostId: latest.current.computers.find((computer) => computer.id === to.hostId)?.hostId,
            asked: to.sync?.asked,
          },
        ),
      ),
    ).then(() => {
      carrying.current = false
      // Another host came back meanwhile. One that refused waits for the hosts' own next round.
      if (newest.current !== dueKey) setAgain((round) => round + 1)
    })
  }, [callOf, dueKey, again])

  return {
    setups,
    reload: read,
    loading: hostIds.some((hostId) => !reads[hostId]),
    failed: hostIds.flatMap((hostId) => {
      const error = reads[hostId]?.error
      return error ? [{ hostId, error }] : []
    }),
  }
}
