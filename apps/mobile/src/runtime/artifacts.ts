// Artifacts on the phone: a saved copy for when the host is away, and record changes made offline.
// No React Native in here, so it is unit tested.
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import type { InteractiveDocument } from '@ramu/shared/interactive'

export interface Storage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const copyKey = (computerId: string, artifactId: string) => `ramu.artifact.copy.${computerId}.${artifactId}`
const queueKey = (computerId: string, artifactId: string) => `ramu.artifact.queue.${computerId}.${artifactId}`

/** The last version opened here, shown as a saved copy until the host answers. Never shown as current. */
export function savePageCopy(storage: Storage, computerId: string, artifactId: string, document: InteractiveDocument) {
  try {
    const text = JSON.stringify(document)
    if (text.length < 2_000_000) storage.setItem(copyKey(computerId, artifactId), text)
  } catch {
    // A full cache only means no saved copy.
  }
}

export function pageCopy(storage: Storage, computerId: string, artifactId: string): InteractiveDocument | null {
  try {
    const value = JSON.parse(storage.getItem(copyKey(computerId, artifactId)) ?? 'null') as InteractiveDocument | null
    return value?.reference && typeof value.html === 'string' ? value : null
  } catch {
    return null
  }
}

/** A frame call made while the host was away, kept in order to send when it answers. */
export interface QueuedCall {
  id: string
  method: string
  args: unknown[]
  at: number
}

/** Calls that can wait for the host: adding and changing records, and asking the page's model. */
export const QUEUEABLE = new Set(['records.add', 'records.update', 'ai.ask'])

export function queuedCalls(storage: Storage, computerId: string, artifactId: string): QueuedCall[] {
  try {
    const value = JSON.parse(storage.getItem(queueKey(computerId, artifactId)) ?? '[]')
    return Array.isArray(value) ? value.slice(0, 200) : []
  } catch {
    return []
  }
}

export function queueCall(storage: Storage, computerId: string, artifactId: string, call: QueuedCall): boolean {
  const queue = queuedCalls(storage, computerId, artifactId)
  if (queue.length >= 200) return false
  try {
    storage.setItem(queueKey(computerId, artifactId), JSON.stringify([...queue, call]))
    return true
  } catch {
    return false
  }
}

/**
 * Sends queued calls in order. A call the host refuses (a record that no longer fits, say) is kept aside as a conflict
 * to show, never silently dropped or overwritten; one that could not reach the host stops the sync for a later try.
 */
export async function syncCalls(
  storage: Storage,
  computerId: string,
  artifactId: string,
  send: (call: QueuedCall) => Promise<unknown>,
  reachable: (error: unknown) => boolean,
): Promise<{ sent: number; conflicts: { call: QueuedCall; error: string }[]; results: Map<string, unknown> }> {
  const queue = queuedCalls(storage, computerId, artifactId)
  const conflicts: { call: QueuedCall; error: string }[] = []
  const results = new Map<string, unknown>()
  let sent = 0
  for (const [index, call] of queue.entries()) {
    try {
      results.set(call.id, await send(call))
      sent++
    } catch (error) {
      if (!reachable(error)) {
        storage.setItem(queueKey(computerId, artifactId), JSON.stringify(queue.slice(index)))
        return { sent, conflicts, results }
      }
      conflicts.push({ call, error: error instanceof Error ? error.message : String(error) })
    }
  }
  storage.setItem(queueKey(computerId, artifactId), '[]')
  return { sent, conflicts, results }
}

/**
 * What Publish to the web does for an artifact. One that keeps records or uses a model needs a server of its own, so
 * it becomes a project instead; otherwise it publishes, or updates the site it already has.
 */
export function publishChoice(
  page: Pick<ArtifactInfo, 'capabilities' | 'published' | 'version'>,
): { kind: 'project' } | { kind: 'publish'; update: boolean; outdated: boolean } {
  if (page.capabilities.records || page.capabilities.ai) return { kind: 'project' }
  const update = page.published?.target === 'github-pages'
  return { kind: 'publish', update, outdated: update && (page.published?.version ?? 0) < page.version }
}

/** What this phone kept of a deleted artifact: its saved copy and any changes still waiting to be sent. */
export function forgetArtifact(storage: Storage, computerId: string, artifactId: string) {
  try {
    storage.setItem(copyKey(computerId, artifactId), 'null')
    storage.setItem(queueKey(computerId, artifactId), '[]')
  } catch {
    // A full cache keeps a copy the host no longer answers for, which shows as saved, never as current.
  }
}

export type DeleteRefusal = 'offline' | 'viewer'

/**
 * Deletes an artifact once the person agrees. Whether the host can take it is asked before and after the question, since
 * it can go away while the person reads; `removed` runs only when the host said it is gone.
 */
export async function deleteArtifact(steps: {
  refusal(): DeleteRefusal | null
  confirm(): Promise<boolean>
  remove(): Promise<unknown>
  removed(): void
  refused(why: DeleteRefusal): void
  failed(error: unknown): void
}): Promise<void> {
  let why = steps.refusal()
  if (why) return steps.refused(why)
  if (!(await steps.confirm())) return
  why = steps.refusal()
  if (why) return steps.refused(why)
  try {
    await steps.remove()
  } catch (error) {
    return steps.failed(error)
  }
  steps.removed()
}

/** The paired computer a link names: the phone's own id for it, or the host's, which links from other devices carry. */
export const linkedComputer = <T extends { id: string; hostId?: string }>(computers: readonly T[], named: string) =>
  computers.find((computer) => computer.id === named) ?? computers.find((computer) => computer.hostId === named)
