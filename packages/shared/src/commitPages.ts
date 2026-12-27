import { isUnknownMethodError } from './chat/bulkModelChange'
import type { GitCommit, GitCommitPage } from './types/git'

/** The branch's own commits `git.history` sends, which Load more continues after. */
export const COMMIT_PAGE = 30
/** Commits one read gives at most, so a list read again after a change stays quick. */
export const COMMIT_PAGE_MAX = 1_000

type ReadCommits = (head: string, skip: number, limit: number) => Promise<GitCommitPage>

/**
 * A branch's commits past the first page. A page is named by the commit the branch was at and how many came before,
 * and what that commit leads to never changes, so pages neither repeat nor miss one. When the branch moves, the
 * commits read past the first page are read again from its new commit, and stay until those replace them.
 */
export class CommitPages {
  private first: readonly GitCommit[] = []
  private rest: GitCommit[] = []
  private end = true
  private busy = false
  private failed: string | null = null
  private version = 0
  private readonly listeners = new Set<() => void>()

  constructor(private readonly read: ReadCommits) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  state = () => this.version

  get loading() {
    return this.busy
  }
  get error() {
    return this.failed
  }
  get more() {
    return !this.end
  }

  /** The first page as the app holds it, with the commits read below it. */
  commits(first: readonly GitCommit[]): GitCommit[] {
    if (!this.rest.length) return [...first]
    const listed = new Set(first.map((commit) => commit.oid))
    return [...first, ...this.rest.filter((commit) => !listed.has(commit.oid))]
  }

  /** Takes the first page after it was read, and reads again what was below when the branch moved. */
  update = async (first: readonly GitCommit[]): Promise<void> => {
    if (first === this.first) return
    const before = headOf(this.first)
    this.first = first
    const own = ownOf(first)
    // A page still on its way is of where the branch was.
    if (headOf(first) !== before) this.busy = false
    if (!this.rest.length || !own.length) {
      this.rest = []
      this.end = own.length < COMMIT_PAGE
      return this.changed()
    }
    // A push or a fetch changes only marks of the newest, which the first page has.
    if (headOf(first) === before) return
    await this.load(Math.min(COMMIT_PAGE_MAX, this.rest.length), true)
  }

  /** The next page. A press while one is read counts once. */
  loadMore = (): Promise<void> => (this.busy || this.end ? Promise.resolve() : this.load(COMMIT_PAGE, false))

  private async load(limit: number, again: boolean): Promise<void> {
    const first = this.first
    const head = headOf(first)
    if (!head) return
    this.busy = true
    this.failed = null
    this.changed()
    try {
      const page = await this.read(head, COMMIT_PAGE + (again ? 0 : this.rest.length), limit)
      if (headOf(this.first) !== head) return
      this.rest = again ? page.commits : [...this.rest, ...page.commits]
      this.end = !page.more
    } catch (error) {
      if (headOf(this.first) !== head) return
      // A host from before pages lists only its newest.
      if (isUnknownMethodError(error)) this.end = true
      else this.failed = error instanceof Error ? error.message : String(error)
      // Commits of where the branch was are not shown below those of where it is.
      if (again) this.rest = []
    } finally {
      if (headOf(this.first) === head) {
        this.busy = false
        this.changed()
      }
    }
  }

  private changed() {
    this.version++
    for (const listener of this.listeners) listener()
  }
}

/** The branch's own commits: those only its upstream has are listed above them. */
const ownOf = (commits: readonly GitCommit[]) => commits.filter((commit) => !commit.incoming)
const headOf = (commits: readonly GitCommit[]) => ownOf(commits)[0]?.oid ?? null
