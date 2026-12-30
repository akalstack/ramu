/**
 * **Delete all** on the Archived page. The client reads which threads are archived, the person confirms that set, and
 * each host deletes its own in one job that goes on without the client. Nothing is forced: a thread a single delete
 * would refuse, or one holding work that is not committed and pushed, stays.
 */

/** A thread as it was archived when the person confirmed; one archived again since is a different one. */
export interface ArchivedRef {
  id: string
  archivedAt: number | null
}

/** The most threads one call may name. */
export const ARCHIVED_DELETE_MAX = 20_000

/** Why a thread stayed. */
export type ArchivedKeptReason = 'uncommitted' | 'unpushed' | 'keep' | 'working' | 'command' | 'refused'

/** A host's job: how far it is, and what it deleted and kept. */
export interface ArchivedDeletion {
  running: boolean
  total: number
  handled: number
  deleted: number
  kept: Partial<Record<ArchivedKeptReason, number>>
  /** Unarchived, or archived again, after the person confirmed: not theirs to delete any more. */
  left: number
}

type Say = (text: string, values?: Record<string, string | number>) => string
type Invoke = (host: string, method: string, ...args: unknown[]) => Promise<unknown>

export interface DeletionHost {
  id: string
  name: string
  /** `unread`: not reached yet, though it may be in a moment. */
  state: 'online' | 'offline' | 'viewer' | 'unread'
}

/** What the person is asked to confirm: the exact threads per host, and the hosts left out. */
export interface DeletionPlan {
  hosts: { id: string; name: string; refs: ArchivedRef[] }[]
  total: number
  skipped: { name: string; why: 'offline' | 'viewer' | 'update' | 'unread' }[]
}

const text = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function planArchivedDeletion(
  hosts: readonly DeletionHost[],
  invoke: Invoke,
  /** A thread already on its way out here, such as one whose single delete still shows its Undo. */
  skip: (host: string, taskId: string) => boolean = () => false,
): Promise<DeletionPlan> {
  const skipped: DeletionPlan['skipped'] = []
  const read = await Promise.all(
    hosts.map(async (host) => {
      if (host.state !== 'online') {
        skipped.push({ name: host.name, why: host.state })
        return null
      }
      try {
        const all = (await invoke(host.id, 'tasks.archivedRefs')) as ArchivedRef[]
        const refs = all.filter((ref) => !skip(host.id, ref.id))
        return refs.length ? { id: host.id, name: host.name, refs } : null
      } catch (error) {
        const message = text(error)
        const why = /\bUnknown method\b/.test(message) ? 'update' : /\bviewer\b/i.test(message) ? 'viewer' : 'unread'
        skipped.push({ name: host.name, why })
        return null
      }
    }),
  )
  const planned = read.filter((host) => host !== null)
  return { hosts: planned, total: planned.reduce((sum, host) => sum + host.refs.length, 0), skipped }
}

export const deletionTitle = (total: number, say: Say) =>
  total === 1
    ? say('Delete 1 archived project or thread?')
    : say('Delete {0} archived projects and threads?', { 0: total })

/** The confirmation's text, one paragraph per entry. `many` names each host and its share. */
export function deletionNotes(plan: DeletionPlan, many: boolean, say: Say): string[] {
  const why = {
    offline: '{0} is offline and is skipped.',
    viewer: 'This device can only view {0}, so it is skipped.',
    update: 'Update Ramu on {0} to delete everything there at once. It is skipped.',
    unread: 'Couldn’t read {0}. It is skipped.',
  }
  return [
    ...(plan.total
      ? [
          say('Their transcripts are removed for good. This cannot be undone.'),
          say('Threads with uncommitted or unpushed work, and those you chose to keep, stay.'),
        ]
      : [say('Nothing can be deleted right now.')]),
    ...(many ? plan.hosts.map((host) => say('{0}: {1}', { 0: host.name, 1: host.refs.length })) : []),
    ...plan.skipped.map((host) => say(why[host.why], { 0: host.name })),
  ]
}

/** One run as a client follows it, summed over its hosts. */
export interface DeletionRun extends ArchivedDeletion {
  /** Hosts that did not take the request. */
  failed: string[]
  /** Hosts that stopped answering; what they had started goes on there. */
  lost: string[]
}

const KEPT_TEXT: Record<ArchivedKeptReason, [one: string, more: string]> = {
  uncommitted: ['1 was kept because it has uncommitted work.', '{0} were kept because they have uncommitted work.'],
  unpushed: ['1 was kept because it has unpushed commits.', '{0} were kept because they have unpushed commits.'],
  keep: ['1 was kept because you chose to keep it.', '{0} were kept because you chose to keep them.'],
  working: ['1 was kept because its agent is still working.', '{0} were kept because their agents are still working.'],
  command: [
    '1 was kept because it still has a background command.',
    '{0} were kept because they still have background commands.',
  ],
  refused: [
    '1 was kept because the host could not delete it.',
    '{0} were kept because the host could not delete them.',
  ],
}

/** The progress line while a run goes, and what it did once over. */
export function deletionLines(run: DeletionRun, say: Say): string[] {
  if (run.running) return [say('Deleting {0} of {1}…', { 0: Math.min(run.handled + 1, run.total), 1: run.total })]
  return [
    say('Deleted {0}.', { 0: run.deleted }),
    ...(Object.entries(run.kept) as [ArchivedKeptReason, number][]).map(([reason, count]) =>
      say(KEPT_TEXT[reason][count === 1 ? 0 : 1], { 0: count }),
    ),
    ...(run.left
      ? [
          say(
            run.left === 1
              ? '1 was left alone because it is no longer archived.'
              : '{0} were left alone because they are no longer archived.',
            { 0: run.left },
          ),
        ]
      : []),
    ...run.failed.map((name) => say('Couldn’t start deleting on {0}.', { 0: name })),
    ...run.lost.map((name) => say('Lost contact with {0}. Look here again to see what is left.', { 0: name })),
  ]
}

const POLL_MS = 1000
/** About half a minute of silence before a host is given up on. */
const MISSES = 30

/**
 * The runs a device follows. Kept outside the page, so leaving it loses nothing; the work itself is on the hosts, so a
 * phone that sleeps only stops watching.
 */
export function createDeletionTracker(
  wait: () => Promise<unknown> = () => new Promise((resolve) => setTimeout(resolve, POLL_MS)),
) {
  let run: DeletionRun | null = null
  const hosts = new Map<string, ArchivedDeletion>()
  const listeners = new Set<() => void>()
  let following = 0

  const publish = (change: Partial<DeletionRun> = {}) => {
    const all = [...hosts.values()]
    const sum = (pick: (state: ArchivedDeletion) => number) => all.reduce((total, state) => total + pick(state), 0)
    const kept: ArchivedDeletion['kept'] = {}
    for (const state of all)
      for (const [reason, count] of Object.entries(state.kept) as [ArchivedKeptReason, number][])
        kept[reason] = (kept[reason] ?? 0) + count
    run = {
      failed: run?.failed ?? [],
      lost: run?.lost ?? [],
      ...change,
      running: following > 0,
      total: sum((state) => state.total),
      handled: sum((state) => state.handled),
      deleted: sum((state) => state.deleted),
      left: sum((state) => state.left),
      kept,
    }
    for (const listener of listeners) listener()
  }
  const reset = () => {
    if (following) return
    run = null
    hosts.clear()
  }
  const watch = async (host: { id: string; name: string }, invoke: Invoke) => {
    let misses = 0
    while (hosts.get(host.id)?.running) {
      await wait()
      let state: ArchivedDeletion | null
      try {
        state = (await invoke(host.id, 'tasks.archivedDeletion')) as ArchivedDeletion | null
      } catch {
        if (++misses < MISSES) continue
        state = null
      }
      // No answer, or a host that restarted and no longer has the job.
      if (!state) return publish({ lost: [...(run?.lost ?? []), host.name] })
      misses = 0
      hosts.set(host.id, state)
      publish()
    }
  }
  const followHost = async (host: { id: string; name: string }, invoke: Invoke) => {
    try {
      await watch(host, invoke)
    } finally {
      following--
      publish()
    }
  }

  return {
    get: () => run,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Forgets a finished run once its result has been seen. */
    clear() {
      if (!run || following) return
      reset()
      for (const listener of listeners) listener()
    },
    /** Sends the confirmed plan and follows it to the end. */
    async start(plan: DeletionPlan, invoke: Invoke) {
      reset()
      await Promise.all(
        plan.hosts.map(async (host) => {
          following++
          hosts.set(host.id, { running: true, total: host.refs.length, handled: 0, deleted: 0, kept: {}, left: 0 })
          publish()
          try {
            hosts.set(host.id, (await invoke(host.id, 'tasks.deleteArchived', host.refs)) as ArchivedDeletion)
          } catch {
            hosts.delete(host.id)
            following--
            return publish({ failed: [...(run?.failed ?? []), host.name] })
          }
          publish()
          await followHost(host, invoke)
        }),
      )
    },
    /** Picks up a job already going on a host: started on another device, or before this app was opened. */
    async attach(host: { id: string; name: string }, invoke: Invoke) {
      if (hosts.get(host.id)?.running) return
      const state = (await invoke(host.id, 'tasks.archivedDeletion').catch(() => null)) as ArchivedDeletion | null
      if (!state?.running || hosts.get(host.id)?.running) return
      reset()
      following++
      hosts.set(host.id, state)
      publish()
      await followHost(host, invoke)
    },
  }
}
