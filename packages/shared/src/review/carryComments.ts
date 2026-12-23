import type { PullRequestFile } from '../types'
import { patchRows } from '../pullRequests'
import { codeFence, lineDiff } from './lineDiff'

/** A review comment not sent yet, on the new side of `line` in `path`. */
export interface LineComment {
  path: string
  line: number
  /** Where a comment on a block of lines starts. */
  startLine?: number
  body: string
  /** The code it was written on, once newer commits changed those lines: it has no line in the diff any more. */
  unplaced?: string
}

interface Line {
  text: string
  at: number
}
const newSide = (file: PullRequestFile): Line[] =>
  patchRows(file.patch ?? '').flatMap((row) => (row.new === undefined ? [] : [{ text: row.text, at: row.new }]))

/** Whether a line says enough to be recognised alone; a lone brace or blank line matches anywhere. */
const telling = (line: Line | undefined) => !!line && /[\p{L}\p{N}]/u.test(line.text)

/**
 * Keeps unsent comments on the code they were written on when a newer diff is loaded: each follows its lines to where
 * they are now, or a renamed file. A comment whose lines changed is marked `unplaced` with the code it was about, never
 * dropped or left on whatever now has its number.
 */
export function carryComments<C extends LineComment>(
  before: readonly PullRequestFile[],
  after: readonly PullRequestFile[],
  comments: C[],
): C[] {
  const moves = new Map<string, { lines: Line[]; to: Map<number, number>; path: string | null }>()
  const movesOf = (path: string) => {
    const known = moves.get(path)
    if (known) return known
    const from = before.find((file) => file.path === path)
    const into = after.find((file) => file.path === path) ?? after.find((file) => file.previousPath === path)
    const lines = from ? newSide(from) : []
    const to = new Map<number, number>()
    if (into) {
      const rows = lineDiff(lines, newSide(into), (a, b) => a.text === b.text)
      rows.forEach((row, index) => {
        if (row.type !== 'ctx') return
        const beside = [rows[index - 1], rows[index + 1]]
        if (
          from?.patch === into.patch ||
          telling(row.before) ||
          beside.some((each) => each?.type === 'ctx' && telling(each.before))
        )
          to.set(row.before!.at, row.after!.at)
      })
    }
    const found = { lines, to, path: into?.path ?? null }
    moves.set(path, found)
    return found
  }
  return comments.map((comment) => {
    if (comment.unplaced !== undefined) return comment
    const { lines, to, path } = movesOf(comment.path)
    const start = comment.startLine ?? comment.line
    const first = to.get(start)
    const whole = Array.from({ length: comment.line - start + 1 }, (_, offset) => to.get(start + offset))
    if (path !== null && first !== undefined && whole.every((line, offset) => line === first + offset)) {
      const line = first + comment.line - start
      if (line === comment.line && path === comment.path) return comment
      return { ...comment, path, line, ...(comment.startLine === undefined ? {} : { startLine: first }) }
    }
    const code = lines.filter(({ at }) => at >= start && at <= comment.line).map(({ text }) => text)
    return { ...comment, unplaced: code.join('\n') }
  })
}

/** Told about comments whose lines changed, as an English copy key and its values; null when there are none. */
export function unplacedText(comments: readonly LineComment[]): [string, Record<string, string>] | null {
  const count = comments.filter((comment) => comment.unplaced !== undefined).length
  if (!count) return null
  return count === 1
    ? ['The lines of 1 comment changed. It goes in your review’s summary.', {}]
    : ['The lines of {0} comments changed. They go in your review’s summary.', { '0': String(count) }]
}

/** What a review sends: comments with a line go on it, and the others close the summary with the code they were on. */
export function reviewToSend(body: string, comments: readonly LineComment[]) {
  const unplaced = comments.filter((comment) => comment.unplaced !== undefined)
  return {
    body: [
      ...(body.trim() ? [body.trim()] : []),
      ...unplaced.map((comment) => {
        const place = comment.startLine ? `lines ${comment.startLine}–${comment.line}` : `line ${comment.line}`
        return [
          `\`${comment.path}\`, ${place} before the latest commits:`,
          ...(comment.unplaced ? [codeFence(comment.unplaced)] : []),
          comment.body,
        ].join('\n\n')
      }),
    ].join('\n\n'),
    comments: comments
      .filter((comment) => comment.unplaced === undefined)
      .map(({ path, line, startLine, body: text }) => ({
        path,
        line,
        ...(startLine ? { startLine } : {}),
        body: text,
      })),
  }
}
