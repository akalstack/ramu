import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const run = async (cwd: string, args: string[]) =>
  (await exec('git', args, { cwd, maxBuffer: 16_000_000, timeout: 30_000 })).stdout

/** How far back the checkout's HEAD log is read for one turn. */
const REFLOG_ENTRIES = 500

/**
 * What a merge, pull or rebase brought into the checkout during a turn: the paths upstream changed, and the commit
 * where they had all arrived. Those paths are measured from `baseline`, so only the turn's own edits on top of what
 * arrived count as its changes. Null when nothing was brought in.
 */
export interface TurnIntegration {
  arrived: Set<string>
  baseline: string
}

interface Move {
  sha: string
  /** HEAD before this move. */
  before: string
  subject: string
}

/** HEAD's moves since `since` (milliseconds), oldest first; null when the checkout keeps no HEAD log. */
async function headMoves(cwd: string, since: number): Promise<Move[] | null> {
  const out = await run(cwd, [
    'log',
    '-g',
    '-n',
    String(REFLOG_ENTRIES + 1),
    '--date=unix',
    '--format=%H%x00%gd%x00%gs%x1e',
    'HEAD',
  ]).catch(() => '')
  const entries = out
    .split('\x1e')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [sha = '', selector = '', subject = ''] = line.split('\0')
      return { sha, at: Number(/@\{(\d+)\}/.exec(selector)?.[1] ?? 0) * 1000, subject }
    })
  if (!entries.length) return null
  const moves: Move[] = []
  // The log is newest first; a move belongs to the turn when Git stamped it at or after the turn's start second.
  const from = Math.floor(since / 1000) * 1000
  for (let index = 0; index < entries.length && entries[index]!.at >= from; index++) {
    const entry = entries[index]!
    moves.unshift({ sha: entry.sha, before: entries[index + 1]?.sha ?? '', subject: entry.subject })
  }
  return moves
}

async function parents(cwd: string, sha: string): Promise<string[]> {
  return (await run(cwd, ['rev-list', '--parents', '-n', '1', sha])).trim().split(/\s+/).slice(1)
}

async function changedUpstream(cwd: string, ours: string, upstream: string): Promise<string[]> {
  const base = (await run(cwd, ['merge-base', ours, upstream]).catch(() => '')).trim()
  if (!base) return []
  return (await run(cwd, ['diff', '-z', '--name-only', '--no-renames', base, upstream, '--']))
    .split('\0')
    .filter(Boolean)
}

/**
 * Reads the checkout's HEAD log for merges, pulls and rebases made during the turn that began at `since` with HEAD at
 * `start`. Every provider's turn goes through here: an agent that runs `git merge main` or `git pull --rebase` must not
 * be shown as the author of what came in. Without a HEAD log, commits dated before the turn stand in for what arrived.
 */
export async function turnIntegration(cwd: string, start: string, since: number): Promise<TurnIntegration | null> {
  const moves = await headMoves(cwd, since)
  if (moves === null) return datedArrivals(cwd, start, since)
  const arrived = new Set<string>()
  let baseline: string | null = null
  let onto: { sha: string; from: string } | null = null
  for (const move of moves) {
    const subject = move.subject
    let upstream: string[] = []
    let ours = move.before || start
    if (/^(?:pull|rebase)\b[^:]*\(start\)/.test(subject)) {
      // The picks that follow already sit on top of `onto`; what came in is measured from where the rebase began.
      onto = { sha: move.sha, from: move.before || start }
      continue
    }
    if (/^(?:pull|rebase)\b[^:]*\(finish\)/.test(subject)) {
      if (onto) {
        upstream = [onto.sha]
        ours = onto.from
      }
      onto = null
    } else if (/^(?:merge|pull)\b[^:]*: Fast-forward/.test(subject)) upstream = [move.sha]
    else if (/^(?:merge|pull)\b/.test(subject) || /^commit \(merge\)/.test(subject))
      upstream = (await parents(cwd, move.sha).catch(() => [])).slice(1)
    if (!upstream.length) continue
    for (const tip of upstream)
      for (const path of await changedUpstream(cwd, ours, tip).catch(() => [])) arrived.add(path)
    baseline = move.sha
  }
  return baseline && arrived.size ? { arrived, baseline } : null
}

/** Paths changed by commits that reached HEAD during the turn but were made before it began. */
async function datedArrivals(cwd: string, start: string, since: number): Promise<TurnIntegration | null> {
  const out = await run(cwd, [
    'log',
    '-z',
    '--format=',
    '--name-only',
    '--no-renames',
    `--before=@${Math.floor(since / 1000) - 2}`,
    `${start}..HEAD`,
    '--',
  ]).catch(() => '')
  const arrived = new Set(
    out
      .split('\0')
      .map((path) => path.trim())
      .filter(Boolean),
  )
  return arrived.size ? { arrived, baseline: 'HEAD' } : null
}
