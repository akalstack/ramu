// Routines started by a new issue or pull request. Instead of a webhook, which needs an address GitHub can reach, the
// host looks at each such routine's GitHub repositories every minute or two and hands what was opened since its last
// look to the routine service, which runs and logs it like a webhook request.
import type { ForgeEvent, ForgeTrigger } from '@ramu/shared/types'
import type { OpenedItem } from '../workspace/forge/github'
import type { RoutineService } from './routines'

/** A repository of a routine's project whose remote is on GitHub. */
export interface ForgeRepository {
  repoId: string
  root: string
  /** `owner/repo`. */
  slug: string
}

export interface ForgeTriggerHost {
  /** The project's repositories on GitHub. */
  repositories(projectId: string): Promise<ForgeRepository[]>
  /** The most recently opened issues or pull requests, newest first. */
  opened(repo: ForgeRepository, event: ForgeEvent): Promise<OpenedItem[]>
  /** The login of the account Ramu reads the repository with. */
  viewer(repo: ForgeRepository): Promise<string | null>
}

/** How often the repositories are looked at: soon enough to feel prompt, rare enough for GitHub's rate limits. */
export const FORGE_POLL_MS = 90_000
/** The signed-in account rarely changes; asking once an hour keeps "skip my own" right after a switch. */
const VIEWER_TTL = 60 * 60_000
/**
 * A repository whose pull requests arrive as live updates is read for new pull requests on these only as a safety net;
 * a live update reads it at once. Issues are not among the live events, so issue routines keep the usual look.
 */
const LIVE_SAFETY_MS = 10 * 60_000

/** Why an item starts nothing, or null when it runs. */
export function skipReason(rule: ForgeTrigger, item: OpenedItem, viewer: string | null): string | null {
  if (rule.skipDrafts && item.draft) return 'It is a draft.'
  if (rule.skipOwn && viewer && item.author?.toLowerCase() === viewer.toLowerCase()) return 'You opened it.'
  if (rule.labels.length) {
    const has = new Set(item.labels.map((label) => label.toLowerCase()))
    if (!rule.labels.some((label) => has.has(label.toLowerCase())))
      return `It has none of the labels ${rule.labels.join(', ')}.`
  }
  return null
}

export class ForgeTriggers {
  private polling: Promise<void> | null = null
  private stopping = false
  private lastPoll = 0
  /** When each repository and event was last read, for repositories on the live-update safety cadence. */
  private readonly lastRead = new Map<string, number>()
  /** Roots a live update named since the last look: read now whatever their cadence. */
  private readonly urgent = new Set<string>()
  /** Supplied by the host: whether a repository root's pull request changes arrive as live updates. */
  liveRoot: (root: string) => boolean = () => false
  private readonly viewers = new Map<string, { at: number; login: Promise<string | null> }>()

  constructor(
    private readonly routines: RoutineService,
    private readonly host: ForgeTriggerHost,
    private readonly interval = FORGE_POLL_MS,
  ) {}

  /** A live update came for these repository roots (`''`: any): look for new items now instead of at the next poll. */
  pollNow(roots: Iterable<string> = []): Promise<void> {
    for (const root of roots) this.urgent.add(root)
    this.lastPoll = 0
    return this.tick()
  }

  /** Called on the host's frequent timer; looks only once `interval` has passed since the last look. */
  tick(now = Date.now()): Promise<void> {
    if (this.polling) return this.polling
    if (this.stopping || now - this.lastPoll < this.interval) return Promise.resolve()
    this.lastPoll = now
    this.polling = this.poll(now).finally(() => {
      this.polling = null
    })
    return this.polling
  }

  /** One look at every active new-item routine. Routines watching the same repository and event share one read. */
  async poll(now = Date.now()): Promise<void> {
    const urgent = new Set(this.urgent)
    this.urgent.clear()
    const reads = new Map<string, Promise<OpenedItem[]>>()
    for (const routine of this.routines.list())
      for (const rule of [routine.rule, ...(routine.alsoOn ?? [])]) {
        if (this.stopping) return
        if (rule.kind !== 'forge' || routine.state !== 'active') continue
        // The routine's first look reads from when it was saved; a repository added to the project later starts from
        // now, so its existing items do not all run at once.
        const started = Object.keys(this.routines.forgeSeen(routine.id, rule.event)?.repos ?? {}).length > 0
        try {
          for (const repo of await this.host.repositories(routine.projectId)) {
            const key = `${repo.slug}\n${rule.event}`
            let read = reads.get(key)
            if (!read) {
              const resting =
                rule.event === 'pull-request-opened' &&
                !urgent.has(repo.root) &&
                !urgent.has('') &&
                this.liveRoot(repo.root) &&
                now - (this.lastRead.get(key) ?? -Infinity) < LIVE_SAFETY_MS
              if (resting) continue
              read = this.host.opened(repo, rule.event)
              reads.set(key, read)
              this.lastRead.set(key, now)
            }
            await this.absorb(routine.id, rule, repo, await read, started ? now : null, now)
          }
        } catch (error) {
          console.error('New issue and pull request routines:', error instanceof Error ? error.message : error)
        }
      }
  }

  async stop(): Promise<void> {
    this.stopping = true
    await this.polling
  }

  private async absorb(
    routineId: string,
    rule: ForgeTrigger,
    repo: ForgeRepository,
    items: OpenedItem[],
    /** Where a repository read for the first time starts; null for when the routine was saved. */
    cutoff: number | null,
    now: number,
  ): Promise<void> {
    const seen = this.routines.forgeSeen(routineId, rule.event)
    // Saving a new event resets the place; a read begun before that edit belongs to the old one.
    if (!seen) return
    let mark = seen.repos[repo.slug]
    if (mark === undefined) {
      // The first look: everything opened before the routine was saved is already there and never runs.
      const since = cutoff ?? seen.since
      mark = Math.max(0, ...items.filter((item) => item.createdAt <= since).map((item) => item.number))
      this.routines.markForgeSeen(routineId, repo.slug, mark, rule.event)
    }
    const fresh = items.filter((item) => item.number > mark).sort((a, b) => a.number - b.number)
    for (const item of fresh) {
      if (this.stopping) return
      const viewer = rule.skipOwn ? await this.viewer(repo, now) : null
      // The place moves first: a crash in between loses this item rather than starting it twice.
      this.routines.markForgeSeen(routineId, repo.slug, item.number, rule.event)
      const routine = this.routines.get(routineId)
      this.routines.forgeOpened(routine, repo.slug, item, skipReason(rule, item, viewer), now, rule)
    }
  }

  private viewer(repo: ForgeRepository, now: number): Promise<string | null> {
    const cached = this.viewers.get(repo.root)
    if (cached && now - cached.at < VIEWER_TTL) return cached.login
    const login = this.host.viewer(repo).catch(() => null)
    this.viewers.set(repo.root, { at: now, login })
    return login
  }
}
