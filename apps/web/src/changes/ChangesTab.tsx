import { useCallback, useEffect, useRef, useState } from 'react'
import type { RepositoryBinding } from '@ramu/shared/types'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { ArrowLeft, FileDiff } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { WorkspaceAccessBoundary } from '../components/workspace-access-boundary'
import { deviceStorage } from '../deviceStorage'
import { useReviews } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { t, useLanguage } from '../i18n'
import { Dropdown } from '../Menu'
import { NoTask } from '../sidebar/ExplorerPanel'
import { InitializeRepository } from '../sidebar/scm/InitializeRepository'
import { PullRequestSection } from '../sidebar/scm/PullRequestSection'
import { useAgentSettings } from '../sidebar/scm/useAgentSettings'
import { useRepositoryData } from '../sidebar/scm/useRepositoryData'
import { DiffView } from '../deferredViews'
import { GitDetailsView } from '../views/GitDetailsView'
import { ColumnRail, FileTree, ReviewFiles } from '../workspace/WorkspaceTools'
import { useWorkspace } from '../workspace/workspace'
import { ChangedFilesList } from './ChangedFilesList'
import { changeRows } from './changeRows'
import { ChangeReviewTab } from './ChangeReviewTab'
import { compactHeader } from './headerLayout'
import { ChangesHeader, type ChangesScope, type ScopeChoice } from './ChangesHeader'
import { CommitList } from './CommitList'
import { ConflictSection } from './ConflictSection'
import { useChangesGit } from './useChangesGit'

/** Below this width the file list opens over the diff instead of sharing the tab with it. */
const NARROW_PX = 560
/** Below this width the diff beside the file list is inline: two columns of it would be unreadable. */
const SPLIT_PX = 900
const FILES_KEY = 'ramu.changes.files'

/** What a Changes tab is pinned to when it is opened for one run or another thread's checkout, not the active thread. */
export interface ChangesTarget {
  taskId: string
  /** Opens on this run's changes (an earlier revision, a file, a discussion) instead of the latest. */
  review?: { id: string; fileId?: string; threadId?: string; requestId?: string }
}

/**
 * The Changes tab: a thread's changes in one repository at a time, and all of Git for it. Every way to read changes
 * (the tab, a run's review, another thread's checkout read beside a chat) opens this one view.
 */
export function ChangesTab({ target, visible = true }: { target?: ChangesTarget; visible?: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const taskId = target?.taskId ?? ws.ui.activeTaskId
  // A thread read beside a chat may never have been opened in this window, so its checkout is not read yet.
  const unread = !!target && !ws.bindings[target.taskId]
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (unread) void refreshBindings(target.taskId).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; the function is not stable
  }, [unread, target?.taskId])
  const all = taskId ? (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready') : []
  const bindings = all.filter((b) => !b.folderOnly)
  const plain = all.filter((b) => b.notGit)
  const [picked, setPicked] = useState<string | null>(null)
  if (!taskId) return <NoTask />
  const binding = bindings.find((b) => b.repoId === picked) ?? bindings[0]
  return (
    <WorkspaceAccessBoundary>
      {binding ? (
        <RepositoryChanges
          key={`${taskId}:${binding.repoId}`}
          taskId={taskId}
          binding={binding}
          bindings={bindings}
          onRepo={setPicked}
          pinned={target?.review}
          visible={visible}
        />
      ) : target?.review ? (
        // A run whose checkout is gone is still readable: its snapshot is what the review holds.
        <ChangeReviewTab
          view={{
            kind: 'review',
            taskId,
            fileId: target.review.fileId,
            threadId: target.review.threadId,
            requestId: target.review.requestId,
            reviewId: target.review.id,
            id: 'changes-turn',
          }}
          visible={visible}
        />
      ) : plain.length ? (
        <div className="p-2">
          {plain.map((b) => (
            <InitializeRepository key={b.repoId} taskId={taskId} binding={b} />
          ))}
        </div>
      ) : (
        <p className="m-0 p-4 text-control text-muted-foreground">{t('No repository available.')}</p>
      )}
    </WorkspaceAccessBoundary>
  )
}

function useWidth() {
  const [size, setSize] = useState(SPLIT_PX)
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect()
    if (!element || typeof ResizeObserver === 'undefined') return
    observer.current = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0
      // A hidden tab measures nothing; it keeps what it had.
      if (width) setSize(width)
    })
    observer.current.observe(element)
  }, [])
  return [size, ref] as const
}

function RepositoryChanges({
  taskId,
  binding,
  bindings,
  onRepo,
  pinned,
  visible,
}: {
  taskId: string
  binding: RepositoryBinding
  bindings: RepositoryBinding[]
  onRepo: (repoId: string) => void
  pinned?: ChangesTarget['review']
  visible: boolean
}) {
  const ws = useWorkspace()
  const reportError = useCallback(
    (message: string) => notifyError(message, `Git · ${binding.repoName}`),
    [binding.repoName],
  )
  const data = useRepositoryData(taskId, binding, reportError)
  const { status, loading, commits, branches, refresh } = data
  const git = useChangesGit({ taskId, binding, data, reportError })
  const [settings] = useAgentSettings(taskId)
  const { reviews } = useReviews()
  const review = (pinned && reviews.find((entry) => entry.id === pinned.id)) || latestReview(reviews, taskId)
  const totals = useGitChanges(taskId, bindings, true)
  const [width, measure] = useWidth()
  const narrow = width < NARROW_PX
  const [filesShown, setFilesShown] = useState(() => deviceStorage.getItem(FILES_KEY) !== 'hidden')
  // In a narrow tab the list starts closed every time: the diff is what the tab is for.
  const [drawer, setDrawer] = useState(false)
  const listOpen = narrow ? drawer : filesShown
  // Null until picked: what is uncommitted, or the last turn's changes when the checkout is clean.
  const [scope, setScope] = useState<ChangesScope | null>(pinned ? 'turn' : null)
  const [base, setBase] = useState<string | null>(null)
  const [defaultBase, setDefaultBase] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null)
  const [commit, setCommit] = useState<{ oid: string; title: string } | null>(null)
  const [reviewFile, setReviewFile] = useState<{ id: string; request: string } | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  // Opening the same tab for another file or discussion of the run brings it back to that run's changes.
  const request = pinned?.requestId
  useEffect(() => {
    if (!request) return
    setScope('turn')
    setReviewFile(null)
  }, [request])

  const { invoke, root: shortcutRoot } = git
  useEffect(() => {
    if (!status?.branch) return
    let disposed = false
    void invoke('git.commitBranchInfo', taskId, binding.repoId).then(
      (info) => {
        if (!disposed) setDefaultBase(info.defaultBranch !== info.branch ? info.defaultBranch : null)
      },
      () => {},
    )
    return () => {
      disposed = true
    }
  }, [invoke, taskId, binding.repoId, status?.branch])

  const rows = changeRows(status?.entries ?? [])
  const shownRow = rows.find((row) => row.key === shown) ?? rows[0]
  const current: ChangesScope = scope ?? (status && !status.entries.length && review ? 'turn' : 'uncommitted')
  // On another branch, the default branch as the remote has it: that is what a pull request would be compared with.
  const remote = status?.upstream?.split('/')[0]
  const defaultRef =
    defaultBase &&
    (branches.find((branch) => branch.name === defaultBase)?.upstream ||
      (remote ? `${remote}/${defaultBase}` : defaultBase))
  const bases = [
    ...new Set(
      [defaultRef, status?.upstream, defaultBase, ...branches.map((branch) => branch.name)].filter(
        (name): name is string => !!name && name !== status?.branch,
      ),
    ),
  ]
  const comparedWith = base ?? bases[0] ?? null
  const scopes: ScopeChoice[] = [
    { id: 'uncommitted', label: t('Uncommitted'), counts: { added: totals.added, removed: totals.removed } },
    ...(comparedWith && status?.branch ? [{ id: 'branch' as const, label: t('Branch') }] : []),
    ...(review
      ? [
          {
            id: 'turn' as const,
            label: t('Last turn'),
            counts: {
              added: review.files.reduce((sum, file) => sum + (file.addedLines ?? 0), 0),
              removed: review.files.reduce((sum, file) => sum + (file.removedLines ?? 0), 0),
            },
          },
        ]
      : []),
    { id: 'commits', label: t('Commits') },
  ]
  const showFiles = (value: boolean) => {
    if (narrow) return setDrawer(value)
    setFilesShown(value)
    deviceStorage.setItem(FILES_KEY, value ? 'shown' : 'hidden')
  }
  const search = () => {
    showFiles(true)
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>('.changes-files input')?.focus())
  }
  // Picking a file closes the list opened over it.
  const picked = () => setDrawer(false)

  const main = () => {
    if (current === 'turn' && review)
      return (
        <ChangeReviewTab
          visible={visible}
          view={{
            kind: 'review',
            id: 'changes-turn',
            taskId,
            reviewId: review.id,
            fileId: reviewFile?.id ?? pinned?.fileId,
            threadId: pinned?.threadId,
            requestId: reviewFile?.request ?? pinned?.requestId,
          }}
        />
      )
    if (current === 'branch' && comparedWith)
      return (
        <GitDetailsView
          key={comparedWith}
          taskId={taskId}
          binding={binding}
          base={comparedWith}
          view={{
            kind: 'git',
            id: 'changes-branch',
            repoId: binding.repoId,
            title: `${status?.branch ?? ''} → ${comparedWith}`,
          }}
        />
      )
    if (current === 'commits')
      return commit ? (
        <>
          <div className="flex flex-none px-2 pt-1">
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setCommit(null)}>
              <ArrowLeft data-icon="inline-start" />
              {t('Commits')}
            </Button>
          </div>
          <GitDetailsView
            key={commit.oid}
            taskId={taskId}
            binding={binding}
            view={{ kind: 'git', id: 'changes-commit', repoId: binding.repoId, oid: commit.oid, title: commit.title }}
          />
        </>
      ) : (
        <CommitList
          commits={commits}
          branch={status?.branch ?? null}
          loading={loading}
          onPick={(entry) => setCommit({ oid: entry.oid, title: `${entry.shortOid} · ${entry.subject}` })}
        />
      )
    if (!status) return <LoadingLine className="flex-1" />
    if (!shownRow)
      return (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileDiff />
            </EmptyMedia>
            <EmptyTitle>{t('No changes in this checkout.')}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )
    return (
      <DiffView
        embedded
        inline={width < (filesShown && !narrow ? SPLIT_PX : NARROW_PX)}
        key={shownRow.key}
        taskId={taskId}
        binding={binding}
        view={{
          kind: 'diff',
          id: `changes:${shownRow.key}`,
          repoId: binding.repoId,
          path: shownRow.entry.path,
          staged: shownRow.staged,
        }}
      />
    )
  }

  const files = (
    <FileTree
      taskId={taskId}
      tab="changes"
      unchanged={current === 'turn' && review ? !review.files.length : status ? !rows.length : undefined}
      changed={
        current === 'turn' && review ? (
          <ReviewFiles
            taskId={taskId}
            review={review}
            active={reviewFile?.id}
            onPick={(id) => {
              setReviewFile({ id, request: crypto.randomUUID() })
              picked()
            }}
          />
        ) : !status ? null : (
          <ChangedFilesList
            taskId={taskId}
            binding={binding}
            entries={status.entries}
            shown={current === 'uncommitted' ? (shownRow?.key ?? null) : null}
            busy={git.busy}
            stashBlocked={git.stashBlocked}
            onShow={(key) => {
              setScope('uncommitted')
              setShown(key)
              picked()
            }}
            onStage={git.actions.stagePaths}
            onDiscard={git.discard}
            onStash={git.stash}
            reportError={reportError}
          />
        )
      }
    />
  )

  return (
    <div
      ref={(element) => {
        root.current = element
        shortcutRoot.current = element
        measure(element)
      }}
      className="changes-tab-pane flex h-full min-h-0 w-full min-w-0 flex-1 flex-col"
    >
      {git.dialogs}
      <ChangesHeader
        repoPicker={
          bindings.length > 1 ? (
            <Dropdown
              label={t('Switch repository')}
              value={binding.repoId}
              onChange={onRepo}
              options={bindings.map((b) => ({ value: b.repoId, label: b.repoName }))}
            />
          ) : undefined
        }
        scope={current}
        scopes={scopes}
        onScope={(next) => {
          setScope(next)
          setCommit(null)
        }}
        branch={status?.branch ?? null}
        base={comparedWith}
        bases={bases}
        onBase={setBase}
        more={git.more}
        git={git.git}
        filesShown={listOpen}
        onToggleFiles={() => showFiles(!listOpen)}
        onSearch={search}
        compact={compactHeader(width)}
        inlineOnly={current === 'uncommitted' && width < (filesShown && !narrow ? SPLIT_PX : NARROW_PX)}
        onRefresh={() => {
          void refresh()
          if (status?.remote) git.actions.fetchRepo()
          if (ws.bindings[taskId]) void ws.refreshBindings(taskId).catch(() => {})
        }}
      />
      <ConflictSection
        taskId={taskId}
        binding={binding}
        status={status}
        busy={git.busy}
        actions={git.actions}
        reportError={reportError}
      />
      {status && !status.operation && (
        <div className="flex-none px-2 pt-2 empty:hidden [&_>_.scm-pull-request]:mb-0">
          <PullRequestSection
            taskId={taskId}
            binding={binding}
            status={status}
            busy={git.busy}
            settings={settings}
            reportError={reportError}
          />
        </div>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">{main()}</main>
        {listOpen &&
          (narrow ? (
            <>
              <div className="absolute inset-0 z-20" aria-hidden onClick={() => setDrawer(false)} />
              <div
                className="changes-files absolute inset-y-0 right-0 z-20 flex w-[min(280px,85%)] min-h-0 flex-col border-l border-line bg-background shadow-(--shadow-float)"
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.defaultPrevented) setDrawer(false)
                }}
              >
                {files}
              </div>
            </>
          ) : (
            <ColumnRail>
              <div className="changes-files flex h-full min-h-0 flex-col">{files}</div>
            </ColumnRail>
          ))}
      </div>
    </div>
  )
}
