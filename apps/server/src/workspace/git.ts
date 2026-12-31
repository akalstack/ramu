// Git CLI wrapper. Every call uses an argument array (never a shell string)
// and an explicit, canonical working directory.
import { createHash } from 'node:crypto'
import { COMMIT_PAGE } from '@ramu/shared/commitPages'
import { parseConflicts } from '@ramu/shared/conflicts'
import { isProtectedBranch, syncConfirmationMessage, type SyncApproval } from '@ramu/shared/protectedBranch'
import { existsSync } from 'node:fs'
import { lstat, readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnCommand } from '../agent/spawnWorker'
import { reviewImageType } from '@ramu/shared/review/reviewImages'
import { environmentFor } from '../userEnvironment'
import { pushRunningHooks } from './pushHooks'
import type {
  DiffContents,
  GitCommitFile,
  GitWorkingFile,
  GitBranchInfo,
  GitCommit,
  GitCommitPage,
  GitFileState,
  GitStatus,
  GitStatusEntry,
  GitStash,
  GitOperation,
  PullMode,
  CommitBranchOptions,
} from '@ramu/shared/types'

export class GitError extends Error {
  constructor(
    message: string,
    readonly args: string[],
    readonly cwd: string,
    readonly exitCode: number | null,
    readonly stderr: string,
    /** What the command printed before it failed; `merge-tree` names the conflicted files there. */
    readonly stdout = '',
  ) {
    super(message)
  }
}

const MAX_BUFFER = 64 * 1024 * 1024

/** Another git process (a terminal, an editor, an agent) briefly holds the repository lock. */
const LOCKED = /Unable to create '[^']*\.lock': File exists|Another git process seems to be running/

/** Folders git could not start in because they are gone: a view that is still open asks again and again. */
const gone = new Set<string>()
/** The most of them remembered; one that is forgotten costs a failed start, which remembers it again. */
const GONE_KEPT = 200

/** Retries a briefly locked repository with quadratic backoff, like VS Code, instead of failing the action. */
/**
 * `env` adds variables for this one command, such as a throwaway GIT_INDEX_FILE. `timeoutMs` replaces the network
 * limit below.
 */
export async function git(cwd: string, args: string[], opts: GitOptions = {}): Promise<string> {
  if (gone.has(cwd)) {
    if (!existsSync(cwd)) throw folderGone(cwd, args)
    gone.delete(cwd)
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await gitOnce(cwd, args, opts)
    } catch (error) {
      // A missing folder and a missing git both fail to start as "spawn git ENOENT".
      if (error instanceof GitError && error.exitCode === null && !existsSync(cwd)) {
        if (gone.size >= GONE_KEPT) gone.clear()
        gone.add(cwd)
        throw folderGone(cwd, args)
      }
      if (attempt > 5 || !(error instanceof GitError) || !LOCKED.test(error.stderr ?? error.message)) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * attempt * 100))
    }
  }
}

const folderGone = (cwd: string, args: string[]) =>
  new GitError('That file or folder no longer exists.', args, cwd, null, '')

/** `encoding: 'base64'` carries a blob's bytes through unchanged, where UTF-8 decoding would mangle a binary file. */
type GitOptions = { input?: string; env?: Record<string, string>; timeoutMs?: number; encoding?: BufferEncoding }

/**
 * A command that talks to a remote can stall on a dead connection while it holds the repository lock, which leaves
 * every later fetch, commit and push waiting behind it. Push and pull also run hooks, so they get longer, but still
 * end before a client's request gives up, so the person sees why it failed.
 */
const NETWORK_LIMIT_MS: Record<string, number> = { fetch: 90_000, 'ls-remote': 90_000, push: 170_000, pull: 170_000 }

function gitOnce(cwd: string, args: string[], opts: GitOptions): Promise<string> {
  const limit = opts.timeoutMs ?? NETWORK_LIMIT_MS[args[0] ?? '']
  // Its own process group, so stopping it also ends the ssh, credential helper or hook it started.
  const group = limit !== undefined && process.platform !== 'win32'
  return new Promise((resolve, reject) => {
    const child = spawnCommand('git', args, {
      stderr: true,
      cwd,
      detached: group,
      // Never let Git block on an interactive prompt or open an editor.
      env: {
        ...process.env,
        ...environmentFor(cwd),
        ...opts.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_EDITOR: 'true',
        // A read such as status leaves the index alone, so it does not set off the checkout's watcher and another read.
        GIT_OPTIONAL_LOCKS: '0',
        LC_ALL: 'C',
      },
    })
    let settled = false
    let size = 0
    const out: Buffer[] = []
    const err: Buffer[] = []
    const stop = () => {
      try {
        if (group && child.pid) process.kill(-child.pid, 'SIGTERM')
        else child.kill('SIGTERM')
      } catch {
        // Already gone.
      }
    }
    const fail = (message: string, code: number | null, stderr: string, stdout = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new GitError(message, args, cwd, code, stderr, stdout))
    }
    const collect = (into: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BUFFER) {
        stop()
        fail(`git ${args[0]} failed: output exceeded ${MAX_BUFFER} bytes`, null, '')
      } else into.push(chunk)
    }
    child.stdout.on('data', collect(out))
    child.stderr!.on('data', collect(err))
    child.on('error', (error) => fail(`git ${args[0]} failed: ${error.message}`, null, ''))
    child.on('close', (code, signal) => {
      if (settled) return
      const stdout = Buffer.concat(out).toString(opts.encoding ?? 'utf8')
      const stderr = Buffer.concat(err).toString('utf8')
      if (code === 0) {
        settled = true
        clearTimeout(timer)
        resolve(stdout)
      } else fail(`git ${args[0]} failed: ${stderr.trim() || `exited with ${code ?? signal}`}`, code, stderr, stdout)
    })
    // A child that inherited git's output can keep it open after git exits, so the limit rejects without waiting for it.
    const timer =
      limit === undefined
        ? undefined
        : setTimeout(() => {
            stop()
            const seconds = Math.round(limit / 1000)
            fail(
              `git ${args[0]} did not finish within ${seconds} seconds and was stopped. Check the network connection and the remote, then try again.`,
              null,
              '',
            )
          }, limit)
    child.stdin.on('error', () => {
      // Git may exit before reading its input; the exit status reports why.
    })
    child.stdin.end(opts.input)
  })
}

/** Turns a plain folder into a repository, like VS Code's Initialize Repository. */
export async function initRepository(cwd: string): Promise<void> {
  await git(cwd, ['init'])
}

export async function topLevel(dir: string): Promise<string> {
  return (await git(dir, ['rev-parse', '--show-toplevel'])).trim()
}

export async function currentBranch(cwd: string): Promise<string | null> {
  // Opening a thread asks for its branch several times, and each Git start blocks the service while it forks: read HEAD
  // where it can be read, and ask Git only for a subfolder, a detached HEAD or a format the file does not hold.
  const read = await checkedOutBranch(cwd)
  if (read) return read
  const out = (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')).trim()
  return out || null
}

/**
 * The branch a checkout has out, read from its HEAD file so a thread list can name it on every refresh without
 * starting Git once per repository. Null when detached, not a repository or stored in a format this cannot read.
 */
export async function checkedOutBranch(root: string): Promise<string | null> {
  const branch = /^ref: refs\/heads\/(.+)$/m.exec((await headFile(root)) ?? '')?.[1]?.trim()
  // Reftable repositories keep this placeholder in HEAD; their real branch is not in the file.
  return branch && branch !== '.invalid' ? branch : null
}

/** Whether a checkout is on a commit and no branch, read the same way. */
export async function isDetached(root: string): Promise<boolean> {
  return /^[0-9a-f]{40,64}$/.test((await headFile(root))?.trim() ?? '')
}

async function headFile(root: string): Promise<string | null> {
  try {
    let gitDir = resolve(root, '.git')
    // A linked worktree or submodule keeps a file pointing at its real Git directory.
    if ((await stat(gitDir)).isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(await readFile(gitDir, 'utf8'))?.[1]?.trim()
      if (!pointer) return null
      gitDir = resolve(root, pointer)
    }
    return await readFile(resolve(gitDir, 'HEAD'), 'utf8')
  } catch {
    return null
  }
}

export async function headOid(cwd: string): Promise<string | null> {
  return (await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')).trim() || null
}

export async function branchExists(cwd: string, branch: string): Promise<boolean> {
  return git(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).then(
    () => true,
    () => false,
  )
}

const XY: Record<string, GitFileState | null> = {
  '.': null,
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'type-changed',
  U: 'unmerged',
}

/** Parses `git status --porcelain=v2 --branch -z`. */
export function parseStatus(raw: string): GitStatus {
  const status: GitStatus = {
    branch: null,
    detached: false,
    oid: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    entries: [],
  }
  const records = raw.split('\0')
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]
    if (!rec) continue
    if (rec.startsWith('# ')) {
      const [, key, ...rest] = rec.split(' ')
      const value = rest.join(' ')
      if (key === 'branch.oid') status.oid = value === '(initial)' ? null : value
      else if (key === 'branch.head') {
        status.detached = value === '(detached)'
        status.branch = status.detached ? null : value
      } else if (key === 'branch.upstream') status.upstream = value
      else if (key === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(value)
        if (m) {
          status.ahead = Number(m[1])
          status.behind = Number(m[2])
        }
      }
      continue
    }
    const type = rec[0]
    if (type === '?') {
      status.entries.push({ path: rec.slice(2), staged: null, unstaged: 'untracked' })
    } else if (type === '1') {
      // 1 XY sub mH mI mW hH hI path
      const parts = splitN(rec, ' ', 9)
      status.entries.push(entryFromXY(parts[1]!, parts[8]!))
    } else if (type === '2') {
      // 2 XY sub mH mI mW hH hI Xscore path\0origPath
      const parts = splitN(rec, ' ', 10)
      const entry = entryFromXY(parts[1]!, parts[9]!)
      entry.origPath = records[++i]
      status.entries.push(entry)
    } else if (type === 'u') {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const parts = splitN(rec, ' ', 11)
      status.entries.push({ path: parts[10]!, staged: 'unmerged', unstaged: 'unmerged' })
    }
  }
  return status
}

function entryFromXY(xy: string, path: string): GitStatusEntry {
  return { path, staged: XY[xy[0]!] ?? null, unstaged: XY[xy[1]!] ?? null }
}

/** Splits into at most n fields; the last field keeps any remaining separators (paths may contain spaces). */
function splitN(s: string, sep: string, n: number): string[] {
  const out: string[] = []
  let rest = s
  while (out.length < n - 1) {
    const idx = rest.indexOf(sep)
    if (idx < 0) break
    out.push(rest.slice(0, idx))
    rest = rest.slice(idx + 1)
  }
  out.push(rest)
  return out
}

export async function status(cwd: string): Promise<GitStatus> {
  const [raw, op, remotes] = await Promise.all([
    git(cwd, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    operation(cwd),
    git(cwd, ['remote']),
  ])
  const parsed = parseStatus(raw)
  await markResolved(cwd, parsed.entries)
  return { ...parsed, operation: op, remote: !!remotes.trim() }
}

/** Conflicted files past this many, or larger than this, are not read for markers; they stay plainly conflicted. */
const RESOLVED_CHECK_FILES = 200
const RESOLVED_CHECK_BYTES = 2 * 1024 * 1024

/**
 * Marks each conflicted text file whose conflict markers are all gone, edited by hand or by an agent, so Source
 * Control can offer to stage it rather than send the person back to a conflict that no longer exists.
 */
async function markResolved(cwd: string, entries: GitStatus['entries']): Promise<void> {
  const conflicted = entries.filter((entry) => entry.staged === 'unmerged').slice(0, RESOLVED_CHECK_FILES)
  if (!conflicted.length) return
  // Only a file both sides still have can be resolved by editing; one side deleting it still needs a choice.
  const stages = new Map<string, Set<string>>()
  for (const line of (await git(cwd, ['ls-files', '-u', '-z']).catch(() => '')).split('\0').filter(Boolean)) {
    const [meta, path] = line.split('\t')
    if (path) stages.set(path, (stages.get(path) ?? new Set()).add(meta!.split(' ')[2]!))
  }
  await Promise.all(
    conflicted.map(async (entry) => {
      const sides = stages.get(entry.path)
      if (!sides?.has('2') || !sides.has('3')) return
      const abs = resolve(cwd, entry.path)
      const info = await stat(abs).catch(() => null)
      if (!info?.isFile() || info.size > RESOLVED_CHECK_BYTES) return
      const bytes = await readFile(abs).catch(() => null)
      if (!bytes || bytes.includes(0)) return
      if (!parseConflicts(bytes.toString('utf8')).length) entry.resolved = true
    }),
  )
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
/** New files larger than this, or past the first few hundred, are left out of the line count. */
const COUNT_LIMIT = { bytes: 1_000_000, files: 300 }

const lineCount = (text: Buffer) => {
  const lines = text.toString('utf8').split('\n').length
  return text.at(-1) === 10 ? lines - 1 : lines
}

/** Lines added and removed across every uncommitted change, staged or not, including new files. Binary files count as none. */
export async function lineStats(cwd: string): Promise<{ added: number; removed: number }> {
  const base = (await headOid(cwd)) ?? EMPTY_TREE
  const [diff, untracked] = await Promise.all([
    git(cwd, ['-c', 'core.quotePath=false', 'diff', base, '--numstat', '--no-renames', '--no-ext-diff', '-z']),
    git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  let added = 0,
    removed = 0
  for (const line of diff.split('\0')) {
    const [plus, minus] = line.split('\t')
    if (plus && plus !== '-') added += Number(plus) || 0
    if (minus && minus !== '-') removed += Number(minus) || 0
  }
  for (const path of untracked.split('\0').filter(Boolean).slice(0, COUNT_LIMIT.files)) {
    try {
      const file = resolve(cwd, path)
      if ((await stat(file)).size > COUNT_LIMIT.bytes) continue
      const text = await readFile(file)
      if (text.includes(0)) continue
      added += lineCount(text)
    } catch {}
  }
  return { added, removed }
}

/** `git diff --numstat -z --no-renames`, by path: null for a binary file. */
function numstat(out: string): Map<string, { added: number; removed: number } | null> {
  const files = new Map<string, { added: number; removed: number } | null>()
  for (const line of out.split('\0').filter(Boolean)) {
    const [plus, minus, ...path] = line.split('\t')
    files.set(path.join('\t'), plus === '-' ? null : { added: Number(plus) || 0, removed: Number(minus) || 0 })
  }
  return files
}

/**
 * The size of each uncommitted change, its staged and unstaged part apart, with a fingerprint that differs once either
 * side of it changes, so a Viewed tick stays only on what was read. A new file too large to count has no lines.
 */
export async function workingFiles(cwd: string): Promise<GitWorkingFile[]> {
  const head = (await headOid(cwd)) ?? EMPTY_TREE
  const raw = ['--raw', '--no-abbrev', '--no-renames', '--no-ext-diff', '-z']
  const counts = ['--numstat', '--no-renames', '--no-ext-diff', '-z']
  const [stagedRaw, stagedCounts, unstagedRaw, unstagedCounts, untracked] = await Promise.all([
    git(cwd, ['diff', '--cached', ...raw, head]),
    git(cwd, ['diff', '--cached', ...counts, head]),
    git(cwd, ['diff', ...raw]),
    git(cwd, ['diff', ...counts]),
    git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  const onDisk = async (path: string) => {
    const info = await lstat(resolve(cwd, path)).catch(() => null)
    return info ? `${info.size}:${info.mtimeMs}` : 'gone'
  }
  const side = async (list: string, lines: ReturnType<typeof numstat>, staged: boolean) => {
    const fields = list.split('\0').filter(Boolean)
    const files: Promise<GitWorkingFile>[] = []
    for (let index = 0; index + 1 < fields.length; index += 2) {
      // `:<mode> <mode> <object> <object> <state>`; the working file has no object, so its size and time stand in.
      const [, , from, to] = fields[index]!.split(' ')
      const path = fields[index + 1]!
      const count = lines.get(path)
      files.push(
        (async () => ({
          path,
          staged,
          ...(count ?? {}),
          ...(count === null ? { binary: true as const } : {}),
          signature: `${from}:${staged ? to : await onDisk(path)}`,
        }))(),
      )
    }
    return Promise.all(files)
  }
  const fresh = async (path: string, index: number): Promise<GitWorkingFile> => {
    const file: GitWorkingFile = { path, staged: false, signature: await onDisk(path) }
    try {
      const at = resolve(cwd, path)
      const info = await lstat(at)
      if (index >= COUNT_LIMIT.files || !info.isFile() || info.size > COUNT_LIMIT.bytes) return file
      const text = await readFile(at)
      return text.includes(0) ? { ...file, binary: true } : { ...file, added: lineCount(text), removed: 0 }
    } catch {
      return file
    }
  }
  const [staged, unstaged, added] = await Promise.all([
    side(stagedRaw, numstat(stagedCounts), true),
    side(unstagedRaw, numstat(unstagedCounts), false),
    Promise.all(untracked.split('\0').filter(Boolean).map(fresh)),
  ])
  return [...staged, ...unstaged, ...added]
}

/** A rebase or merge in progress. --git-path resolves per-worktree state, where `.git` may be a file. */
export async function operation(cwd: string): Promise<GitOperation | null> {
  const [merge, apply, mergeHead] = (
    await git(cwd, [
      'rev-parse',
      '--git-path',
      'rebase-merge',
      '--git-path',
      'rebase-apply',
      '--git-path',
      'MERGE_HEAD',
    ])
  )
    .trim()
    .split('\n')
    .map((path) => resolve(cwd, path))
  if (existsSync(merge!) || existsSync(apply!)) return 'rebase'
  return existsSync(mergeHead!) ? 'merge' : null
}

/** Where one side of a diff comes from: a Git object such as `HEAD:path`, a working-tree file, or nowhere. */
type DiffSource = { object: string } | { file: string } | null

/** Larger sides are not diffed as text, matching what the editor opens. */
const MAX_DIFF_TEXT_BYTES = 20 * 1024 * 1024
/** Matches the image preview's limit, so a diff never carries more than the preview would. */
const MAX_DIFF_IMAGE_BYTES = 10 * 1024 * 1024

async function sourceSize(cwd: string, source: DiffSource): Promise<number | null> {
  if (!source) return null
  if ('file' in source)
    return stat(source.file).then(
      (s) => (s.isFile() ? s.size : null),
      () => null,
    )
  return git(cwd, ['cat-file', '-s', source.object]).then(
    (out) => Number(out.trim()),
    () => null,
  )
}

async function sourceBytes(cwd: string, source: DiffSource): Promise<Buffer | null> {
  if (!source) return null
  if ('file' in source) return readFile(source.file).catch(() => null)
  return git(cwd, ['cat-file', 'blob', source.object], { encoding: 'base64' }).then(
    (out) => Buffer.from(out, 'base64'),
    () => null,
  )
}

/**
 * Both sides as text, or, for an image or other binary file, empty text with each side's size, plus the picture as a
 * data URL when `images` asks for it: decoding those bytes as UTF-8 would show an empty or garbled diff.
 */
async function diffContents(
  cwd: string,
  path: string,
  original: DiffSource,
  modified: DiffSource,
  images: boolean,
): Promise<DiffContents> {
  const [originalSize, modifiedSize] = await Promise.all([sourceSize(cwd, original), sourceSize(cwd, modified)])
  const imageType = reviewImageType(path)
  if (!imageType && [originalSize, modifiedSize].every((size) => size === null || size <= MAX_DIFF_TEXT_BYTES)) {
    const [before, after] = await Promise.all([sourceBytes(cwd, original), sourceBytes(cwd, modified)])
    // A NUL byte means binary data, as Git itself decides.
    if (![before, after].some((bytes) => bytes?.subarray(0, 8192).includes(0)))
      return { original: before?.toString('utf8') ?? '', modified: after?.toString('utf8') ?? '' }
  }
  const side = async (source: DiffSource, size: number | null) => {
    if (size === null) return null
    if (!imageType || !images || size > MAX_DIFF_IMAGE_BYTES) return { size }
    const bytes = await sourceBytes(cwd, source)
    return bytes ? { size, url: `data:${imageType};base64,${bytes.toString('base64')}` } : { size }
  }
  const [before, after] = await Promise.all([side(original, originalSize), side(modified, modifiedSize)])
  return { original: '', modified: '', binary: { original: before, modified: after } }
}

/**
 * A working change of `path`: HEAD to the index when `staged` is true, otherwise the index (or HEAD for 'all') to the
 * working file at `file`, which the caller has already resolved inside the checkout.
 */
export function workingDiff(
  cwd: string,
  path: string,
  file: string,
  staged: boolean | 'all',
  images = false,
): Promise<DiffContents> {
  return diffContents(
    cwd,
    path,
    { object: staged === false ? `:${path}` : `HEAD:${path}` },
    staged === true ? { object: `:${path}` } : { file },
    images,
  )
}

/** Tracked plus untracked-but-not-ignored files, relative to cwd. */
export async function listFiles(cwd: string): Promise<string[]> {
  const out = await git(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--deduplicate'])
  return out.split('\0').filter(Boolean)
}

export async function stage(cwd: string, paths: string[]): Promise<void> {
  if (paths.length) await git(cwd, ['--literal-pathspecs', 'add', '--all', '--', ...paths])
}

export async function unstage(cwd: string, paths: string[]): Promise<void> {
  if (!paths.length) return
  if (await headOid(cwd)) await git(cwd, ['--literal-pathspecs', 'restore', '--staged', '--', ...paths])
  else await git(cwd, ['--literal-pathspecs', 'rm', '--cached', '--quiet', '-r', '--', ...paths])
}

export async function discardTracked(cwd: string, paths: string[]): Promise<void> {
  if (paths.length) await git(cwd, ['--literal-pathspecs', 'restore', '--worktree', '--', ...paths])
}

export async function undoCommit(cwd: string, expectedHead: string): Promise<string> {
  const current = await status(cwd)
  if (current.oid !== expectedHead) throw new Error('The latest commit changed. Refresh before undoing it.')
  if (current.detached || current.operation || current.entries.some((entry) => entry.staged === 'unmerged'))
    throw new Error('Resolve the repository state before undoing a commit.')
  if (current.upstream && current.ahead === 0)
    throw new Error('This commit is already on the upstream branch. Use a revert instead.')
  const message = (await git(cwd, ['log', '-1', '--format=%B', expectedHead])).trimEnd()
  await git(cwd, ['reset', '--soft', `${expectedHead}^`])
  return message
}

/** A lowercase, ref-safe fragment of at most 64 characters (as T3 Code does); empty when nothing usable is left. */
export function sanitizeBranchFragment(raw: string): string {
  const fragment = raw
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/^[./\s_-]+|[./\s_-]+$/g, '')
    .replace(/[^a-z0-9/_-]+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/-+/g, '-')
    .replace(/^[./_-]+|[./_-]+$/g, '')
    .slice(0, 64)
    .replace(/[./_-]+$/g, '')
  return fragment
}

/** Used when neither the model nor the commit subject gives a usable name: different each time, as the dialog used to suggest. */
const fallbackBranchFragment = () => `changes-${Date.now().toString(36)}`

/** Keeps a namespace the name already has; otherwise it goes under `feature/`. */
export function featureBranchName(raw: string): string {
  const fragment = sanitizeBranchFragment(raw) || fallbackBranchFragment()
  return fragment.includes('/') ? fragment : `feature/${fragment}`
}

/** A free name: each path part blocked by an existing branch (or, for the last part, its children) gets `-2`, `-3`… */
export function uniqueFeatureBranch(existing: readonly string[], preferred?: string): string {
  const names = existing.map((name) => name.toLowerCase()),
    taken = new Set(names)
  const parts = featureBranchName(preferred ?? '').split('/')
  let resolved = ''
  parts.forEach((part, index) => {
    const base = resolved ? `${resolved}/${part}` : part
    let candidate = base
    for (
      let suffix = 2;
      taken.has(candidate) || (index === parts.length - 1 && names.some((name) => name.startsWith(`${candidate}/`)));
      suffix++
    )
      candidate = `${base}-${suffix}`
    resolved = candidate
  })
  return resolved
}

/** The subject line, minus a Conventional Commits `type(scope):` prefix, which makes a poor branch name. */
const branchHint = (message: string) => (message.trim().split('\n')[0] ?? '').replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')

export async function commit(
  cwd: string,
  message: string,
  amendHead?: string,
  branchOptions?: CommitBranchOptions,
): Promise<string> {
  // The message goes through stdin so it never needs quoting.
  if (amendHead) {
    const current = await status(cwd)
    if (current.oid !== amendHead) throw new Error('The latest commit changed. Refresh before amending it.')
    if (current.operation || current.entries.some((entry) => entry.staged === 'unmerged'))
      throw new Error('Finish the Git operation and resolve conflicts before amending.')
  }
  if (!message.trim() && !amendHead) throw new Error('A commit message is required.')
  if (branchOptions) {
    if ((await currentBranch(cwd)) !== branchOptions.expectedBranch)
      throw new Error('The current branch changed. Review the commit destination again.')
    if (branchOptions.newBranch || branchOptions.autoBranch) {
      if (amendHead) throw new Error('Amend cannot create a feature branch.')
      const current = await status(cwd)
      if (current.operation || current.entries.some((entry) => entry.staged === 'unmerged'))
        throw new Error('Finish the Git operation and resolve conflicts before creating a feature branch.')
      if (!current.entries.some((entry) => entry.staged))
        throw new Error('Stage changes before committing on a feature branch.')
      const name = branchOptions.autoBranch
        ? uniqueFeatureBranch(
            (await git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n').filter(Boolean),
            branchOptions.newBranch || branchHint(message),
          )
        : branchOptions.newBranch!
      await git(cwd, ['check-ref-format', '--branch', name])
      // Starting at HEAD preserves both the index and working tree, including dirty files.
      await git(cwd, ['-c', 'branch.autoSetupMerge=false', 'switch', '-c', name])
    }
  }
  const args = [
    'commit',
    ...(amendHead ? ['--amend'] : []),
    ...(message.trim() ? ['--file=-', '--cleanup=strip'] : ['--no-edit']),
  ]
  await git(cwd, args, message.trim() ? { input: message } : undefined)
  return (await headOid(cwd)) ?? ''
}

async function configValue(cwd: string, key: string): Promise<string> {
  return (await git(cwd, ['config', '--get', key]).catch(() => '')).trim()
}

/**
 * The remote a branch publishes to, chosen the way Git itself would: the branch's `pushRemote`, then
 * `remote.pushDefault`, then `origin`, then the only remote. `remote` is null when several remotes leave it ambiguous.
 */
export async function publishRemote(
  cwd: string,
  branch: string | null,
): Promise<{ remote: string | null; remotes: string[] }> {
  const remotes = (await git(cwd, ['remote'])).trim().split('\n').filter(Boolean)
  // Both settings in one read: every thread list asks this for each thread, and each Git process started holds the
  // host up for a moment.
  const own = branch ? `|branch\\.${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.pushremote` : ''
  const lines = (await git(cwd, ['config', '--get-regexp', `^(remote\\.pushdefault${own})$`]).catch(() => ''))
    .split('\n')
    .filter(Boolean)
  // Git names the last value set, as `git config --get` does.
  const valueOf = (key: string) =>
    lines
      .findLast((line) => line.startsWith(`${key} `))
      ?.slice(key.length + 1)
      .trim() ?? ''
  const configured = [branch ? valueOf(`branch.${branch}.pushremote`) : '', valueOf('remote.pushdefault')].find(
    (name) => name && remotes.includes(name),
  )
  const remote = configured ?? (remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0]! : null)
  return { remote, remotes }
}

/**
 * The remotes to choose between before publishing a branch that has no upstream, or null when nothing needs choosing
 * (an upstream exists, one remote is the clear destination, or there is no remote at all).
 */
export async function remoteChoices(cwd: string): Promise<string[] | null> {
  const s = await status(cwd)
  if (!s.branch || s.upstream) return null
  const { remote, remotes } = await publishRemote(cwd, s.branch)
  return remote || remotes.length < 2 ? null : remotes
}

/** Why a branch cannot be published when several remotes leave the destination ambiguous. */
export function ambiguousRemoteMessage(remotes: string[]): string {
  return `This repository has several remotes (${remotes.join(', ')}) and none is named origin. Choose one when you publish, or set git config remote.pushDefault <name>.`
}

/** A local branch's tip by its full ref, or null where this repository has no such branch. */
export async function localBranch(cwd: string, ref: string): Promise<{ ref: string; oid: string } | null> {
  const oid = (await git(cwd, ['rev-parse', '--verify', '--quiet', ref]).catch(() => '')).trim()
  return oid ? { ref, oid } : null
}

/** Fetches one branch and names where it landed, so a new worktree can start there without touching this checkout. */
export async function fetchedBranch(cwd: string, branch: string): Promise<{ ref: string; oid: string }> {
  const { remote } = await publishRemote(cwd, branch)
  if (!remote) throw new Error('This repository has no remote to fetch that branch from.')
  await git(cwd, ['fetch', '--no-tags', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`])
  const ref = `refs/remotes/${remote}/${branch}`
  return { ref, oid: (await git(cwd, ['rev-parse', '--verify', ref])).trim() }
}

/**
 * The remote's default branch, fetched now, so a new worktree starts from what is shipped rather than from whatever
 * this checkout last pulled or has checked out. Null without a remote or a known default branch, or when the fetch
 * fails (offline): the caller then starts from this checkout.
 */
export async function freshDefaultBranch(cwd: string): Promise<{ ref: string; oid: string } | null> {
  const { defaultBranch } = await commitBranchInfo(cwd)
  if (!defaultBranch) return null
  return fetchedBranch(cwd, defaultBranch).catch(() => null)
}

/** Fetches a ref that is not a branch of the remote (a fork's pull request head) to a Ramu-owned ref. */
export async function fetchedRef(cwd: string, ref: string, name: string): Promise<{ ref: string; oid: string }> {
  const { remote } = await publishRemote(cwd, null)
  if (!remote) throw new Error('This repository has no remote to fetch that pull request from.')
  const local = `refs/ramu/checkout/${name}`
  await git(cwd, ['fetch', '--no-tags', remote, `+${ref}:${local}`])
  return { ref: local, oid: (await git(cwd, ['rev-parse', '--verify', local])).trim() }
}

/** The facts Continue on another host shows: what travels as a commit, and what stays behind. */
export async function continuationFacts(cwd: string) {
  const branch = (await currentBranch(cwd)) ?? ''
  const { remote } = await publishRemote(cwd, branch)
  const remoteUrl = remote ? (await git(cwd, ['remote', 'get-url', remote])).trim() : ''
  const local = (await git(cwd, ['rev-parse', 'HEAD'])).trim()
  const dirtyFiles = (await git(cwd, ['status', '--porcelain'])).split('\n').filter(Boolean).length
  const tracking = remote && branch ? `refs/remotes/${remote}/${branch}` : ''
  const pushedAt = tracking ? await git(cwd, ['rev-parse', '--verify', tracking]).catch(() => '') : ''
  const unpushed = pushedAt.trim()
    ? Number((await git(cwd, ['rev-list', '--count', `${tracking}..HEAD`])).trim())
    : Number((await git(cwd, ['rev-list', '--count', 'HEAD'])).trim())
  return { branch, remoteUrl, commit: pushedAt.trim() || local, dirtyFiles, unpushed, pushed: !!pushedAt.trim() }
}

/**
 * The branch name on the remote: the upstream's when it tracks one (local names may differ), else the local name. A
 * branch that tracks the default branch was started from it and publishes under its own name.
 */
export async function publishedBranch(cwd: string, branch: string): Promise<string> {
  const merge = (await git(cwd, ['config', '--get', `branch.${branch}.merge`]).catch(() => '')).trim()
  if (!merge.startsWith('refs/heads/')) return branch
  const tracked = merge.slice('refs/heads/'.length)
  return tracked === (await commitBranchInfo(cwd)).defaultBranch ? branch : tracked
}

/**
 * The remote branches a checkout that just pushed may have pushed to: its own, or when that is not at this commit
 * (`git push origin HEAD:other`), every one that is. The default branch is never among them.
 */
export async function pushedBranches(cwd: string): Promise<string[]> {
  const { branch, defaultBranch } = await commitBranchInfo(cwd)
  const own = branch && (await publishedBranch(cwd, branch))
  const listed = await git(cwd, [
    'for-each-ref',
    '--points-at',
    'HEAD',
    '--format=%(refname:lstrip=3)',
    'refs/remotes',
  ]).catch(() => '')
  const here = [...new Set(listed.split('\n').map((name) => name.trim()))].filter(
    (name) => name && name !== 'HEAD' && name !== defaultBranch,
  )
  return own && own !== defaultBranch && here.includes(own) ? [own] : here
}

/** Prefer the remote's recorded HEAD; common names cover repositories without one. No network request. */
export async function commitBranchInfo(cwd: string): Promise<{ branch: string | null; defaultBranch: string | null }> {
  const branch = await currentBranch(cwd)
  const { remote } = await publishRemote(cwd, branch)
  if (remote) {
    const ref = (await git(cwd, ['symbolic-ref', '--quiet', `refs/remotes/${remote}/HEAD`]).catch(() => '')).trim()
    if (ref.startsWith(`refs/remotes/${remote}/`))
      return { branch, defaultBranch: ref.slice(`refs/remotes/${remote}/`.length) }
  }
  for (const name of ['main', 'master'])
    if ((await branchExists(cwd, name)) || branch === name) return { branch, defaultBranch: name }
  return { branch, defaultBranch: null }
}

/** The repository a checkout belongs to: a worktree and the checkout it was added from answer the same. */
export async function commonGitDir(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim()
}

/** Git reads every worktree of a repository before it adds one, and gives up on one another command is just writing. */
const HALF_WRITTEN_WORKTREE = /failed to read .*[/\\]worktrees[/\\].*commondir/
const WORKTREE_ADD_TRIES = 5
const WORKTREE_ADD_AGAIN_MS = 100

export async function worktreeAddExistingBranch(repoRoot: string, path: string, branch: string): Promise<void> {
  for (let attempt = 1; ; attempt++)
    try {
      // Git writes the files on as many workers as the machine has cores: about twice as fast for a few thousand files.
      await git(repoRoot, ['-c', 'checkout.workers=0', 'worktree', 'add', '--', path, branch])
      return
    } catch (error) {
      if (attempt === WORKTREE_ADD_TRIES || !HALF_WRITTEN_WORKTREE.test(String(error))) throw error
      await new Promise((resolve) => setTimeout(resolve, WORKTREE_ADD_AGAIN_MS * attempt))
    }
}

/** Removes a worktree; git itself refuses if it has changes, unless `discardChanges` says to lose them. */
export async function worktreeRemove(repoRoot: string, path: string, discardChanges = false): Promise<void> {
  await git(repoRoot, ['worktree', 'remove', ...(discardChanges ? ['--force'] : []), '--', path])
}

/**
 * Commits on this checkout's HEAD that no other branch and no remote branch holds: work that would be lost with the
 * checkout and its branch. Zero for a detached HEAD already on some branch.
 */
export async function unsavedCommits(cwd: string): Promise<number> {
  const branch = (await git(cwd, ['branch', '--show-current'])).trim()
  const out = await git(cwd, [
    'rev-list',
    '--count',
    'HEAD',
    '--not',
    ...(branch ? [`--exclude=${branch}`] : []),
    '--branches',
    '--remotes',
  ])
  return Number(out.trim()) || 0
}

export async function worktreePaths(repoRoot: string): Promise<string[]> {
  const out = await git(repoRoot, ['worktree', 'list', '--porcelain', '-z'])
  return out
    .split('\0')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length))
}

/**
 * Why a checkout cannot safely be switched to `branch`: uncommitted work would travel along, the branch is gone, or
 * another folder has it checked out.
 */
export async function switchObstacle(cwd: string, branch: string): Promise<'changes' | 'missing' | 'elsewhere' | null> {
  if ((await git(cwd, ['status', '--porcelain'])).trim()) return 'changes'
  const exists = await git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(
    () => true,
    () => false,
  )
  if (!exists) return 'missing'
  const trees = await git(cwd, ['worktree', 'list', '--porcelain', '-z'])
  return trees.split('\0').includes(`branch refs/heads/${branch}`) ? 'elsewhere' : null
}

const COMMIT_FORMAT = '--format=%H%x00%h%x00%an%x00%at%x00%s%x00%D'

const parseCommits = (text: string, mark: (oid: string) => Partial<GitCommit>): GitCommit[] =>
  text
    .trimEnd()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [oid, shortOid, author, timestamp, subject, refs] = line.split('\0')
      return {
        oid: oid!,
        shortOid: shortOid!,
        author: author!,
        timestamp: Number(timestamp) * 1000,
        subject: subject!,
        refs: refs ?? '',
        ...mark(oid!),
      }
    })

/**
 * The newest `count` commits not yet on the upstream. A branch without one is compared with every remote branch
 * instead, so a never-published branch is marked; a repository with no remote has nothing to push to and marks nothing.
 */
async function outgoingCommits(cwd: string, count: number): Promise<Set<string>> {
  const ahead = await git(cwd, ['rev-list', `--max-count=${count}`, '@{upstream}..HEAD']).catch(async () =>
    (await git(cwd, ['remote'])).trim()
      ? git(cwd, ['rev-list', `--max-count=${count}`, 'HEAD', '--not', '--remotes']).catch(() => '')
      : '',
  )
  return new Set(ahead.split('\n').filter(Boolean))
}

export async function history(cwd: string): Promise<GitCommit[]> {
  if (!(await headOid(cwd))) return []
  const [raw, outgoing, behind] = await Promise.all([
    git(cwd, ['log', `--max-count=${COMMIT_PAGE}`, COMMIT_FORMAT]),
    outgoingCommits(cwd, COMMIT_PAGE),
    // What the upstream has that this branch does not, as of the last fetch: listed first, as a pull would add them.
    git(cwd, ['log', `--max-count=${COMMIT_PAGE}`, COMMIT_FORMAT, 'HEAD..@{upstream}']).catch(() => ''),
  ])
  return [
    ...parseCommits(behind, () => ({ outgoing: false, incoming: true })),
    ...parseCommits(raw, (oid) => ({ outgoing: outgoing.has(oid) })),
  ]
}

/** What `head` leads to after its first `skip` commits, in the order `history` lists them. */
export async function historyPage(cwd: string, head: string, skip: number, limit: number): Promise<GitCommitPage> {
  const [raw, outgoing] = await Promise.all([
    git(cwd, ['log', `--skip=${skip}`, `--max-count=${limit + 1}`, COMMIT_FORMAT, head, '--']),
    outgoingCommits(cwd, skip + limit),
  ])
  const commits = parseCommits(raw, (oid) => ({ outgoing: outgoing.has(oid) }))
  return { commits: commits.slice(0, limit), more: commits.length > limit }
}

export async function branches(cwd: string): Promise<GitBranchInfo[]> {
  const raw = await git(cwd, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)%00%(HEAD)%00%(upstream:short)%00%(worktreepath)',
    'refs/heads',
  ])
  return raw
    .trimEnd()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name, current, upstream, worktree] = line.split('\0')
      // `%(worktreepath)` names every worktree with the branch checked out, this one too, where `%(HEAD)` marks it.
      return {
        name: name!,
        current: current === '*',
        upstream: upstream ?? '',
        worktree: worktree ?? '',
        otherWorktree: !!worktree && current !== '*',
      }
    })
}
/** `action` finishes the sentence "Commit or stash your working changes before …". */
export async function requireClean(
  cwd: string,
  autostash = false,
  action = 'switching branches or pulling',
): Promise<void> {
  const current = await status(cwd)
  if (current.operation)
    throw new Error(`A ${current.operation} is in progress. Continue or abort it in Changes first.`)
  if (current.entries.length && (!autostash || current.entries.some((entry) => entry.staged === 'unmerged')))
    throw new Error(`Commit or stash your working changes before ${action}. Ramu does not stash them automatically.`)
}
export async function createBranch(cwd: string, name: string): Promise<void> {
  await requireClean(cwd)
  await git(cwd, ['check-ref-format', '--branch', name])
  await git(cwd, ['switch', '-c', name])
}
/** Creates a branch at another branch's tip and switches to it. The checkout must be clean. */
export async function createBranchFrom(cwd: string, name: string, from: string): Promise<void> {
  await requireClean(cwd)
  await git(cwd, ['check-ref-format', '--branch', name])
  if (!(await branchExists(cwd, from))) throw new Error('Select an existing local branch to start from')
  await git(cwd, ['switch', '-c', name, from])
}
/** Renames the checked-out branch. Its remote branch is not touched. */
export async function renameBranch(cwd: string, name: string): Promise<void> {
  const current = await currentBranch(cwd)
  if (!current) throw new Error('Switch to a branch before renaming it')
  await git(cwd, ['check-ref-format', '--branch', name])
  if (await branchExists(cwd, name)) throw new Error(`A branch named ${name} already exists`)
  await git(cwd, ['branch', '-m', '--', current, name])
}
/** Merges a local branch into the checked-out one. A conflict leaves the merge in progress to resolve in Changes. */
export async function mergeBranch(cwd: string, name: string): Promise<void> {
  await requireClean(cwd)
  await git(cwd, ['check-ref-format', '--branch', name])
  if (!(await branchExists(cwd, name))) throw new Error('Select an existing local branch')
  if ((await currentBranch(cwd)) === name) throw new Error('Choose a different branch to merge into this one')
  try {
    await git(cwd, ['merge', '--no-edit', '--no-autostash', '--', name])
  } catch (error) {
    if (!(await operation(cwd))) throw error
    throw new Error(
      'Merge stopped on conflicts. Resolve and stage them in Changes, then Continue, or Abort the merge.',
      { cause: error },
    )
  }
}
/** Starts a branch at HEAD and switches to it, keeping uncommitted changes. The branch we leave is not touched. */
export async function branchFromHere(cwd: string, name: string): Promise<void> {
  await git(cwd, ['check-ref-format', '--branch', name])
  await git(cwd, ['switch', '-c', name])
}
export async function deleteBranch(cwd: string, name: string): Promise<void> {
  await git(cwd, ['check-ref-format', '--branch', name])
  await git(cwd, ['branch', '-d', '--', name])
}
export async function stashes(cwd: string): Promise<GitStash[]> {
  const output = await git(cwd, ['stash', 'list', '--format=%H%x00%gd%x00%s'])
  return output
    .trimEnd()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [oid, ref, subject] = line.split('\0')
      return { oid: oid!, ref: ref!, subject: subject! }
    })
}
/** A stash's third parent stores files captured with --include-untracked or --all. */
async function stashUntrackedParent(cwd: string, oid: string): Promise<string | undefined> {
  if (!/^[a-f0-9]{40,64}$/.test(oid)) throw new Error('Invalid stash identifier')
  const parents = (await git(cwd, ['rev-list', '--parents', '-n', '1', oid])).trim().split(' ').slice(1)
  if (parents.length < 2) throw new Error('This commit is not a stash')
  return parents[2]
}
export async function stashFiles(cwd: string, oid: string): Promise<GitCommitFile[]> {
  const untracked = await stashUntrackedParent(cwd, oid)
  const [trackedFiles, untrackedFiles] = await Promise.all([
    commitFiles(cwd, oid),
    untracked ? commitFiles(cwd, untracked) : [],
  ])
  return [...trackedFiles, ...untrackedFiles]
}
export async function stashFileDiff(cwd: string, oid: string, path: string, images = false): Promise<DiffContents> {
  const untracked = await stashUntrackedParent(cwd, oid)
  if ((await commitFiles(cwd, oid)).some((file) => file.path === path)) return commitFileDiff(cwd, oid, path, images)
  if (untracked) return commitFileDiff(cwd, untracked, path, images)
  throw new Error('This file is not part of the selected stash')
}
export async function stash(cwd: string, name: string, stagedOnly = false, paths?: string[]): Promise<void> {
  const current = await status(cwd)
  if (!current.oid || !current.entries.length || current.entries.some((entry) => entry.staged === 'unmerged'))
    throw new Error('Stash requires an existing commit and changes without merge conflicts.')
  if (stagedOnly && !current.entries.some((entry) => entry.staged))
    throw new Error('There are no staged changes to stash.')
  // --staged needs Git 2.35+; older versions report their own error.
  await git(cwd, [
    // Only for named files: with it, a stash of everything leaves untracked files behind.
    ...(paths?.length ? ['--literal-pathspecs'] : []),
    'stash',
    'push',
    ...(stagedOnly ? ['--staged'] : ['--include-untracked']),
    '--message',
    name || 'Ramu workspace changes',
    ...(paths?.length ? ['--', ...paths] : []),
  ])
}
/** Applies a stash and removes it. pop and drop take a stash@{n} reference, not an oid. */
export async function popStash(cwd: string, oid: string): Promise<void> {
  await requireClean(cwd, false, 'popping a stash')
  const entry = (await stashes(cwd)).find((item) => item.oid === oid)
  if (!entry) throw new Error('This stash is no longer available. Refresh first.')
  await git(cwd, ['stash', 'pop', '--index', entry.ref])
}
export async function applyStash(cwd: string, oid: string): Promise<void> {
  await requireClean(cwd, false, 'applying a stash')
  if (!(await stashes(cwd)).some((entry) => entry.oid === oid))
    throw new Error('This stash is no longer available. Refresh first.')
  await git(cwd, ['stash', 'apply', '--index', oid])
}
export async function dropStash(cwd: string, oid: string): Promise<void> {
  const entry = (await stashes(cwd)).find((entry) => entry.oid === oid)
  if (!entry) throw new Error('This stash is no longer available. Refresh first.')
  await git(cwd, ['stash', 'drop', entry.ref])
}
export async function checkout(cwd: string, branch: string): Promise<void> {
  await requireClean(cwd)
  if (!(await branchExists(cwd, branch))) throw new Error('Select an existing local branch')
  await git(cwd, ['switch', '--', branch])
}
export async function fetch(cwd: string): Promise<void> {
  await git(cwd, ['fetch', '--all'])
}
/**
 * Background fetch: only the remote the current branch follows, since that is what its ahead/behind counts read.
 * Resolves whether the upstream moved. A repository with no remote is left alone.
 */
export async function fetchCurrent(cwd: string): Promise<boolean> {
  const current = await status(cwd)
  if (!current.remote) return false
  const upstream = () => git(cwd, ['rev-parse', '--verify', '--quiet', '@{upstream}']).catch(() => null)
  const tracked = current.branch ? await configValue(cwd, `branch.${current.branch}.remote`) : null
  const remote = tracked && tracked !== '.' ? tracked : (await publishRemote(cwd, current.branch)).remote
  const before = await upstream()
  await git(cwd, remote ? ['fetch', '--', remote] : ['fetch', '--all'])
  return before !== (await upstream())
}
/** Integrate fetched commits only when no local work needs to be reconciled. */
export async function autoPull(cwd: string): Promise<boolean> {
  const current = await status(cwd)
  if (
    !current.branch ||
    !current.upstream ||
    !current.behind ||
    current.ahead ||
    current.entries.length ||
    current.operation
  )
    return false
  const target = (await git(cwd, ['rev-parse', '--verify', '@{upstream}'])).trim()
  // Do not inherit merge.autoStash, pull.rebase, or pull.ff from user configuration.
  await git(cwd, ['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', '--no-edit', target])
  return true
}
const PULL_FLAGS: Record<PullMode, string[]> = {
  rebase: ['--rebase', '--autostash'],
  // --ff overrides a global pull.ff=only so merge mode can create a merge commit.
  merge: ['--no-rebase', '--ff', '--autostash'],
  'ff-only': ['--ff-only', '--autostash'],
}
/** Explicit flags: recent Git refuses divergent pulls when no mode is configured. */
export async function pull(cwd: string, mode: PullMode = 'rebase'): Promise<void> {
  await requireClean(cwd, true)
  try {
    await git(cwd, ['pull', ...PULL_FLAGS[mode]])
  } catch (error) {
    // A conflict leaves the checkout mid-rebase or mid-merge; say what to do instead of echoing Git's hints.
    const op = await operation(cwd)
    if (!op) throw error
    const conflicted = (await status(cwd)).entries.filter((entry) => entry.staged === 'unmerged').length
    throw new Error(
      `Pull stopped on ${conflicted === 1 ? 'a conflict in 1 file' : `conflicts in ${conflicted} files`}. Resolve and stage ${conflicted === 1 ? 'it' : 'them'} in Changes, then Continue, or Abort the ${op}. Nothing was pushed.`,
      { cause: error },
    )
  }
  // Git can exit successfully when restoring the autostash leaves conflicts.
  if ((await status(cwd)).entries.some((entry) => entry.staged === 'unmerged')) {
    throw new Error(
      'Remote commits were pulled, but restoring your autostashed changes caused conflicts. Resolve them in Changes. Git kept the autostash in Stashes. Nothing was pushed.',
    )
  }
}
/**
 * Brings the remote's new commits on this branch in by merging, which keeps the local commits (and the hashes that
 * replies cite) as they are. A conflict is aborted so the checkout is left exactly as it was; it never pushes.
 */
export async function mergeUpstream(cwd: string): Promise<{ conflicts: boolean }> {
  await requireClean(cwd)
  await fetchCurrent(cwd)
  try {
    await git(cwd, ['merge', '--ff', '--no-edit', '--no-autostash', '@{upstream}'])
  } catch (error) {
    if (!(await operation(cwd))) throw error
    await git(cwd, ['merge', '--abort'])
    return { conflicts: true }
  }
  return { conflicts: false }
}
/** VS Code's Sync: publish a branch without an upstream; otherwise pull, then push only if still ahead. A failed pull never pushes. */
export async function sync(cwd: string, mode: PullMode = 'rebase', approval?: SyncApproval): Promise<void> {
  const before = await status(cwd)
  if (before.operation) throw new Error(`A ${before.operation} is in progress. Continue or abort it in Changes first.`)
  if (!before.branch) throw new Error('Switch to a branch before syncing')
  // Refresh tracking refs before deciding whether this operation would push.
  if (before.upstream) await git(cwd, ['fetch'])
  const current = await status(cwd)
  if (current.branch !== before.branch) throw new Error('The branch changed. Review it before syncing.')
  const { defaultBranch } = await commitBranchInfo(cwd)
  const mergeRef = current.upstream
    ? (await git(cwd, ['config', '--get', `branch.${current.branch}.merge`])).trim()
    : ''
  const targetBranch = mergeRef.startsWith('refs/heads/') ? mergeRef.slice('refs/heads/'.length) : current.branch!
  const protectedBranch =
    isProtectedBranch(current.branch, defaultBranch) || isProtectedBranch(targetBranch, defaultBranch)
  const approved =
    !!approval &&
    approval.branch === current.branch &&
    approval.oid === current.oid &&
    approval.targetBranch === targetBranch
  const requireApproval = () => {
    if (protectedBranch && !approved && current.branch && current.oid)
      throw new Error(syncConfirmationMessage({ branch: current.branch, oid: current.oid, targetBranch }))
  }
  if (!current.upstream) {
    requireApproval()
    return push(cwd, before.branch)
  }
  if (current.ahead) requireApproval()
  if (current.behind) await pull(cwd, mode)
  const after = await status(cwd)
  if (after.branch !== before.branch)
    throw new Error('The branch changed. Nothing was pushed. Review it before syncing.')
  if (after.ahead) {
    requireApproval()
    // Limit Sync to this branch's upstream even with push.default=matching or custom push refspecs.
    const remote = (await git(cwd, ['config', '--get', `branch.${before.branch}.remote`])).trim()
    if (!remote || !mergeRef.startsWith('refs/heads/')) throw new Error('Configure an upstream before syncing.')
    await pushRunningHooks(cwd, () => git(cwd, ['push', '--', remote, `${after.oid}:${mergeRef}`]))
  }
}
export async function continueOperation(cwd: string): Promise<void> {
  const op = await operation(cwd)
  if (!op) throw new Error('No rebase or merge is in progress.')
  if ((await status(cwd)).entries.some((entry) => entry.staged === 'unmerged'))
    throw new Error('Resolve and stage every conflicted file before continuing.')
  await git(cwd, [op, '--continue'])
}
export async function abortOperation(cwd: string): Promise<void> {
  const op = await operation(cwd)
  if (!op) throw new Error('No rebase or merge is in progress.')
  await git(cwd, [op, '--abort'])
}
export async function push(cwd: string, expectedBranch?: string, chosenRemote?: string): Promise<void> {
  const s = await status(cwd)
  if (expectedBranch !== undefined && s.branch !== expectedBranch)
    throw new Error(
      'The current branch changed after committing. Nothing was pushed. Review the branch before pushing.',
    )
  if (!s.branch) throw new Error('Switch to a branch before pushing')
  if (s.upstream) {
    await pushRunningHooks(cwd, () => git(cwd, ['push']))
    return
  }
  const found = await publishRemote(cwd, s.branch)
  const { remotes } = found
  if (chosenRemote !== undefined && !remotes.includes(chosenRemote))
    throw new Error(`This repository has no remote named ${chosenRemote}.`)
  const remote = chosenRemote ?? found.remote
  if (!remote)
    throw new Error(
      remotes.length
        ? ambiguousRemoteMessage(remotes)
        : 'Configure a Git remote or upstream before publishing this branch',
    )
  await pushRunningHooks(cwd, () => git(cwd, ['push', '--set-upstream', remote, s.branch!]))
}
/**
 * Publishes `branch` up to `head`, the commit the person was shown when they asked for a pull request: commits made
 * since stay here until the next push. Without `head`, or while it is still the newest, this is the ordinary push.
 */
export async function pushUpTo(cwd: string, branch: string, head?: string): Promise<void> {
  if (!head || head === (await headOid(cwd))) return push(cwd, branch)
  const holds = (ancestor: string, ref: string) =>
    git(cwd, ['merge-base', '--is-ancestor', ancestor, ref]).then(
      () => true,
      () => false,
    )
  if (!(await holds(head, `refs/heads/${branch}`)))
    throw new Error(
      `The commits on ${branch} changed since you opened the dialog. Nothing was pushed. Open it again to see what the pull request would hold.`,
    )
  const { remote, remotes } = await publishRemote(cwd, branch)
  if (!remote)
    throw new Error(
      remotes.length
        ? ambiguousRemoteMessage(remotes)
        : 'Configure a Git remote or upstream before publishing this branch',
    )
  // A newer push already sent it: sending the older commit again would be refused.
  if (await holds(head, `refs/remotes/${remote}/${branch}`)) return
  await pushRunningHooks(cwd, () => git(cwd, ['push', remote, `${head}:refs/heads/${branch}`]))
  if (!(await status(cwd)).upstream) await git(cwd, ['branch', `--set-upstream-to=${remote}/${branch}`, branch])
}
export async function commitDetails(cwd: string, oid: string): Promise<string> {
  if (!/^[a-f0-9]{40,64}$/.test(oid)) throw new Error('Invalid commit identifier')
  return git(cwd, ['show', '--no-ext-diff', '--no-textconv', '--format=fuller', '--stat', '--patch', oid, '--'])
}
/** What the branch adds to `base`, another branch or remote branch; its upstream by default. */
export async function compareUpstream(cwd: string, base?: string): Promise<string> {
  const range = (await comparedSides(cwd, base)).join('...')
  return git(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--stat', '--patch', range, '--'])
}
/** One file of what `compareUpstream` shows, whole on both sides. */
export async function compareFileDiff(cwd: string, path: string, base?: string, images = false): Promise<DiffContents> {
  const [from, to] = await comparedSides(cwd, base)
  const parted = (await git(cwd, ['merge-base', from, to])).trim()
  const entry = (await filesBetween(cwd, parted, to)).find((file) => file.path === path)
  if (!entry) throw new Error('This file is not part of the comparison')
  return changedFileDiff(cwd, entry, parted, to, images)
}
/** The two commits a comparison is between, the one it starts from first. */
async function comparedSides(cwd: string, base?: string): Promise<[from: string, to: string]> {
  if (base) {
    await git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`])
    return [base, 'HEAD']
  }
  const s = await status(cwd)
  if (!s.upstream) throw new Error('This branch has no upstream. Set one in your terminal before comparing.')
  // From where the two parted: what this branch adds, not the upstream's own new commits undone. A branch that is
  // only behind has nothing of its own to show, so it shows what a pull would bring.
  return s.ahead === 0 && s.behind > 0 ? ['HEAD', '@{upstream}'] : ['@{upstream}', 'HEAD']
}
export async function stagedPatch(cwd: string): Promise<{ patch: string; fingerprint: string }> {
  const patch = await git(cwd, ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--'])
  return { patch, fingerprint: createHash('sha256').update(patch).digest('hex') }
}
/** Every staged file with its status (A/M/D/R…), so a commit draft sees the whole change even when the patch is cut short. */
export async function stagedSummary(cwd: string): Promise<string> {
  return (await git(cwd, ['diff', '--cached', '--no-ext-diff', '--name-status', '-M', '--'])).trim()
}

async function commitParent(cwd: string, oid: string): Promise<string | null> {
  if (!/^[a-f0-9]{40,64}$/.test(oid)) throw new Error('Invalid commit identifier')
  return (await git(cwd, ['rev-list', '--parents', '-n', '1', oid])).trim().split(' ')[1] ?? null
}

/** Merge commits compare with their first parent, matching the history file tree. */
export async function commitFiles(cwd: string, oid: string): Promise<GitCommitFile[]> {
  return filesBetween(cwd, await commitParent(cwd, oid), oid)
}

/** The files that differ between two commits; without a parent, every file of a repository's first commit. */
async function filesBetween(cwd: string, from: string | null, to: string): Promise<GitCommitFile[]> {
  const raw = await git(
    cwd,
    from
      ? ['diff', '--no-ext-diff', '--name-status', '-z', '-M', from, to, '--']
      : ['diff-tree', '--root', '--no-commit-id', '-r', '--name-status', '-z', '-M', to, '--'],
  )
  const fields = raw.split('\0').filter(Boolean)
  const result: GitCommitFile[] = []
  for (let index = 0; index < fields.length;) {
    const status = fields[index++]!
    const first = fields[index++]!
    if (status.startsWith('R') || status.startsWith('C'))
      result.push({ status: status[0]!, origPath: first, path: fields[index++]! })
    else result.push({ status: status[0]!, path: first })
  }
  return result
}

export async function commitFileDiff(cwd: string, oid: string, path: string, images = false): Promise<DiffContents> {
  const entry = (await commitFiles(cwd, oid)).find((file) => file.path === path)
  if (!entry) throw new Error('This file is not part of the selected commit')
  return changedFileDiff(cwd, entry, await commitParent(cwd, oid), oid, images)
}

const changedFileDiff = (cwd: string, entry: GitCommitFile, from: string | null, to: string, images: boolean) =>
  diffContents(
    cwd,
    entry.path,
    !from || entry.status === 'A' ? null : { object: `${from}:${entry.origPath ?? entry.path}` },
    entry.status === 'D' ? null : { object: `${to}:${entry.path}` },
    images,
  )
