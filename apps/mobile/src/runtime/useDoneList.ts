import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { doneShows, type DonePart, type FoldChoice } from '@ramu/shared/chat/threadFold'
import { DonePager, donePart, type DoneFilter, type DoneRow } from '@ramu/shared/donePages'
import { hostAwayNow } from '@ramu/shared/offlineHosts'
import { useLatestStore, useStoreFields } from './store'
import type { Chat } from './types'

type Row = DoneRow & { chat: Chat }

/**
 * A list's done threads across hosts, a step at a time (`DonePager`), as on the desktop. `key` names what the list
 * shows: it starts from its newest again when that changes.
 */
export function useDoneList({
  key,
  hosts,
  threads,
  choice,
  filterOf,
}: {
  key: string
  hosts: readonly string[]
  /** The done threads of the list this phone holds, in any order. */
  threads: readonly Chat[]
  choice: FoldChoice
  filterOf: (host: string) => DoneFilter
}): {
  part: DonePart<Chat>
  /** Names of the hosts whose older done threads are missing for now. */
  missing: string[]
  more: () => void
} {
  const { chats, bases, computers } = useStoreFields((store) => ({
    chats: store.chats,
    bases: store.doneBases,
    computers: store.computers,
  }))
  const store = useLatestStore()
  const filter = useRef(filterOf)
  useEffect(() => {
    filter.current = filterOf
  })
  const pager = useMemo(
    () => new DonePager<Row>((host, cursor, limit) => store().readDone(host, cursor, limit, filter.current(host))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new pager for each thing the list shows
    [key, store],
  )
  const version = useSyncExternalStore(pager.subscribe, pager.state, pager.state)
  const shownHosts = hosts.join('\n')
  const input = useMemo(() => {
    const held = new Map<string, Set<string>>()
    for (const chat of chats) {
      const ids = held.get(chat.computerId)
      if (ids) ids.add(chat.taskId)
      else held.set(chat.computerId, new Set([chat.taskId]))
    }
    return {
      rows: threads.map((chat): Row => ({ host: chat.computerId, id: chat.taskId, doneAt: chat.doneAt!, chat })),
      hosts: (shownHosts ? shownHosts.split('\n') : []).map((id) => ({
        id,
        base: bases[id],
        away: !bases[id] || computers.find((computer) => computer.id === id)?.status !== 'online',
        size: held.get(id)?.size ?? 0,
      })),
      holds: (host: string, id: string) => !!held.get(host)?.has(id),
    }
  }, [chats, threads, bases, computers, shownHosts])
  const drawn = useMemo(() => {
    const view = pager.view({ ...input, open: true })
    return { part: donePart(view, (row) => row.chat), missing: view.missing }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` moves whenever what the pager shows may
  }, [pager, input, version])
  const open = doneShows(choice, drawn.part.total)
  useEffect(() => pager.update({ ...input, open }), [pager, input, open])
  useEffect(() => () => pager.dispose(), [pager])
  const missing = open
    ? computers.filter((host) => drawn.missing.includes(host.id) && (bases[host.id] || hostAwayNow(host)))
    : []
  const names = missing.map(({ name }) => name).join('\n')
  return {
    part: drawn.part,
    missing: useMemo(() => (names ? names.split('\n') : []), [names]),
    more: pager.more,
  }
}
