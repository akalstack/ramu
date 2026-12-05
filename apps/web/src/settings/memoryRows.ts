import { isPersonal } from '@ramu/shared/personalMemory'
import type { Memory, MemorySnapshot, Project } from '@ramu/shared/types'

/** A note as Settings lists it, with the host it lives on. */
export interface MemoryRow {
  memory: Memory
  hostId: string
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
 * The memory list's rows. With linked hosts (`multi`) each host's notes follow one another, this host's first, and a
 * personal note several hosts keep shows once, at its newest version and on the host holding that version, so a change
 * made from the row goes there and syncing carries it on.
 */
export function memoryRows(hosts: HostMemory[], currentId: string, multi: boolean): MemoryRow[] {
  if (!multi) return hosts.flatMap((host) => host.snapshot.memories.map((memory) => ({ memory, hostId: host.hostId })))
  const ordered = [...hosts].sort((a, b) => Number(b.hostId === currentId) - Number(a.hostId === currentId))
  const personal = new Map<string, { row: MemoryRow; holders: number }>()
  const rows: MemoryRow[] = []
  for (const host of ordered)
    for (const memory of host.snapshot.memories) {
      const seen = isPersonal(memory) ? personal.get(memory.id) : undefined
      if (seen) {
        seen.holders++
        if (memory.updatedAt > seen.row.memory.updatedAt) Object.assign(seen.row, { memory, hostId: host.hostId })
        continue
      }
      const row: MemoryRow = { memory, hostId: host.hostId }
      if (isPersonal(memory)) personal.set(memory.id, { row, holders: 1 })
      rows.push(row)
    }
  for (const { row, holders } of personal.values()) if (holders === hosts.length) row.everywhere = true
  return rows
}
