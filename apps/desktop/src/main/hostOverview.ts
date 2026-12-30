import type { HostLists, HostOverview } from '@ramu/shared/hostOverview'
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'

type Invoke = (method: string, ...args: unknown[]) => Promise<unknown>

/** What was last read of each host. A host is asked every few seconds, and sends its lists only when they changed. */
export class HostLastLists {
  private readonly held = new Map<string, HostLists>()

  async read(id: string, invoke: Invoke): Promise<HostOverview> {
    const known = this.held.get(id)
    // Owner-only, so a viewer's refusal is expected and is not a host problem.
    const figures = (invoke('resources.host') as Promise<HostOverview['resources']>).catch(() => null)
    try {
      const answer = (await invoke('tasks.overview', ...(known ? [known.key] : []))) as HostLists
      const now = answer.lists ? answer : known
      if (!now?.lists) throw new Error('Invalid host response')
      this.held.set(id, now)
      return { ...now.lists, errors: [], resources: await figures }
    } catch (error) {
      if (!isUnknownMethodError(error)) throw error
      return { ...(await readSections(invoke)), resources: await figures }
    }
  }

  forget(id: string) {
    this.held.delete(id)
  }
}

/** Each list of an older host on its own. A failed one cannot hide the others or fall back to another host. */
async function readSections(invoke: Invoke): Promise<HostOverview> {
  const result: HostOverview = { projects: [], tasks: [], agents: [], errors: [] }
  const reads = [
    ['projects', () => invoke('projects.list')],
    ['tasks', () => invoke('tasks.list')],
    ['agents', () => invoke('agent.all')],
  ] as const
  await Promise.all(
    reads.map(async ([key, read]) => {
      try {
        const value = await read()
        if (!Array.isArray(value)) throw new Error('Invalid host response')
        Object.assign(result, { [key]: value })
      } catch (error) {
        result.errors.push(`${key}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }),
  )
  return result
}

/** A large host list cannot flood all servers at once. Sidebar and Needs you reads of a host join the same request. */
export class HostOverviewQueue {
  private active = 0
  private readonly waiting: (() => void)[] = []
  private readonly pending = new Map<string, Promise<HostOverview>>()
  constructor(
    private readonly load: (id: string) => Promise<HostOverview>,
    private readonly concurrency = 3,
  ) {}
  read(id: string): Promise<HostOverview> {
    const previous = this.pending.get(id)
    if (previous) return previous
    const request = new Promise<HostOverview>((resolve, reject) => {
      const run = () => {
        this.active++
        void this.load(id)
          .then(resolve, reject)
          .finally(() => {
            this.pending.delete(id)
            this.active--
            this.waiting.shift()?.()
          })
      }
      if (this.active < this.concurrency) run()
      else this.waiting.push(run)
    })
    this.pending.set(id, request)
    return request
  }
}
