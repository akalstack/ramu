import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { doneShows, type DonePart, type FoldChoice } from '@ramu/shared/chat/threadFold'
import type { PlacedThread } from '@ramu/shared/chat/threadBoard'
import { DonePager, donePart, type DoneFilter, type DoneRow } from '@ramu/shared/donePages'
import { doneOrder } from '@ramu/shared/doneThreads'
import type { Task } from '@ramu/shared/types'
import { useHandler } from '../lib/steadyProps'
import { useComputers } from '../workspace/computers'
import type { WorkspaceApi } from '../workspace/workspace'

/** A search is typed a letter at a time; the hosts are asked once it rests. */
const TYPING_MS = 250

type Row = DoneRow & { thread: PlacedThread<Task> }

export interface DoneList {
  part: DonePart<PlacedThread<Task>>
  /** Names of the hosts whose older done threads are missing for now. */
  missing: string[]
  more: () => void
}

/**
 * A list's done threads across hosts, a step at a time (`DonePager`). `key` names what the list shows: it starts from
 * its newest again when that changes. `paged` false lists only what this window holds.
 */
export function useDoneList({
  key,
  hosts,
  stores,
  threads,
  choice,
  filterOf,
  typing = false,
  paged = true,
}: {
  key: string
  hosts: readonly string[]
  /** Each host's store while it is loaded, of the same moment as `threads`. */
  stores: readonly (WorkspaceApi | null)[]
  /** The done threads of the list this window holds, in any order. */
  threads: readonly PlacedThread<Task>[]
  choice: FoldChoice
  filterOf: (host: string) => DoneFilter
  typing?: boolean
  paged?: boolean
}): DoneList {
  const computers = useComputers()?.computers ?? []
  const latest = useRef({ hosts, stores })
  useEffect(() => {
    latest.current = { hosts, stores }
  })
  const filter = useHandler(filterOf)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new pager for each thing the list shows
  const pager = useMemo(() => newPager(latest, filter), [key, filter])
  useSyncExternalStore(pager.subscribe, pager.state, pager.state)
  const rows = threads.map((thread): Row => ({
    host: thread.host,
    id: thread.task.id,
    doneAt: thread.task.doneAt!,
    thread,
  }))
  // As they are now, with the rows drawn from them.
  const held = stores.map((store) => store?.tasks)
  const input = {
    rows,
    hosts: hosts.map((id, index) => {
      const store = stores[index]
      return {
        id,
        base: store?.heldDone,
        away: !store?.heldDone || computers.find((computer) => computer.id === id)?.status === 'offline',
        size: store?.tasks.length ?? 0,
      }
    }),
    holds: (host: string, id: string) => !!held[hosts.indexOf(host)]?.some((task) => task.id === id),
  }
  const view = pager.view({ ...input, open: true })
  const open = doneShows(choice, view.total)
  const [rested, setRested] = useState<unknown>(null)
  useEffect(() => {
    if (!typing) return
    const timer = setTimeout(() => setRested(pager), TYPING_MS)
    return () => clearTimeout(timer)
  }, [pager, typing])
  useEffect(() => {
    if (paged && (!typing || rested === pager)) pager.update({ ...input, open })
  })
  useEffect(() => () => pager.dispose(), [pager])
  if (!paged) {
    const held = rows.sort(doneOrder).map((row) => row.thread)
    return { part: { rows: held, total: held.length, exact: true, line: null }, missing: [], more: pager.more }
  }
  return {
    part: donePart(view, (row) => row.thread),
    missing: open
      ? computers.flatMap(({ id, name, status }) =>
          view.missing.includes(id) && (status === 'offline' || stores[hosts.indexOf(id)]?.heldDone) ? [name] : [],
        )
      : [],
    more: pager.more,
  }
}

function newPager(
  latest: { current: { hosts: readonly string[]; stores: readonly (WorkspaceApi | null)[] } },
  filterOf: (host: string) => DoneFilter,
) {
  return new DonePager<Row>((host, cursor, limit) => {
    const { hosts, stores } = latest.current
    const store = stores[hosts.indexOf(host)]
    return store ? store.readDone(cursor, limit, filterOf(host)) : Promise.reject(new Error('Host not loaded'))
  })
}
