// Personal notes ("About you": role, language, style, preferences) follow the person to every host they connect, while
// every other note stays with the host it was saved on. A device connected to several hosts compares their notes and
// sends each host what it is missing or holds an older version of; the newer `updatedAt` wins.
import type { Memory, MemoryCopy } from './types/memory'

/** A note about the person rather than about one machine or project. */
export const isPersonal = (m: Pick<Memory, 'kind' | 'projectId'>): boolean => m.kind === 'user' && m.projectId === null

/** What a host is sent: the note's text and state, without the thread, task or session that only mean something there. */
export const memoryCopy = (m: Memory): MemoryCopy => ({
  id: m.id,
  projectId: m.projectId,
  kind: m.kind,
  title: m.title,
  content: m.content,
  tags: m.tags,
  importance: m.importance,
  status: m.status,
  archivedReason: m.archivedReason,
  createdAt: m.createdAt,
  updatedAt: m.updatedAt,
  expiresAt: m.expiresAt,
  source: {
    actor: m.source.actor,
    ...(m.source.provider ? { provider: m.source.provider } : {}),
    ...(m.source.confirmed !== undefined ? { confirmed: m.source.confirmed } : {}),
    ...(m.source.importedFrom ? { importedFrom: m.source.importedFrom } : {}),
  },
})

/** The most notes one `memory.adopt` call takes. */
export const MEMORY_COPY_LIMIT = 200

export interface HostMemories {
  hostId: string
  memories: Memory[]
}
/** Notes one host should take, all from the host that holds their newest version. */
interface PersonalDelivery {
  to: string
  from: string
  notes: MemoryCopy[]
}

/**
 * What each host needs so every personal note is the same everywhere. A note is matched by id; the version with the
 * latest `updatedAt` wins, and equal times count as the same version, so hosts that agree are sent nothing. A host that
 * never had a note is sent it only while it is active: an archived note is not spread to hosts that never kept it, and
 * one deleted for good is not brought back by a host that only holds it archived. A note moved out of "About you" on
 * one host leaves it on the others too, since that is its newest version.
 */
export function personalMemoryPlan(hosts: HostMemories[]): PersonalDelivery[] {
  const byId = new Map<string, { hostId: string; memory: Memory }[]>()
  for (const host of hosts)
    for (const memory of host.memories)
      byId.set(memory.id, [...(byId.get(memory.id) ?? []), { hostId: host.hostId, memory }])
  const out = new Map<string, PersonalDelivery>()
  for (const versions of byId.values()) {
    if (!versions.some((version) => isPersonal(version.memory))) continue
    const newest = versions.reduce((best, version) =>
      version.memory.updatedAt > best.memory.updatedAt ? version : best,
    )
    for (const host of hosts) {
      if (host.hostId === newest.hostId) continue
      const held = versions.find((version) => version.hostId === host.hostId)
      if (
        held
          ? held.memory.updatedAt >= newest.memory.updatedAt
          : !isPersonal(newest.memory) || newest.memory.status !== 'active'
      )
        continue
      const key = `${host.hostId}\n${newest.hostId}`
      const delivery = out.get(key) ?? { to: host.hostId, from: newest.hostId, notes: [] }
      delivery.notes.push(memoryCopy(newest.memory))
      out.set(key, delivery)
    }
  }
  return [...out.values()].flatMap((delivery) =>
    Array.from({ length: Math.ceil(delivery.notes.length / MEMORY_COPY_LIMIT) }, (_, index) => ({
      ...delivery,
      notes: delivery.notes.slice(index * MEMORY_COPY_LIMIT, (index + 1) * MEMORY_COPY_LIMIT),
    })),
  )
}
