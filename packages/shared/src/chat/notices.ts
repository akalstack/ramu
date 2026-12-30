import type { AgentProvider } from '../types/agent'

/**
 * A chat that finished, failed or is waiting on someone, a routine's reminder (`reminder`), a review waiting on the
 * person (`review`, which opens `url`), or what a pinned artifact sent with its notify capability (`artifact`, which
 * opens the artifact). The host keeps these until a person acts on them, on any device. Hosts before 1.1.0-rc.7 also
 * send `usage` (a plan near its limit) and `model` (a newly offered model); apps leave those out.
 */
export interface NeedsYouNotice {
  /** `agent:<sessionId>`: one per chat, replaced as the chat moves on; `review:…`, `reminder:…` or `artifact:<id>` otherwise. */
  id: string
  /** Empty for a notice about no thread. */
  taskId: string
  sessionId: string
  kind: 'done' | 'input' | 'failed' | 'usage' | 'reminder' | 'review' | 'artifact' | 'model'
  /** The routine a `reminder` came from, for **Done** and **Snooze**. */
  routineId?: string
  /**
   * The routine run whose end this `done` or `failed` notice tells, only while the person was not told of it another
   * way: apps announce it under their **Routines** (or **Failed work**) choice, as no thread event does.
   */
  routineRun?: string
  /** The id the host tells the phone of it under, when that differs from this notice's own. */
  toldAs?: string
  title: string
  body: string
  at: number
  /** The pull request a `review` notice is about. */
  url?: string
  /** The pinned artifact an `artifact` notice came from. */
  artifactId?: string
  /** Legacy field kept optional for compatibility with older hosts. */
  repoId?: string
  /** The provider offering a `model` notice's model, from an earlier host. */
  provider?: AgentProvider
  /** The model id of a `model` notice, from an earlier host. */
  model?: string
}

/** Kinds only hosts before 1.1.0-rc.7 send; nothing in the apps shows them. */
const RETIRED_KINDS: readonly NeedsYouNotice['kind'][] = ['usage', 'model']

/** The notices an app shows, without the kinds an earlier host still sends. */
export const shownNotices = (notices: readonly NeedsYouNotice[]): NeedsYouNotice[] =>
  notices.filter((notice) => !RETIRED_KINDS.includes(notice.kind))
