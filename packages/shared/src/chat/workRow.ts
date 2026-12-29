import type { AgentToolKind } from '../types'

/**
 * One row of an agent's work in the transcript (a tool call, or a thought) as the desktop and the phone both draw it:
 * which mark it wears, its one line of words, the quiet tag beside them and how it stands. Each app maps the mark to
 * its own icon component and draws the row; what the row says is decided here, so the two cannot drift.
 */

/** The mark a row wears: its tool's kind, a picture, a message sent to a thread, a pull request or Ramu's own mark. */
export type WorkRowIcon = AgentToolKind | 'image' | 'message' | 'pull-request' | 'ramu'

/** `queued` waits for room on the host; `pending` waits to start; `stopped` never finished. */
export type WorkRowState = 'running' | 'queued' | 'pending' | 'stopped' | 'failed' | 'done'

/** A quiet word beside the row's line. `action` marks one the person can press, which still reads as a tag. */
export type WorkRowTag = { label: 'Failed' | 'Pending' | 'Stopped' | 'Run in background'; action?: 'background' }

export interface WorkRow {
  icon: WorkRowIcon
  title: string
  state: WorkRowState
  /** The words shimmer while the call runs; the mark stays still. */
  shimmer: boolean
  tag?: WorkRowTag
  /** The part of `title` the machine was given (a command, a path, a pattern), which reads in monospace. */
  code?: string
}

/** Kinds whose subject is what the machine was given rather than words a person wrote. */
const CODE_KINDS: ReadonlySet<AgentToolKind> = new Set(['execute', 'read', 'edit', 'delete', 'move', 'search', 'fetch'])

/**
 * Whether an untitled call's subject (its command, path, pattern or address) is code. A web search names what it
 * looked for in words, so it stays in the row's own sans.
 */
export const rowSubjectIsCode = (name: string, kind: AgentToolKind) =>
  CODE_KINDS.has(kind) && !/web_?search|search_?web/i.test(name)

/**
 * A row's line cut around its code, so each app sets only that part in monospace: "Ran " + "pnpm test". Null when the
 * line has no code or no longer contains it.
 */
export function workRowParts(
  title: string,
  code: string | undefined,
): { before: string; code: string; after: string } | null {
  const at = code ? title.indexOf(code) : -1
  if (!code || at < 0) return null
  return { before: title.slice(0, at), code, after: title.slice(at + code.length) }
}

const VIEW_IMAGE = /(?:^|[_.])view_image$/i

/** Whether a tool is the one that looks at a picture, whatever server it comes from. */
export const isViewImageTool = (name: string) => VIEW_IMAGE.test(name)

/** Prefer the actual source filename, including its extension, over provider-generated prose. */
export function toolImageName(tool: {
  input?: string
  summary: string
  locations?: readonly { path: string }[]
}): string | undefined {
  for (const text of [tool.input, tool.summary]) {
    if (!text) continue
    try {
      const input = JSON.parse(text)
      const path = input.path ?? input.file_path ?? input.filePath ?? input.image_path
      if (typeof path === 'string' && path.trim()) return basename(path)
    } catch {
      if (/\.(?:png|jpe?g|gif|webp|avif|bmp|tiff?|svg)$/i.test(text.trim())) return basename(text.trim())
    }
  }
  const path = tool.locations?.[0]?.path
  return path ? basename(path) : undefined
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

/**
 * The mark for a tool call, the same whether it failed: a failed row only tints it (see `state`).
 * Ramu's own tools wear its mark, so the agent using Ramu reads apart from the agent using the machine; a message to a
 * thread and a pull request wear their own, as they do wherever else the transcript names them. A call that shows or returns a picture is a picture; anything else is its kind.
 */
export function workRowIcon(tool: { name: string; kind: AgentToolKind; ramu?: boolean; image?: boolean }): WorkRowIcon {
  const viewsImage = isViewImageTool(tool.name)
  if (tool.ramu && !viewsImage)
    return /(?:^|_)thread_(?:message|queue)$/.test(tool.name)
      ? 'message'
      : /(?:^|_)pull_request_/.test(tool.name)
        ? 'pull-request'
        : 'ramu'
  return viewsImage || tool.image || /image/i.test(tool.name) ? 'image' : tool.kind
}

/**
 * A tool call's row. `running`: the call is at work in a turn that is. `queued`: it waits for room on the host.
 * `pending`: not started yet. `ended`: its result arrived. `movable`: a running command the person may send to the
 * background.
 */
export function toolWorkRow(tool: {
  name: string
  kind: AgentToolKind
  title: string
  ramu?: boolean
  image?: boolean
  failed?: boolean
  /** The title already says it failed ("Couldn’t run …"), so the row needs no mark for it. */
  failureSaid?: boolean
  running?: boolean
  queued?: boolean
  pending?: boolean
  ended?: boolean
  movable?: boolean
  code?: string
}): WorkRow {
  const state: WorkRowState = tool.failed
    ? 'failed'
    : tool.pending
      ? 'pending'
      : tool.running
        ? tool.queued
          ? 'queued'
          : 'running'
        : tool.ended === false
          ? 'stopped'
          : 'done'
  const tag: WorkRowTag | undefined =
    state === 'failed'
      ? tool.failureSaid
        ? undefined
        : { label: 'Failed' }
      : state === 'pending'
        ? { label: 'Pending' }
        : state === 'stopped'
          ? { label: 'Stopped' }
          : state === 'running' && tool.movable
            ? { label: 'Run in background', action: 'background' }
            : undefined
  return {
    icon: workRowIcon(tool),
    title: tool.title,
    state,
    shimmer: state === 'running',
    ...(tag ? { tag } : {}),
    ...(tool.code ? { code: tool.code } : {}),
  }
}

/**
 * Whether the running commands of a thread, or of one of its sub-agents, can be sent to the background: only Claude Code
 * hands them over, only while it is at work, only for someone who may change the thread, and only on a host that answers.
 */
export const canMoveCommands = (at: {
  provider: string | undefined
  running: boolean
  viewOnly: boolean
  online: boolean
}): boolean => at.provider === 'claude-code' && at.running && !at.viewOnly && at.online

/** Whether one running call can be moved: a shell command that has started, not one still waiting for room. */
export const isMovableCall = (name: string, queued: boolean): boolean => name === 'Bash' && !queued

/**
 * Thoughts back to back read as one: each run folds into its first, which keeps its place and identity and is given
 * the text of all of them (`merged`), a blank line between. `text` gives a thought's words, or null for anything else.
 */
export function mergeThoughts<T>(
  items: readonly T[],
  text: (item: T) => string | null,
  merged: (first: T, text: string, run: readonly T[]) => T,
): T[] {
  const out: T[] = []
  let run: T[] = []
  const flush = () => {
    if (run.length === 1) out.push(run[0]!)
    else if (run.length)
      out.push(
        merged(
          run[0]!,
          run
            .map((item) => text(item)!.trim())
            .filter(Boolean)
            .join('\n\n'),
          run,
        ),
      )
    run = []
  }
  for (const item of items) {
    if (text(item) === null) {
      flush()
      out.push(item)
    } else run.push(item)
  }
  flush()
  return out
}
