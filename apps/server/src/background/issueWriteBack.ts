// Links a thread's pull request on the issue the thread was started from: a Jira or Linear issue through Ramu's
// built-in connector, or a plugin's issue through its issue source's link request. Writing to the tracker follows the
// connector's own choice for writing on an issue: Allow links straight away, Ask shows the approval card in the thread
// and links only once the person allows it. A plugin's link always asks.
import type { TrackerIssueLink } from './issueIndex'

const LINKED_KEY = 'tracker-issue-linked'
/** Pull requests remembered per thread as linked or declined, so a long-lived thread's list stays bounded. */
const REMEMBERED = 20

const LABELS: Record<string, string> = { jira: 'Jira', linear: 'Linear' }

export interface IssueWriteBackHost {
  /** The tracker issue the thread was started from, or null. */
  issueOf(taskId: string): TrackerIssueLink | null
  /** Whether the tracker is signed in here and can take a link, so a link can be written at all. */
  ready(tracker: string): boolean
  /** `allow` when the person lets the connector write on issues without asking, otherwise `ask`. */
  choice(tracker: string): 'allow' | 'ask'
  /**
   * Asks in the thread with the approval card. Null when the thread has no running turn to show the card in; the link
   * waits until it has one.
   */
  ask(taskId: string, subject: string, detail: string): Promise<boolean> | null
  link(tracker: string, issue: { key: string; url: string }, pr: { url: string; title: string }): Promise<void>
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Says why a link could not be written, for the host's log. */
  failed(message: string): void
}

/**
 * The connector's choice for writing on an issue: its MCP server's tool that comments on issues, as set in Choose
 * tools. Allow there (for any login) lets Ramu link without asking; Ask, Off or no choice yet asks.
 */
export function writeChoice(
  grants: readonly { connectionId: string; tools: readonly { name: string; approval: 'always' | 'connection' }[] }[],
  connectionIds: readonly string[],
): 'allow' | 'ask' {
  const comments = grants
    .filter((grant) => connectionIds.includes(grant.connectionId))
    .flatMap((grant) => grant.tools)
    .filter((tool) => /comment/i.test(tool.name) && !/^(get|list|read|search|fetch)/i.test(tool.name))
  return comments.length > 0 && comments.every((tool) => tool.approval === 'connection') ? 'allow' : 'ask'
}

/** One pull request a thread is linked to. */
export interface LinkedPullRequest {
  url: string
  title: string
  state: 'open' | 'closed' | 'merged'
}

export class IssueWriteBack {
  private readonly busy = new Set<string>()

  constructor(private readonly host: IssueWriteBackHost) {}

  private handled(): Record<string, string[]> {
    return this.host.getState<Record<string, string[]>>(LINKED_KEY, {})
  }

  private remember(taskId: string, url: string) {
    const all = this.handled()
    this.host.setState(LINKED_KEY, { ...all, [taskId]: [...(all[taskId] ?? []), url].slice(-REMEMBERED) })
  }

  /**
   * Told whenever a thread's pull requests are linked or looked at again. Each open pull request of a thread started
   * from a tracker's issue is linked there once; a declined one is never asked about again.
   */
  linked(taskId: string, pullRequests: readonly LinkedPullRequest[]): Promise<void> {
    const issue = this.host.issueOf(taskId)
    if (!issue || !this.host.ready(issue.tracker)) return Promise.resolve()
    const done = new Set(this.handled()[taskId] ?? [])
    const work = pullRequests
      .filter((pr) => pr.state === 'open' && !done.has(pr.url) && !this.busy.has(`${taskId} ${pr.url}`))
      .map((pr) => this.write(taskId, issue, pr))
    return Promise.all(work).then(() => undefined)
  }

  private async write(taskId: string, issue: TrackerIssueLink, pr: LinkedPullRequest) {
    const key = `${taskId} ${pr.url}`
    this.busy.add(key)
    try {
      const label = issue.name ?? LABELS[issue.tracker] ?? issue.tracker
      if (this.host.choice(issue.tracker) === 'ask') {
        const asked = this.host.ask(
          taskId,
          `linking the pull request on ${label}`,
          `Adds a link to ${pr.url} on ${issue.key} (${issue.url}).`,
        )
        // No turn is running to show the card in: ask on a later look, once one is.
        if (!asked) return
        const allowed = await asked.catch(() => null)
        if (allowed === null) return
        if (!allowed) {
          this.remember(taskId, pr.url)
          return
        }
      }
      await this.host.link(issue.tracker, { key: issue.key, url: issue.url }, { url: pr.url, title: pr.title })
      this.remember(taskId, pr.url)
    } catch (error) {
      // Kept as handled: a link the tracker refused would otherwise be retried, and asked about, on every look.
      this.remember(taskId, pr.url)
      this.host.failed(`Could not link ${pr.url} on ${issue.key}: ${error instanceof Error ? error.message : error}`)
    } finally {
      this.busy.delete(key)
    }
  }
}
