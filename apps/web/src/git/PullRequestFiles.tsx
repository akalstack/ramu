import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, MessageSquare, Plus, Trash2, WrapText } from '@/icons'
import { Button } from '@/components/desktop-button'
import { SearchField } from '@/components/search-field'
import { Textarea } from '@/components/desktop-input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type {
  ForgeService,
  PullRequestFile,
  PullRequestList,
  PullRequestThread,
  PullRequestWrite,
  ReviewVerdict,
} from '@ramu/shared/types'
import { reviewNeedsWords, reviewVerdicts } from '@ramu/shared/pullRequestReadiness'
import { reviewVerdictCopy } from '@ramu/shared/pullRequestSupport'
import {
  diffLineMatches,
  headMoved,
  matchesPullRequestFile,
  newCommitsText,
  patchRows,
  viewedNow,
  viewedOnService,
  wrapsAtFirst,
  withPullRequestHead,
} from '@ramu/shared/pullRequests'
import { cn } from 'cn'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { FileIcon } from '../editor/FileIcon'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { CommentForm } from '../changes/CommentForm'
import { ICON_BUTTON_CLASS, NOTE_CLASS, WHERE_CLASS } from '../changes/styles'
import { commentLabel } from './ReviewChip'
import { LargeDiffBanner } from '../changes/LargeDiffBanner'
import { useColorizedLines } from '../editor/colorize'
import { ReviewThread } from './ReviewThread'
import { isLargeDiff } from '@ramu/shared/largeDiff'
import { ReviewFileTree } from '../changes/ReviewFileTree'
import { listCss } from '../workspace/paneSizes'
import { Checkbox } from '@/components/desktop-checkbox'
import { useNearViewport } from '../lib/useNearViewport'
import { useViewedFiles } from '../changes/useViewedFiles'
import { viewedKey } from '@ramu/shared/review/viewed'
import { carryComments, reviewToSend, unplacedText, type LineComment } from '@ramu/shared/review/carryComments'
import { nextUnviewed } from '@ramu/shared/review/nextUnviewed'
import { VIEWED_KEYS, fileInView, useDiffViewed } from './diffSteps'
import { formatKeys } from '../commands'
import { queryInvokerFor } from './hostQuery'
import { scrollMotion } from '../workspace/panelMotion'
import { changeKept, useKeptState } from '../lib/folds'

/** Files that start open; a larger pull request starts folded so its list can be read first. */
const OPEN_AT_FIRST = 10
const WRAP_KEY = 'ramu.pull-request-wrap'
const NO_CHOICES: ReadonlyMap<string, boolean> = new Map()

export const STATUS_LABEL: Partial<Record<PullRequestFile['status'], string>> = {
  added: 'Added',
  removed: 'Deleted',
  renamed: 'Renamed',
  copied: 'Copied',
}

export interface PendingComment extends LineComment {
  id: string
}

/** The lines a comment covers, as the Changes tab labels them. */
const where = (start: number | undefined, end: number) => commentLabel('new', start ?? end, end)

/** The wrap choice made on this device, or null while each file starts as it reads best (`wrapsAtFirst`). */
function savedWrap(): boolean | null {
  try {
    const saved = localStorage.getItem(WRAP_KEY)
    return saved === null ? null : saved === '1'
  } catch {
    return null
  }
}

/**
 * A line number or sign that stays in view while a long line scrolls sideways under it. Opaque, and tinted as its row
 * is, so nothing shows through.
 */
const PINNED = 'sticky z-2 bg-surface bg-[linear-gradient(var(--line-tint),var(--line-tint))]'
/** The longest diff whose numbers stay pinned; every pinned cell is moved on each step, which drops frames past this. */
const PINNED_LINES = 2000
/** The column of the + and − signs, with the space on both sides of it. */
const SIGN_WIDTH = 28

/**
 * The files a pull request changes, as its service fetches them; shared by the tab and its count. Read once and kept:
 * the diff being reviewed is never swapped behind the person, and newer commits are offered by `useNewCommits`.
 */
export function usePullRequestFiles(taskId: string, repoId: string, url: string, enabled = true) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestFiles', taskId, repoId, url),
    queryFn: async () => {
      const read = await call('forge.pullRequestFiles', taskId, repoId, url)
      const head = read?.head
      // The files name the newest head; a list read before them would offer commits this diff already has.
      if (head)
        for (const queryKey of [
          ipcQueryKeyOn(host.id, 'forge.pullRequests', taskId, repoId, false),
          ipcQueryKeyOn(host.id, 'forge.pullRequestByUrl', taskId, repoId, url),
        ])
          queryClient.setQueryData<PullRequestList>(queryKey, (list) => list && withPullRequestHead(list, url, head))
      return read
    },
    staleTime: Infinity,
    enabled,
  })
}

/** Whether the pull request moved past the diff shown, by how many commits where the service says, and how to load it. */
export interface NewCommits {
  /** The head the shown diff was read at, which a review names so it never approves a later one. */
  loaded: string | undefined
  moved: boolean
  count: number | null
  loading: boolean
  /** Why the last load failed; the diff read before stays. */
  error: string | null
  /** The host's name while it cannot be reached, so nothing can be loaded. */
  offline: string | null
  /** That host is still being connected to. */
  connecting: boolean
  load: () => Promise<unknown>
}

/** Compares the diff's head with the one the pull request list last read (every minute while the window has focus). */
export function useNewCommits(taskId: string, repoId: string, url: string, latest: string | undefined): NewCommits {
  const host = useHost()
  const { offline, connecting, name } = useHostConnection()
  const call = queryInvokerFor(host.id)
  const files = usePullRequestFiles(taskId, repoId, url)
  const loaded = files.data?.head
  const moved = headMoved(loaded, latest)
  const count = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.newCommits', taskId, repoId, url, loaded ?? '', latest ?? ''),
    queryFn: () => call('forge.newCommits', taskId, repoId, url, loaded!, latest!),
    enabled: moved && !offline,
    staleTime: Infinity,
  })
  return {
    loaded,
    moved,
    count: count.data ?? null,
    loading: files.isFetching,
    error: files.error ? errorText(files.error) : null,
    offline: offline ? name : null,
    connecting,
    // A second press joins the read already under way.
    load: () => files.refetch({ cancelRefetch: false }),
  }
}

/** Loads the newer commits, or tries again after a load that failed. */
function LoadCommitsButton({ commits }: { commits: NewCommits }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      className="flex-none"
      disabled={commits.loading || !!commits.offline}
      onClick={() => void commits.load()}
    >
      {commits.loading ? t('Loading…') : commits.error ? t('Try again') : t('Load')}
    </Button>
  )
}

/** Why the newer commits are not loaded: the host is away, or the last try failed. */
function LoadCommitsProblem({ commits }: { commits: NewCommits }) {
  if (!commits.moved || commits.loading || !(commits.offline || commits.error)) return null
  return (
    <p role="status" className={cn('m-0 text-caption', commits.offline ? 'text-muted-foreground' : 'text-bad')}>
      {commits.offline
        ? commits.connecting
          ? t('Connecting…')
          : t('Offline · you can load them once {0} is back', { '0': commits.offline })
        : t('Could not load them: {0}', { '0': commits.error })}
    </p>
  )
}

/** “2 new commits · Load”: the diff stays as read until the person asks for the newer one. */
function NewCommitsChip({ commits }: { commits: NewCommits }) {
  if (!commits.moved) return null
  return (
    <span
      role="status"
      className="inline-flex h-7 flex-none items-center gap-2 rounded-(--radius-control) bg-fill pr-0.5 pl-2.5 text-control text-foreground"
    >
      {t(...newCommitsText(commits.count))}
      <LoadCommitsButton commits={commits} />
    </span>
  )
}

/** A file's path as the services show it: the folder quiet and cut first, the file name whole. */
export function FilePath({ file }: { file: PullRequestFile }) {
  const slash = file.path.lastIndexOf('/')
  const folder = slash >= 0 ? file.path.slice(0, slash + 1) : ''
  const name = file.path.slice(slash + 1)
  return (
    <span className="flex min-w-0 flex-1 items-baseline font-mono text-[12px]" title={file.path}>
      {file.previousPath && (
        <span className="mr-1.5 min-w-0 shrink truncate text-muted-foreground line-through">{file.previousPath}</span>
      )}
      {/* Cut from the start, so the folders nearest the file stay readable. */}
      <span className="min-w-0 shrink-[1000] truncate text-muted-foreground [direction:rtl]">
        <bdi>{folder}</bdi>
      </span>
      <span className="min-w-0 truncate text-foreground">{name}</span>
    </span>
  )
}

/** The new lines a comment is being written on, with the line the pick started from. */
interface Range {
  anchor: number
  start: number
  end: number
}

/** A comment being written on lines of a file, in the diff it was started on. */
interface WrittenComment {
  range: Range | null
  draft: string
  /** The lines changed under it, so it waits for new ones. */
  lost: boolean
  file: PullRequestFile
}

export function FileDiff({
  file,
  keptAs,
  threads,
  pending,
  canComment,
  wrap,
  highlight,
  onAdd,
  onRemove,
  onWrite,
  service,
}: {
  file: PullRequestFile
  /** Names the file of this pull request, whose unfinished comment stays while another one is looked at. */
  keptAs: string
  /** The pull request's service, for what its threads offer beyond replying. */
  service?: ForgeService
  /** The Files search, whose words mark the lines that hold them. */
  highlight: string
  threads: PullRequestThread[]
  pending: PendingComment[]
  canComment: boolean
  wrap: boolean
  /** Posts a reply or a thread's status on the pull request now, outside the pending review. */
  onWrite: (write: PullRequestWrite) => Promise<boolean>
  onAdd: (line: number, startLine: number | undefined, body: string) => void
  onRemove: (id: string) => void
}) {
  const rows = useMemo(() => (file.patch ? patchRows(file.patch) : []), [file.patch])
  // Code lines are colored together, in order, so a string or comment spanning lines keeps its colors; hunk headers and
  // notes stay plain.
  const code = useMemo(() => {
    const at = new Map<number, number>()
    const text: string[] = []
    rows.forEach((row, index) => {
      if (row.kind === 'hunk' || row.kind === 'note') return
      at.set(index, text.length)
      text.push(row.text)
    })
    return { at, source: text.join('\n') }
  }, [rows])
  const colored = useColorizedLines(code.source, file.path.includes('.') ? file.path.split('.').pop() : undefined)
  // Each number column fits the file's largest line number (about 7.5px a digit in the 12px mono face) and its padding.
  const numberWidth = useMemo(() => {
    const largest = rows.reduce((most, row) => Math.max(most, row.old ?? 0, row.new ?? 0), 0)
    return Math.ceil(String(largest).length * 7.5) + 22
  }, [rows])
  const pinned = !wrap && rows.length <= PINNED_LINES
  // Lines are picked as in the Changes tab: press on a line number and drag, or click one and Shift-click another.
  const [written, setWritten] = useKeptState<WrittenComment | null>(`pull-request-comment:${keptAs}`, null)
  const { range, draft, lost: kept } = written ?? { range: null, draft: '', lost: false }
  const change = (next: (now: WrittenComment) => Partial<WrittenComment>) =>
    setWritten((now) => {
      const was = now ?? { range: null, draft: '', lost: false, file }
      const value = { ...was, ...next(was) }
      return value.range || value.draft ? value : null
    })
  const setDraft = (draft: string) => change(() => ({ draft }))
  const [draftError, setDraftError] = useState<string | null>(null)
  // Newer commits loaded under an open form move it with its lines; when those changed, the text waits for new lines.
  if (written && written.file !== file) {
    const { file: read } = written
    const [now] = range
      ? carryComments<LineComment>(
          [read],
          [file],
          [{ path: read.path, startLine: range.start, line: range.end, body: '' }],
        )
      : []
    change(() => ({
      file,
      ...(now &&
        (now.unplaced === undefined
          ? { range: { anchor: now.startLine!, start: now.startLine!, end: now.line } }
          : { range: null, lost: !!draft.trim() })),
    }))
  }
  // The form opens on release, as on GitHub, so the rows under the pointer stay put while a block is dragged out.
  const dragging = useRef(false)
  const [held, setHeld] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const up = () => {
      if (!dragging.current) return
      dragging.current = false
      setHeld(false)
      requestAnimationFrame(() => input.current?.focus())
    }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])
  const extend = (line: number) =>
    change(({ range: current }) => ({
      range: current && {
        anchor: current.anchor,
        start: Math.min(current.anchor, line),
        end: Math.max(current.anchor, line),
      },
    }))
  /** Starts or extends a pick; false when a written draft elsewhere has to be finished first. */
  const pick = (line: number, extending: boolean) => {
    if (extending && range) {
      extend(line)
      return true
    }
    if (draft.trim() && range) {
      setDraftError(t('Add or cancel your current draft before starting another comment.'))
      input.current?.focus()
      return false
    }
    setDraftError(null)
    change(({ lost, draft }) => ({
      range: { anchor: line, start: line, end: line },
      draft: lost ? draft : '',
      lost: false,
    }))
    return true
  }
  const press = (line: number, event: PointerEvent<HTMLElement>) => {
    if (!canComment || event.button !== 0) return
    // Keeps the drag from selecting code text.
    event.preventDefault()
    if (pick(line, event.shiftKey)) {
      dragging.current = true
      setHeld(true)
    }
  }
  const inRange = (line: number | undefined) =>
    line !== undefined && !!range && line >= range.start && line <= range.end
  const after = (line: number | undefined) => {
    if (line === undefined) return null
    const here = threads.filter((thread) => thread.line === line)
    const mine = pending.filter((comment) => comment.line === line)
    const writing = !held && range?.end === line
    if (!here.length && !mine.length && !writing) return null
    return (
      <tr>
        <td colSpan={4} className="p-0">
          {/* As wide as the visible diff and pinned to its left, so a long line never pushes the form out of view. */}
          <div className="sticky left-0 w-[100cqw] px-3 font-sans">
            {here.map((thread) => (
              <div key={thread.id} className="my-2 whitespace-normal">
                <ReviewThread
                  thread={thread}
                  service={service}
                  location={false}
                  onWrite={canComment ? onWrite : undefined}
                />
              </div>
            ))}
            {mine.map((comment) => (
              <article key={comment.id} className={NOTE_CLASS}>
                <header>
                  <span className={WHERE_CLASS}>{where(comment.startLine, comment.line)}</span>
                  <span className="text-caption text-muted-foreground">{t('Pending')}</span>
                  <span className="min-w-0 flex-1" />
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={ICON_BUTTON_CLASS}
                    aria-label={t('Remove comment')}
                    title={t('Remove comment')}
                    onClick={() => onRemove(comment.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </header>
                <PullRequestMarkdown>{comment.body}</PullRequestMarkdown>
              </article>
            ))}
            {writing && range && (
              <CommentForm
                inputRef={input}
                path={file.path}
                where={where(range.start, range.end)}
                editing={false}
                value={draft}
                unchanged={false}
                error={draftError}
                busy={false}
                hint={t('Goes into your review when you finish it.')}
                saveLabel={t('Add to review')}
                onChange={setDraft}
                onCancel={() => {
                  setWritten(null)
                  setDraftError(null)
                }}
                onSave={() => {
                  onAdd(range.end, range.start < range.end ? range.start : undefined, draft.trim())
                  setWritten(null)
                  setDraftError(null)
                }}
              />
            )}
          </div>
        </td>
      </tr>
    )
  }
  if (!file.patch)
    return (
      <p className="m-0 rounded-b-(--radius-m) border-x border-b border-line px-4 py-3 text-caption text-muted-foreground">
        {t('No diff to show for this file.')}
      </p>
    )
  return (
    <div className="@container overflow-x-auto rounded-b-(--radius-m) border-x border-b border-line">
      {kept && (
        <p role="status" className="m-0 border-b border-line px-4 py-2 text-caption text-muted-foreground">
          {t('The lines you were commenting on changed. Your text is kept: choose the lines again.')}
        </p>
      )}
      {/* As wide as the pane when wrapped; unwrapped, it grows to the longest line. The columns before the code have a
          width of their own either way: a share of the table would grow with that line. */}
      <table
        className={cn(
          'w-full border-collapse font-mono text-[12px] leading-[20px]',
          wrap ? 'table-fixed' : 'min-w-max',
        )}
      >
        <colgroup>
          <col style={{ width: numberWidth }} />
          <col style={{ width: numberWidth }} />
          <col style={{ width: SIGN_WIDTH }} />
          <col />
        </colgroup>
        <tbody>
          {rows.map((row, index) =>
            row.kind === 'hunk' ? (
              <tr key={index} className="bg-[color-mix(in_srgb,var(--brand)_9%,transparent)] text-muted-foreground">
                <td
                  colSpan={4}
                  className={cn('px-4 py-1', wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre')}
                >
                  {row.text}
                </td>
              </tr>
            ) : (
              <Fragment key={index}>
                <tr
                  data-new-line={row.new}
                  className={cn(
                    'group/line bg-(--line-tint) [--line-tint:transparent]',
                    row.kind === 'add' && '[--line-tint:color-mix(in_srgb,var(--ok)_12%,transparent)]',
                    row.kind === 'del' && '[--line-tint:color-mix(in_srgb,var(--bad)_12%,transparent)]',
                    diffLineMatches(row.text, highlight) &&
                      '[--line-tint:color-mix(in_srgb,var(--need)_22%,transparent)]!',
                    inRange(row.new) && '[--line-tint:var(--accent-wash)]!',
                  )}
                  onPointerEnter={() => {
                    if (dragging.current && row.new !== undefined) extend(row.new)
                  }}
                >
                  <td
                    className={cn(
                      'px-2.5 text-right align-top text-muted-foreground/70 tabular-nums select-none',
                      pinned && `${PINNED} left-0`,
                      inRange(row.new) && 'shadow-[inset_3px_0_0_var(--brand)]',
                    )}
                  >
                    {row.old ?? ''}
                  </td>
                  <td
                    className={cn(
                      'px-2.5 text-right align-top text-muted-foreground/70 tabular-nums select-none',
                      // Its button to comment stands out over the sign beside it.
                      pinned ? `${PINNED} z-3!` : 'relative',
                      canComment && row.new !== undefined && 'cursor-default hover:text-foreground',
                      inRange(row.new) && 'text-foreground',
                    )}
                    style={pinned ? { left: numberWidth } : undefined}
                    onPointerDown={row.new === undefined ? undefined : (event) => press(row.new!, event)}
                  >
                    {canComment && row.new !== undefined && !inRange(row.new) && (
                      <Button
                        variant="default"
                        size="icon-xs"
                        className="absolute top-0.5 -right-2 z-1 size-4 rounded-full p-0 opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100"
                        aria-label={t('Comment on line {0}', { '0': row.new })}
                        title={t('Click or drag to comment on lines')}
                        onPointerDown={(event) => {
                          event.stopPropagation()
                          press(row.new!, event)
                        }}
                        // Pointer presses are handled above; this is the keyboard's way in, Shift extending the block.
                        onClick={(event) => {
                          if (event.detail === 0 && pick(row.new!, event.shiftKey))
                            requestAnimationFrame(() => input.current?.focus())
                        }}
                      >
                        <Plus size={11} />
                      </Button>
                    )}
                    {row.new ?? ''}
                  </td>
                  <td
                    className={cn('pl-3 align-top text-muted-foreground select-none', pinned && PINNED)}
                    style={pinned ? { left: numberWidth * 2 } : undefined}
                  >
                    {row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ''}
                  </td>
                  <td
                    className={cn(
                      'pr-4 text-foreground',
                      wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre',
                    )}
                  >
                    {row.kind === 'note' ? (
                      <span className="text-muted-foreground">{row.text}</span>
                    ) : colored?.[code.at.get(index) ?? -1] !== undefined && row.text ? (
                      <span
                        className="monaco-colorized"
                        // Monaco's colorizer escapes the source and returns only its own token spans.
                        dangerouslySetInnerHTML={{ __html: colored[code.at.get(index)!]! }}
                      />
                    ) : (
                      row.text || ' '
                    )}
                  </td>
                </tr>
                {after(row.new)}
              </Fragment>
            ),
          )}
        </tbody>
      </table>
      {file.truncated && (
        <p className="m-0 px-4 py-2 text-caption text-muted-foreground">
          {t('The rest of this diff is too long to show here.')}
        </p>
      )}
    </div>
  )
}

/** A file's diff, built once it nears the screen and kept after, so a long list opens fast and keeps its drafts. */
export function NearFileDiff({ lines, children }: { lines: number; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const near = useNearViewport(root)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (near) setSeen(true)
  }, [near])
  return (
    <div ref={root}>
      {seen ? (
        children
      ) : (
        <div
          className="rounded-b-(--radius-m) border-x border-b border-line"
          style={{ height: Math.min(Math.max(lines, 1), 400) * 20 }}
        />
      )}
    </div>
  )
}

/**
 * Files changed, as the services' own review views show them: each file's diff with line numbers, the review comments
 * already on its lines, and a comment on any line or block of lines of the new version, gathered into one review that
 * is submitted as a comment, an approval or a request for changes. The toolbar and each file's header stay pinned while
 * its diff scrolls past.
 */
export function PullRequestFiles({
  taskId,
  repoId,
  url,
  threads,
  canReview,
  pending,
  setPending,
  service,
  writeThread,
  commits,
  focus,
  given,
  foldedAtFirst,
}: {
  taskId: string
  repoId: string
  url: string
  service: ForgeService
  /**
   * Files to show instead of the pull request's, such as what would land on main: the same list, search, tree, viewed
   * ticks and lazy diffs, with `url` keeping their ticks apart.
   */
  given?: { files: PullRequestFile[]; more: boolean }
  /** Files that start folded however few there are, such as generated files and lockfiles. */
  foldedAtFirst?: (file: PullRequestFile) => boolean
  /** Newer commits than the diff shows, offered in the toolbar. */
  commits: NewCommits
  /** A file (and line on its new side) to open and scroll to, such as a review guide's stop; each `key` once. */
  focus?: { path: string; line?: number; key: number } | null
  /** Posts a reply, a thread's status or a comment's edit, showing it at once; throws what the service refused. */
  writeThread: (write: PullRequestWrite) => Promise<void>
  threads: PullRequestThread[]
  canReview: boolean
  /** Line comments waiting for Finish review, kept by the pull request view so they outlive switching tabs. */
  pending: PendingComment[]
  setPending: React.Dispatch<React.SetStateAction<PendingComment[]>>
}) {
  const files = usePullRequestFiles(taskId, repoId, url, !given)
  // How the person left each file, kept while the window runs so another tab or a search never changes it.
  const [folds, setFolds] = useKeptState<Record<string, boolean>>(`pull-request-files:${url}`, {})
  const setOpen = (paths: string[], open: boolean) =>
    setFolds((current) => ({ ...current, ...Object.fromEntries(paths.map((path) => [path, open])) }))
  const [error, setError] = useState<string | null>(null)
  const [wrapChoice, setWrapChoice] = useState(savedWrap)
  // A large pull request is read one file at a time, as the Changes tab reads a large run.
  const [showAll, setShowAll] = useState(false)
  const [activePath, setActivePath] = useState<string | null>(null)
  // Files opened one at a time stay mounted, hidden, so a comment being written survives moving to another file.
  const [visited, setVisited] = useState<Set<string>>(() => new Set())
  const banner = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null),
    toolbar = useRef<HTMLDivElement>(null)
  // Set below, once the files are in.
  const toggleViewedInView = useRef(() => {})
  useDiffViewed(page, () => toggleViewedInView.current())
  const [query, setQuery] = useState('')
  // Files ticked as read, kept on this device as the Changes tab keeps its own; a file that changed is unticked.
  const { viewedMarks, markViewed } = useViewedFiles(`pull-request:${url}`)
  const data = given ?? files.data
  const focusKey = focus?.key
  // Kept, so coming back to this tab does not open again a file closed since.
  const [reached, setReached] = useKeptState<number | null>(`pull-request-focus:${url}`, null)
  useEffect(() => {
    if (!focus || focus.key === reached || !data?.files.some((file) => file.path === focus.path)) return
    setReached(focus.key)
    setQuery('')
    setOpen([focus.path], true)
    setActivePath(focus.path)
    setVisited((current) => new Set(current).add(focus.path))
    const section = () => document.getElementById(`pull-request-file-${encodeURIComponent(focus.path)}`)
    const frame = requestAnimationFrame(() => section()?.scrollIntoView({ block: 'start', behavior: scrollMotion() }))
    // The file's diff is drawn once it nears the screen, so its line is looked for after the scroll brought it there.
    const timer = setTimeout(() => {
      const row = focus.line ? section()?.querySelector(`[data-new-line="${focus.line}"]`) : null
      row?.scrollIntoView({ block: 'center', behavior: scrollMotion() })
    }, 350)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per requested stop (`focus.key`) once files are in
  }, [focusKey, !!data])
  // On GitHub the ticks are the account's own there: set on GitHub, read back with the files, and shown at once while
  // the change is sent. Elsewhere they stay on this device.
  const { id: hostId, invoke } = useHost()
  // Choices belong to the files read they were made on: loading newer files shows what GitHub says of those.
  const [sent, setSent] = useState<{ read: typeof data; choices: ReadonlyMap<string, boolean> }>({
    read: data,
    choices: new Map(),
  })
  const choices = sent.read === data ? sent.choices : NO_CHOICES
  const onService = !!data && viewedOnService(data.files)
  const isViewed = (file: PullRequestFile) => (onService ? viewedNow(file, choices) : viewedMarks.has(viewedKey(file)))
  const choose = (path: string, viewed: boolean | null) =>
    setSent((current) => {
      const next = new Map(current.read === data ? current.choices : NO_CHOICES)
      if (viewed === null) next.delete(path)
      else next.set(path, viewed)
      return { read: data, choices: next }
    })
  const setViewed = (file: PullRequestFile, viewed: boolean) => {
    if (!onService) return markViewed(viewedKey(file), viewed)
    choose(file.path, viewed)
    invoke('forge.setFileViewed', taskId, repoId, url, file.path, viewed).catch((e: unknown) => {
      // GitHub refused it: its own answer shows again.
      choose(file.path, null)
      setError(errorText(e))
    })
  }
  if (!given && files.isPending) return <p className="m-0 text-caption text-muted-foreground">{t('Loading files…')}</p>
  // A failed load of newer commits keeps the diff under review; its toolbar says why.
  if (!given && files.isError && !data) return <p className="m-0 text-caption text-bad">{errorText(files.error)}</p>
  if (!data?.files.length)
    return <p className="m-0 text-caption text-muted-foreground">{t('No changed files to show.')}</p>
  const added = data.files.reduce((sum, file) => sum + file.additions, 0)
  const removed = data.files.reduce((sum, file) => sum + file.deletions, 0)
  const large = isLargeDiff(data.files.length, added + removed)
  const oneAtATime = large && !showAll
  // A search narrows the list, the tree and Previous/Next to the files whose name or diff holds it.
  const list = query.trim() ? data.files.filter((file) => matchesPullRequestFile(file, query)) : data.files
  const activeIndex = Math.max(
    0,
    list.findIndex((file) => file.path === activePath),
  )
  const activeFile = list[activeIndex]
  const late = new Set(data.files.slice(OPEN_AT_FIRST).map((file) => file.path))
  // While searching, matching files nobody closed open so the marked lines show without another click.
  const isOpen = (file: PullRequestFile) =>
    Object.hasOwn(folds, file.path)
      ? folds[file.path]!
      : oneAtATime || !!query.trim() || (!late.has(file.path) && !foldedAtFirst?.(file))
  // One button expands every file while any is closed, and collapses them all once every one is open.
  const allOpen = list.every(isOpen)
  const pick = (path: string) => {
    if (oneAtATime) {
      setActivePath(path)
      setVisited((current) => new Set(current).add(path))
      // The bar above stays pinned, so scrolling to it would not move; the new file opens at its own top instead,
      // just under the pinned bars, once it is shown.
      requestAnimationFrame(() =>
        document.getElementById(`pull-request-file-${encodeURIComponent(path)}`)?.scrollIntoView({ block: 'start' }),
      )
    } else
      document
        .getElementById(`pull-request-file-${encodeURIComponent(path)}`)
        ?.scrollIntoView({ block: 'start', behavior: scrollMotion() })
  }
  // A tick folds the file away and goes on to the next one not viewed yet, opened at its own top.
  const tickViewed = (file: PullRequestFile, viewed: boolean) => {
    setViewed(file, viewed)
    setOpen([file.path], !viewed)
    if (!viewed) return
    const next = nextUnviewed(
      list.map((each) => ({ id: each.path })),
      new Set(list.filter(isViewed).map((each) => each.path)),
      file.path,
    )
    if (next === null) return
    // Focus stays with the review, not on the file just left, so the next shortcut acts on the file now in view.
    page.current?.focus({ preventScroll: true })
    setOpen([next], true)
    if (oneAtATime) return pick(next)
    // At once rather than gliding, since the fold has already moved everything below it.
    requestAnimationFrame(() =>
      document.getElementById(`pull-request-file-${encodeURIComponent(next)}`)?.scrollIntoView({ block: 'start' }),
    )
  }
  toggleViewedInView.current = () => {
    const pinned = banner.current ?? toolbar.current
    if (!page.current || !pinned) return
    const shown = fileInView(page.current, '[data-review-path]', pinned.getBoundingClientRect().bottom)
    const file = list.find((each) => each.path === shown?.dataset.reviewPath)
    if (file) tickViewed(file, !isViewed(file))
  }
  const unplaced = unplacedText(pending)
  const counts = new Map<string, number>()
  for (const thread of threads)
    if (thread.path && !thread.outdated && thread.line) counts.set(thread.path, (counts.get(thread.path) ?? 0) + 1)
  for (const comment of pending)
    if (comment.unplaced === undefined) counts.set(comment.path, (counts.get(comment.path) ?? 0) + 1)
  // Replies and resolving go to the pull request at once, unlike line comments, which wait for Finish review.
  const writeNow = async (change: PullRequestWrite) => {
    setError(null)
    try {
      await writeThread(change)
      return true
    } catch (reason) {
      setError(errorText(reason))
      return false
    }
  }
  const wrap = wrapChoice ?? (list.length > 0 && list.every((file) => wrapsAtFirst(file.path)))
  const toggleWrap = () => {
    try {
      localStorage.setItem(WRAP_KEY, wrap ? '0' : '1')
    } catch {
      // The choice still applies until the view closes.
    }
    setWrapChoice(!wrap)
  }
  return (
    <div ref={page} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      {/* Pinned under the tabs (`--review-tabs`, as tall as they stand) at a fixed 48px, so the totals and Finish review stay in reach through a long diff
          and the file headers pin flush beneath it. */}
      <div
        ref={toolbar}
        className="sticky top-(--review-tabs) z-15 -mx-1 flex h-12 items-center gap-2 overflow-x-auto bg-surface px-1"
      >
        <span
          className={cn(
            'flex-none text-control text-muted-foreground tabular-nums',
            // In a narrow pane the offer to load takes the totals' room instead of being pushed out of view.
            commits.moved && '@max-[640px]:hidden',
          )}
        >
          {query.trim()
            ? t('{0} of {1} files', { '0': list.length, '1': `${data.files.length}${data.more ? '+' : ''}` })
            : t('{0} files', { '0': `${data.files.length}${data.more ? '+' : ''}` })}{' '}
          · <span className="text-ok">+{added}</span> <span className="text-bad">−{removed}</span>
        </span>
        <SearchField
          value={query}
          onChange={setQuery}
          label={t('Search files and changes')}
          className="w-56 min-w-36 flex-initial @max-[640px]:min-w-9 @max-[640px]:shrink-[1000]"
          size="sm"
        />
        <div className="ml-auto flex flex-none items-center gap-1">
          <NewCommitsChip commits={commits} />
          {/* View controls are icons with their name on hover, so the one action with words is Finish review. */}
          <div role="group" aria-label={t('Diff view')} className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={wrap}
              className="aria-pressed:bg-hover aria-pressed:text-foreground"
              aria-label={wrap ? t('Stop wrapping long lines') : t('Wrap long lines')}
              title={wrap ? t('Stop wrapping long lines') : t('Wrap long lines')}
              onClick={toggleWrap}
            >
              <WrapText size={15} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={allOpen ? t('Collapse all files') : t('Expand all files')}
              title={allOpen ? t('Collapse all files') : t('Expand all files')}
              onClick={() =>
                setOpen(
                  list.map((file) => file.path),
                  !allOpen,
                )
              }
            >
              {allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
            </Button>
          </div>
        </div>
      </div>
      <LoadCommitsProblem commits={commits} />
      {unplaced && <p className="m-0 text-caption text-muted-foreground">{t(...unplaced)}</p>}
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      {/* The file list sits beside the diffs once a pull request is large and the pane is wide enough for both. */}
      <div className="@container">
        <div
          className={cn('grid gap-3', large && '@[760px]:grid-cols-[var(--file-list-width)_minmax(0,1fr)]')}
          style={{ '--review-toolbar-height': '72px', '--file-list-width': listCss('files') } as React.CSSProperties}
        >
          {large && (
            <div className="hidden @[760px]:block">
              <ReviewFileTree
                treeKey={url}
                files={list.map((file) => ({
                  id: file.path,
                  path: file.path,
                  addedLines: file.additions,
                  removedLines: file.deletions,
                }))}
                counts={counts}
                viewedFiles={new Set(list.filter(isViewed).map((file) => file.path))}
                activeId={oneAtATime ? activeFile?.path : undefined}
                onPick={pick}
              />
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-3">
            {!list.length && (
              <p className="m-0 text-caption text-muted-foreground">
                {t('No changed file or line matches “{0}”.', { '0': query.trim() })}
              </p>
            )}
            {large && list.length > 0 && (
              // Pinned under the toolbar while the diff scrolls, so the file count and Previous/Next stay in reach; file
              // headers pin beneath it (48px + its 52px).
              <div
                ref={banner}
                className="sticky top-[calc(var(--review-tabs)+48px)] z-12 h-[52px] scroll-mt-[calc(var(--review-tabs)+48px)] bg-surface pb-2"
              >
                <LargeDiffBanner
                  oneAtATime={oneAtATime}
                  activeIndex={activeIndex}
                  count={list.length}
                  onStep={(delta) => pick(list[activeIndex + delta]!.path)}
                  onToggleAll={() => setShowAll((value) => !value)}
                />
              </div>
            )}
            {list.map((file) => {
              const shown = !oneAtATime || file.path === activeFile?.path
              if (oneAtATime && !shown && !visited.has(file.path)) return null
              const open = isOpen(file)
              const status = STATUS_LABEL[file.status]
              const fileThreads = threads.filter(
                (thread) => thread.path === file.path && !thread.outdated && thread.line,
              )
              const filePending = pending.filter(
                (comment) => comment.path === file.path && comment.unplaced === undefined,
              )
              return (
                // No overflow clipping here: it would stop the file's header from staying pinned while its diff scrolls.
                <section
                  key={file.path}
                  id={`pull-request-file-${encodeURIComponent(file.path)}`}
                  data-review-path={file.path}
                  hidden={!shown}
                  className={
                    large ? 'scroll-mt-[calc(var(--review-tabs)+100px)]' : 'scroll-mt-[calc(var(--review-tabs)+48px)]'
                  }
                >
                  {/* Pinned under the tabs and the toolbar, on the page's own colour so the diff never shows
                through the header's tint. */}
                  <div
                    className={cn(
                      'sticky z-10 border border-line bg-card',
                      large ? 'top-[calc(var(--review-tabs)+100px)]' : 'top-[calc(var(--review-tabs)+48px)]',
                      open ? 'rounded-t-(--radius-m)' : 'rounded-(--radius-m)',
                    )}
                  >
                    <div className="row-fill flex items-stretch rounded-[inherit]">
                      <Button
                        variant="ghost"
                        className={cn(
                          'row-main h-auto min-w-0 flex-1 justify-start gap-2 border-0 px-3 py-2 text-left font-normal',
                          open ? 'rounded-none rounded-tl-(--radius-m)' : 'rounded-none rounded-l-(--radius-m)',
                          isViewed(file) && 'opacity-70',
                        )}
                        aria-expanded={open}
                        onClick={() => setOpen([file.path], !open)}
                      >
                        <ChevronRight size={13} className={cn('flex-none transition-transform', open && 'rotate-90')} />
                        <FileIcon path={file.path} size={14} className="flex-none" />
                        <FilePath file={file} />
                        {fileThreads.length + filePending.length > 0 && (
                          <span className="inline-flex flex-none items-center gap-0.5 text-caption text-muted-foreground">
                            <MessageSquare size={11} />
                            {fileThreads.length + filePending.length}
                          </span>
                        )}
                        {status && <span className="flex-none text-caption text-muted-foreground">{t(status)}</span>}
                        <span className="flex-none text-caption tabular-nums">
                          <span className="text-ok">+{file.additions}</span>{' '}
                          <span className="text-bad">−{file.deletions}</span>
                        </span>
                      </Button>
                      <label className="flex flex-none cursor-default items-center gap-1.5 rounded-r-[inherit] border-l border-line px-3 text-caption text-muted-foreground hover:bg-hover hover:text-foreground">
                        <Checkbox
                          checked={isViewed(file)}
                          title={`${t('Mark as viewed and go to the next file')} (${formatKeys(VIEWED_KEYS)})`}
                          onCheckedChange={(checked) => tickViewed(file, checked === true)}
                        />
                        <span className="@max-[440px]/detail:sr-only">{t('Viewed')}</span>
                      </label>
                    </div>
                  </div>
                  {open && (
                    <NearFileDiff lines={file.additions + file.deletions}>
                      <FileDiff
                        file={file}
                        keptAs={`${hostId}:${url}:${file.path}`}
                        threads={fileThreads}
                        pending={filePending}
                        canComment={canReview}
                        wrap={wrapChoice ?? wrapsAtFirst(file.path)}
                        highlight={query}
                        onWrite={writeNow}
                        service={service}
                        onAdd={(line, startLine, text) =>
                          setPending((current) => [
                            ...current,
                            {
                              id: `${file.path}:${line}:${Date.now()}`,
                              path: file.path,
                              line,
                              ...(startLine ? { startLine } : {}),
                              body: text,
                            },
                          ])
                        }
                        onRemove={(id) => setPending((current) => current.filter((comment) => comment.id !== id))}
                      />
                    </NearFileDiff>
                  )}
                </section>
              )
            })}
          </div>
        </div>
      </div>
      {data.more && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('Showing the first {0} files. Open it on the hosting service for the rest.', { '0': data.files.length })}
        </p>
      )}
    </div>
  )
}

/**
 * Finish review, as the services offer it from every tab: one button beside the tabs opens the comment, the verdict
 * and Submit, and the line comments gathered in Files changed go with it.
 */
export function FinishReview({
  taskId,
  repoId,
  url,
  own,
  service,
  pending,
  onRemove,
  onSubmitted,
  commits,
}: {
  taskId: string
  repoId: string
  url: string
  /** The head the review is of; a pull request that moved past it waits for the newer commits to be loaded. */
  commits: NewCommits
  /** The person's own pull request: services take a comment on it, never an approval or a request for changes. */
  own: boolean
  service: ForgeService
  pending: PendingComment[]
  /** Removes one pending line comment before submitting the review. */
  onRemove?: (id: string) => void
  onSubmitted: () => void
}) {
  const { id: host, invoke } = useHost()
  const [open, setOpen] = useState(false)
  const [verdict, setVerdict] = useKeptState<ReviewVerdict>(`pull-request-verdict:${host}:${url}`, 'comment')
  const bodyKey = `pull-request-review:${host}:${url}`
  const [body, setBody] = useKeptState(bodyKey, '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const wordless = reviewNeedsWords(service, verdict) && !body.trim() && !pending.length
  // An approval is of the code the person saw: with newer commits waiting, they are loaded first.
  const unseen = commits.moved && verdict !== 'comment'
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke('forge.submitReview', taskId, repoId, url, {
        verdict,
        ...reviewToSend(body, pending),
        ...(commits.loaded ? { head: commits.loaded } : {}),
      })
      // Also when another pull request took its place meanwhile.
      changeKept(bodyKey, '', () => '')
      setBody('')
      setOpen(false)
      onSubmitted()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant={pending.length ? 'default' : 'secondary'}>
            <MessageSquare size={13} />
            {t('Finish review')}
            {pending.length ? <span className="tabular-nums">· {pending.length}</span> : null}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={6}
        className="max-h-(--available-height) w-[min(420px,calc(100vw-16px))] gap-2.5 overflow-y-auto p-3"
      >
        <Textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy && !wordless && !unseen) {
              event.preventDefault()
              void submit()
            }
          }}
          placeholder={t('Leave a comment')}
          className="max-h-48 min-h-20!"
          autoFocus
        />
        <div role="radiogroup" aria-label={t('Review')} className="flex flex-col gap-1">
          {reviewVerdicts(service, own)
            .map((value) => ({ value, ...reviewVerdictCopy(service, value) }))
            .map((entry) => (
              <Button
                key={entry.value}
                variant="ghost"
                role="radio"
                aria-checked={verdict === entry.value}
                className={cn(
                  'h-auto justify-start gap-2 px-2 py-1.5 text-left font-normal',
                  verdict === entry.value && 'bg-accent',
                )}
                onClick={() => setVerdict(entry.value)}
              >
                <span
                  className={cn(
                    'mt-0.5 size-3 flex-none self-start rounded-full border',
                    verdict === entry.value ? 'border-(--primary) bg-(--primary)' : 'border-line',
                  )}
                />
                <span className="flex flex-col">
                  <span className="text-control text-foreground">{t(entry.label)}</span>
                  <span className="text-caption text-muted-foreground">{t(entry.help)}</span>
                </span>
              </Button>
            ))}
        </div>
        {pending.length > 0 && (
          <div className="flex max-h-36 flex-col gap-1 overflow-y-auto border-t border-(--line) pt-2">
            <span className="text-caption font-medium text-(--text-3)">
              {t('{0} line comments', { '0': pending.length })}
            </span>
            {pending.map((comment) => (
              <div
                key={comment.id}
                className="flex items-start gap-2 rounded-(--radius-xs) bg-fill px-2 py-1 text-caption"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-(--text-3)">
                    {comment.path} · {where(comment.startLine, comment.line)}
                  </div>
                  {comment.unplaced !== undefined && <div className="text-(--text-3)">{t('Its lines changed')}</div>}
                  <div className="truncate text-foreground">{comment.body}</div>
                </div>
                {onRemove && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="flex-none"
                    aria-label={t('Remove comment')}
                    title={t('Remove comment')}
                    onClick={() => onRemove(comment.id)}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        {commits.moved && (
          <div className="flex items-center gap-3 rounded-(--radius-control) bg-fill px-2.5 py-2 text-caption">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-control text-foreground">{t(...newCommitsText(commits.count))}</span>
              <span className="text-muted-foreground">
                {t('Load them before you approve or request changes, so the review is of what you saw.')}
              </span>
              <LoadCommitsProblem commits={commits} />
            </div>
            <LoadCommitsButton commits={commits} />
          </div>
        )}
        <div className="flex items-center justify-end gap-1.5">
          {wordless && !unseen && (
            <p className="m-0 mr-auto text-caption text-muted-foreground">
              {t(verdict === 'request-changes' ? 'GitHub needs a comment to request changes.' : 'Add a comment first.')}
            </p>
          )}
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t('Cancel')}
          </Button>
          <Button variant="default" disabled={busy || wordless || unseen} onClick={() => void submit()}>
            {busy ? t('Submitting…') : t('Submit review')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
