import { isPersonal } from '@ramu/shared/personalMemory'
import type { Memory, MemorySnapshot, Project } from '@ramu/shared/types'

/** A note as the Memory page lists it, with the host it lives on. */
export interface MemoryRow {
  memory: Memory
  /** Where changes to it go: for a note kept on several hosts, the one holding its newest version. */
  hostId: string
  /** Every listed host that keeps it, so choosing any of them lists it. */
  holders: readonly string[]
  /** A personal note every listed host keeps: it shows once, for all of them. */
  everywhere?: boolean
}
/** What one host holds, read for the memory list. */
export interface HostMemory {
  hostId: string
  snapshot: MemorySnapshot
  projects: Project[]
}

/**
 * The memory list's rows. Each host's notes follow one another, this host's first, and a
 * personal note several hosts keep shows once, at its newest version and on the host holding that version, so a change
 * made from the row goes there and syncing carries it on.
 */
export function memoryRows(hosts: HostMemory[], currentId: string): MemoryRow[] {
  const ordered = [...hosts].sort((a, b) => Number(b.hostId === currentId) - Number(a.hostId === currentId))
  const personal = new Map<string, { row: MemoryRow; holders: string[] }>()
  const rows: MemoryRow[] = []
  for (const host of ordered)
    for (const memory of host.snapshot.memories) {
      const seen = isPersonal(memory) ? personal.get(memory.id) : undefined
      if (seen) {
        seen.holders.push(host.hostId)
        if (memory.updatedAt > seen.row.memory.updatedAt) Object.assign(seen.row, { memory, hostId: host.hostId })
        continue
      }
      const holders = [host.hostId]
      const row: MemoryRow = { memory, hostId: host.hostId, holders }
      if (isPersonal(memory)) personal.set(memory.id, { row, holders })
      rows.push(row)
    }
  for (const { row, holders } of personal.values())
    if (hosts.length > 1 && holders.length === hosts.length) row.everywhere = true
  return rows
}
