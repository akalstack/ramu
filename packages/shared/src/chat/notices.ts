/**
 * A chat that finished, failed or is waiting on someone, a deployed app nearing its plan's limit (`usage`, which
 * opens the project's most recent thread), the morning brief (`brief`, which opens Ramu), or something the host saw on
 * the person's pull requests (`check`, `review`, which open `url`). The host keeps these until a person acts on them, on
 * any device.
 */
export interface NeedsYouNotice {
  /** `agent:<sessionId>`: one per chat, replaced as the chat moves on; `usage:…`, `check:…` or `review:…` otherwise. */
  id: string
  /** Empty for a notice about no thread. */
  taskId: string
  sessionId: string
  kind: 'done' | 'input' | 'failed' | 'usage' | 'reminder' | 'brief' | 'check' | 'review'
  /** The routine a `reminder` came from, for **Done** and **Snooze**. */
  scheduleId?: string
  title: string
  body: string
  at: number
  /** The pull request a `check` or `review` notice is about. */
  url?: string
}
