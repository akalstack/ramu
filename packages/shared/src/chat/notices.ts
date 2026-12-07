/**
 * A chat that finished, failed or is waiting on someone, a provider plan nearing its limit (`usage`, which opens
 * Usage), the morning brief (`brief`, which opens Ramu), or something the host saw on the person's pull requests
 * (`check`, `review`, which open `url`), a live app that stopped answering (`incident`, which opens its thread and
 * offers Fix it), or what a pinned artifact sent with its notify capability (`artifact`, which opens the artifact). The host keeps these until a person acts on them, on any device.
 */
export interface NeedsYouNotice {
  /**
   * `agent:<sessionId>`: one per chat, replaced as the chat moves on; `usage:…`, `check:…`, `review:…` or
   * `incident:<projectId>` or `artifact:<artifactId>` otherwise.
   */
  id: string
  /** Empty for a notice about no thread. */
  taskId: string
  sessionId: string
  kind: 'done' | 'input' | 'failed' | 'usage' | 'reminder' | 'brief' | 'check' | 'review' | 'incident' | 'artifact'
  /** The routine a `reminder` came from, for **Done** and **Snooze**. */
  routineId?: string
  title: string
  body: string
  at: number
  /** The pull request a `check` or `review` notice is about. */
  url?: string
  /** The project whose live app an `incident` notice is about. */
  projectId?: string
  /** The pinned artifact an `artifact` notice came from. */
  artifactId?: string
  /** The repository of the pull request a `check` notice is about, where **Fix it** starts its thread. */
  repoId?: string
}

/**
 * The one step that deals with a notice: `fix` asks a thread to fix it (a failing check on the person's pull request,
 * a live app that is down), `review` opens the pull request waiting on their review, `usage` opens Usage.
 */
export type NoticeAction = 'fix' | 'review' | 'usage'

export function noticeAction(
  notice: Pick<NeedsYouNotice, 'kind' | 'url' | 'projectId' | 'repoId'>,
): NoticeAction | null {
  if (notice.kind === 'check') return notice.url && notice.repoId ? 'fix' : null
  if (notice.kind === 'incident') return notice.projectId ? 'fix' : null
  if (notice.kind === 'review') return notice.url ? 'review' : null
  return notice.kind === 'usage' ? 'usage' : null
}
