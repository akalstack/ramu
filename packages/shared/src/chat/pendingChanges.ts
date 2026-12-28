import type { AgentProvider, AgentSettings, ProjectGroup, ThreadInputSummary } from '../types'

/**
 * Changes a person made to rows (a thread marked done, pinned, archived, an approval answered) that show at once,
 * before the host has answered. Each one stays over what the lists read until a read that started after the host
 * confirmed it lands, so a read already on its way with the old state never flips the row back; a refusal drops it
 * and the row reads as the host has it again.
 */
export interface PendingChange {
  /** The host saved it: it stays until a read started after now lands. */
  settle(): void
  /** The host refused or never answered: the row shows what the host has. */
  fail(): void
}

export interface PendingChanges<Patch> {
  add(rowId: string, patch: Patch): PendingChange
  /** Call as a read of the rows starts; pass what it returns to `readLanded` as its answer is applied. */
  readStarted(): number
  /** `rows`: which rows the read covers, when it covers only some (one host's, of several). */
  readLanded(read: number, rows?: (rowId: string) => boolean): void
  /** The patches over one row, oldest first. */
  patches(rowId: string): Patch[]
  /** Whether any change over any row is waiting. */
  readonly size: number
  /** Runs `run` once per key while it is in flight: a second click while the first is on its way does nothing more. */
  once<T>(key: string, run: () => Promise<T>): Promise<T>
  subscribe(listener: () => void): () => void
}

export function createPendingChanges<Patch>(): PendingChanges<Patch> {
  let reads = 0
  let next = 0
  const changes = new Map<number, { rowId: string; patch: Patch; settledAt: number | null }>()
  const running = new Map<string, Promise<unknown>>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of listeners) listener()
  }
  return {
    add(rowId, patch) {
      const key = ++next
      changes.set(key, { rowId, patch, settledAt: null })
      changed()
      return {
        settle() {
          const change = changes.get(key)
          if (change && change.settledAt === null) change.settledAt = reads
        },
        fail() {
          if (changes.delete(key)) changed()
        },
      }
    },
    readStarted: () => ++reads,
    readLanded(read, rows) {
      let dropped = false
      for (const [key, change] of changes)
        if (change.settledAt !== null && read > change.settledAt && (!rows || rows(change.rowId))) {
          changes.delete(key)
          dropped = true
        }
      if (dropped) changed()
    },
    patches: (rowId) => [...changes.values()].filter((change) => change.rowId === rowId).map((change) => change.patch),
    get size() {
      return changes.size
    },
    once<T>(key: string, run: () => Promise<T>): Promise<T> {
      const current = running.get(key)
      if (current) return current as Promise<T>
      const started = run().finally(() => running.delete(key))
      running.set(key, started)
      return started
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** The rows as the person should see them: each with its waiting changes applied, oldest first. */
export function withPendingChanges<Row extends { id: string }, Patch>(
  rows: Row[],
  pending: PendingChanges<Patch>,
  apply: (row: Row, patch: Patch) => Row,
): Row[] {
  if (!pending.size) return rows
  let changed = false
  const out = rows.map((row) => {
    const patches = pending.patches(row.id)
    if (!patches.length) return row
    changed = true
    return patches.reduce(apply, row)
  })
  return changed ? out : rows
}

/**
 * Shows `patch` over its row while `call` runs on the host; the host's answer settles it and a refusal takes it back
 * before the error reaches the caller. With `key`, a second run while the first is on its way joins the first.
 */
export function changeRow<Patch, T>(
  pending: PendingChanges<Patch>,
  rowId: string,
  patch: Patch,
  call: () => Promise<T>,
  key?: string,
): Promise<T> {
  const run = async () => {
    const change = pending.add(rowId, patch)
    try {
      const value = await call()
      change.settle()
      return value
    } catch (error) {
      change.fail()
      throw error
    }
  }
  return key ? pending.once(key, run) : run()
}

/** Thrown by an action's call when the person chose not to go ahead: the row goes back without an error. */
export class ActionCancelled extends Error {}

/** What a quick thread action changes on its row before the host answers. */
export interface ThreadPatch {
  doneAt?: number | null
  pinnedAt?: number | null
  /** Where a drag put it in the person's own order. */
  position?: number
  /** The group the person put a project in, or took it out of. */
  group?: ProjectGroup | null
  status?: 'archived' | 'idle'
  title?: string
  /** The thread is being deleted: it leaves the lists. */
  removed?: true
  /** A model, effort or login picked for a started thread: it shows at once and a read from before it cannot undo it. */
  agent?: { provider: AgentProvider; model: string; effort: string; settings?: AgentSettings }
  /** A request the person answered from the list, which leaves the row's Needs you. */
  answered?: string
}

/** A thread row with `patch` applied; `removed` is left to the list, which drops the row. */
export function applyThreadPatch<
  Row extends {
    doneAt?: number | null
    pinnedAt: number | null
    status: string
    title: string
    inputSummary?: ThreadInputSummary | null
    provider?: AgentProvider
    model?: string
    effort?: string
    settings?: AgentSettings
  },
>(row: Row, patch: ThreadPatch): Row {
  const { removed: _removed, answered, agent, ...fields } = patch
  const next = { ...row, ...fields, ...(agent ? { ...agent, settings: agent.settings ?? row.settings } : {}) }
  if (answered && row.inputSummary) {
    const left = row.inputSummary.requests.filter((request) => request.requestId !== answered)
    if (left.length !== row.inputSummary.requests.length) {
      const gone = row.inputSummary.requests.find((request) => request.requestId === answered)!
      const count = Math.max(0, row.inputSummary.count - 1)
      next.inputSummary = count
        ? {
            ...row.inputSummary,
            count,
            approvals: row.inputSummary.approvals - (gone.kind === 'approval' ? 1 : 0),
            connectors: row.inputSummary.connectors - (gone.kind === 'connector' ? 1 : 0),
            requests: left,
          }
        : null
    }
  }
  return next
}

/** Whether a row's waiting changes delete it, so the lists leave it out. */
export const threadRemoved = (patches: ThreadPatch[]) => patches.some((patch) => patch.removed)
