/** Files the person staged or unstaged that the host has not shown in a read yet. */
export interface StagedMove {
  paths: readonly string[]
  staged: boolean
}

/** The files as the host last listed them, with those moves made: a file's two rows become the one it is moved to. */
export function withMoves<F extends { path: string; staged: boolean | 'all' }>(
  files: F[],
  moves: readonly StagedMove[],
): F[] {
  return moves.reduce((shown, { paths, staged }) => {
    const moving = new Set(paths)
    const there = new Set(shown.filter((file) => file.staged === staged).map((file) => file.path))
    return shown.flatMap((file) => {
      if (!moving.has(file.path) || file.staged === staged) return [file]
      return there.has(file.path) ? [] : [{ ...file, staged }]
    })
  }, files)
}

export interface Staging {
  moves: readonly StagedMove[]
  /**
   * What shows as staged is what the host said after the last change. While false nothing may be committed: the host may
   * still refuse a move, or its answer was lost with the connection.
   */
  settled: boolean
}

export type StagingQueue = ReturnType<typeof stagingQueue>

/**
 * Stages and unstages one repository's files, one change after the other, each shown at once. A refused one is taken back
 * with its reason, and the rest stay until the host's files were read again after the last.
 */
export function stagingQueue(host: {
  send: (paths: readonly string[], staged: boolean) => Promise<unknown>
  refused: (error: unknown) => void
}) {
  let now: Staging = { moves: [], settled: true }
  let waiting = 0
  let reads = 0
  let last = Promise.resolve()
  let screen: (() => Promise<unknown>) | null = null
  const listeners = new Set<() => void>()
  const show = (next: Staging) => {
    now = next
    for (const listener of listeners) listener()
  }
  const read = async () => {
    const mine = ++reads
    const shown = now.moves
    try {
      if (!screen) return
      await screen()
    } catch {
      return
    }
    // One made while it was read may be missing from its answer; the read after that one decides.
    if (waiting || mine !== reads || now.settled) return
    show({ moves: now.moves.filter((move) => !shown.includes(move)), settled: true })
  }
  const queue = {
    now: () => now,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** The open screen's way to read the files again, which rejects when it could not; one left unsettled is read now. */
    readWith(files: () => Promise<unknown>) {
      screen = files
      if (!now.settled) void queue.read()
      return () => {
        if (screen === files) screen = null
      }
    },
    move(paths: readonly string[], staged: boolean): Promise<void> {
      const move = { paths, staged }
      waiting++
      show({ moves: [...now.moves, move], settled: false })
      last = last.then(async () => {
        try {
          await host.send(paths, staged)
        } catch (error) {
          show({ ...now, moves: now.moves.filter((entry) => entry !== move) })
          host.refused(error)
        }
        waiting--
      })
      // The next change does not wait for this read.
      return last.then(() => (waiting ? undefined : read()))
    },
    /** Another look, such as after a reconnect; changes still on their way end with one of their own. */
    read: () => (waiting ? last : read()),
  }
  return queue
}

/** Kept while the app runs, so a screen left and opened again still knows what its host has not confirmed. */
const queues = new Map<string, StagingQueue>()
export function stagingOf(repository: string, host: Parameters<typeof stagingQueue>[0]): StagingQueue {
  const held = queues.get(repository) ?? stagingQueue(host)
  queues.set(repository, held)
  return held
}
