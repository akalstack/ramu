import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { PaneBanner } from '@/components/pane-banner'
import { QuietNote } from '@/components/quiet-note'
import { ArrowLeft, CircleAlert } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHost } from '../workspace/HostProvider'
import { WorkspaceAccessBoundary } from '../components/workspace-access-boundary'
import { useGitChanges } from '../git/useGitChangeCount'
import { t, useLanguage } from '../i18n'
import { useElementWidth } from '../lib/useElementWidth'
import { InitializeRepository } from '../sidebar/scm/InitializeRepository'
import { PullRequestSection } from '../sidebar/scm/PullRequestSection'
import { useAgentSettings } from '../sidebar/scm/useAgentSettings'
import { useRepositoryData } from '../sidebar/scm/useRepositoryData'
import { DiffView } from '../deferredViews'
import { GitDetailsView } from '../views/GitDetailsView'
import { BorrowedCheckout } from '../workspace/BorrowedCheckout'
import { useWorkspace } from '../workspace/workspace'
import { ChangeReviewTab } from './ChangeReviewTab'
import { FULL_HEADER_PX } from './headerLayout'
import { ChangesHeader, type ScopeChoice } from './ChangesHeader'
import { CommitList } from './CommitList'
import { ConflictSection } from './ConflictSection'
import { RepositoryPicker } from './RepositoryPicker'
import { SIDE_BY_SIDE_ROOM } from '../workspace/panelWidth'
import { useRoom } from '../workspace/useRoom'
import { useChangesGit } from './useChangesGit'
import {
  useCheckoutChanges,
  usePanelCheckout,
  type ChangesTarget,
  type CheckoutChanges,
  type PanelCheckout,
} from './useCheckoutChanges'

/** The file column beside the tab, as far as the tab needs it. */
export interface BesideColumn {
  shown: boolean
  show: () => void
  /** Shows the column with its filter ready to type in. */
  filter: () => void
}

/**
 * The Changes tab: a thread's changes in one repository at a time, and all of Git for it. Every way to read changes
 * (the tab, a run's review, another thread's checkout read beside a chat) opens this one view. Its files are listed in
 * the column beside it, which every tab with files shares.
 */
export function ChangesTab({
  taskId: viewTaskId,
  target,
  visible = true,
  column,
}: {
  taskId: string
  target?: ChangesTarget
  visible?: boolean
  column: BesideColumn
}) {
  useLanguage()
  const checkout = usePanelCheckout(viewTaskId, target)
  const { picked, checkoutId: taskId } = checkout
  const changes = useCheckoutChanges(checkout, target)
  const { binding, review, choice, pinned } = changes
  const plain = changes.ready.filter((b) => b.notGit)
  const main = () => {
    if (picked?.kind === 'chat')
      return (
        <QuietNote
          action={
            !column.shown && (
              <Button variant="secondary" size="sm" onClick={column.show}>
                {t('Show file list')}
              </Button>
            )
          }
        >
          {t('This chat has no repository. Pick a project or worktree above the file list.')}
        </QuietNote>
      )
    if (binding)
      return (
        <RepositoryChanges
          // The threads of one checkout share its changes; a run's own review stays with its thread.
          key={`${taskId}:${binding.repoId}`}
          checkout={checkout}
          changes={changes}
          binding={binding}
          visible={visible}
          column={column}
        />
      )
    // A run whose checkout is gone is still readable: its snapshot is what the review holds.
    if (pinned)
      return (
        <ChangeReviewTab
          view={{
            kind: 'review',
            taskId,
            fileId: choice.reviewFile?.id ?? pinned.fileId,
            threadId: pinned.threadId,
            requestId: choice.reviewFile?.request ?? pinned.requestId,
            reviewId: review?.id ?? pinned.id,
            id: 'changes-turn',
          }}
          visible={visible}
        />
      )
    if (plain.length)
      return (
        <div className="p-2">
          {plain.map((b) => (
            <InitializeRepository key={b.repoId} taskId={taskId} binding={b} />
          ))}
        </div>
      )
    return <p className="m-0 p-4 text-control text-muted-foreground">{t('No repository available.')}</p>
  }
  return (
    <WorkspaceAccessBoundary>
      <div className="changes-tab-pane flex h-full min-h-0 w-full min-w-0 flex-1 flex-col">
        <BorrowedCheckout owner={taskId} pane={viewTaskId} readOnly={changes.readOnly}>
          {main()}
        </BorrowedCheckout>
      </div>
    </WorkspaceAccessBoundary>
  )
}

function RepositoryChanges({
  checkout,
  changes,
  binding,
  visible,
  column,
}: {
  checkout: PanelCheckout
  changes: CheckoutChanges
  binding: NonNullable<CheckoutChanges['binding']>
  visible: boolean
  column: BesideColumn
}) {
  const ws = useWorkspace()
  const { id: host } = useHost()
  const { checkoutId: taskId, picked } = checkout
  const { choice, choose, bindings, review, pinned, scope: current, shownRow, readOnly, readOnlyThread } = changes
  const reportError = useCallback(
    (message: string) => notifyError(message, `Git · ${binding.repoName}`),
    [binding.repoName],
  )
  const data = useRepositoryData(taskId, binding, reportError)
  const { status, loading, commits, branches, refresh } = data
  const git = useChangesGit({ taskId, binding, data, reportError, readOnly })
  const [settings] = useAgentSettings(taskId)
  const totals = useGitChanges(taskId, [binding], true)
  const [width, measure] = useElementWidth(FULL_HEADER_PX)
  const [splitFits, measureSplit] = useRoom(SIDE_BY_SIDE_ROOM)
  const { commit } = choice
  const [branchTotals, setBranchTotals] = useState<ScopeChoice['counts']>(null)
  const [defaultBase, setDefaultBase] = useState<string | null>(null)

  const { invoke, root: shortcutRoot } = git
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      shortcutRoot.current = element
      measure(element)
      measureSplit(element)
    },
    [shortcutRoot, measure, measureSplit],
  )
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
  const comparedWith = choice.base ?? bases[0] ?? null
  // With nothing uncommitted, what the branch itself changed is the next thing to read, so it is offered when there is any.
  const clean = !!status && !status.entries.length && current === 'uncommitted'
  const comparison = useQuery({
    queryKey: [...ipcQueryKeyOn(host, 'git.compareUpstream', taskId, binding.repoId, comparedWith ?? ''), status?.oid],
    queryFn: () => queryInvokerFor(host)('git.compareUpstream', taskId, binding.repoId, comparedWith!),
    enabled: clean && !!comparedWith && !!status?.branch,
    retry: false,
  })
  const differs = !!comparison.data?.trim()
  const scopes: ScopeChoice[] = [
    { id: 'uncommitted', label: t('Uncommitted'), counts: { added: totals.added, removed: totals.removed } },
    ...(comparedWith && status?.branch ? [{ id: 'branch' as const, label: t('Branch'), counts: branchTotals }] : []),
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
            fileId: choice.reviewFile?.id ?? pinned?.fileId,
            threadId: pinned?.threadId,
            requestId: choice.reviewFile?.request ?? pinned?.requestId,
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
          embedded
          onTotals={setBranchTotals}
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
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => choose({ commit: null })}>
              <ArrowLeft data-icon="inline-start" />
              {t('Commits')}
            </Button>
          </div>
          <GitDetailsView
            key={commit.oid}
            taskId={taskId}
            binding={binding}
            embedded
            view={{ kind: 'git', id: 'changes-commit', repoId: binding.repoId, oid: commit.oid, title: commit.title }}
          />
        </>
      ) : (
        <CommitList
          commits={commits}
          branch={status?.branch ?? null}
          loading={loading}
          onPick={(entry) => choose({ commit: { oid: entry.oid, title: `${entry.shortOid} · ${entry.subject}` } })}
        />
      )
    if (!status) return <LoadingLine className="flex-1" />
    if (!shownRow)
      return (
        <QuietNote
          action={
            comparedWith &&
            differs && (
              <Button variant="secondary" size="sm" onClick={() => choose({ scope: 'branch', commit: null })}>
                {t('Compare with {0}', { '0': comparedWith })}
              </Button>
            )
          }
        >
          {t('No uncommitted changes.')}
        </QuietNote>
      )
    return (
      <DiffView
        embedded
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

  // The picker over the file list names the project, so it is only repeated here while the list is hidden.
  const project = picked?.kind === 'project' ? picked.label : picked?.kind === 'worktree' ? picked.projectName : null

  return (
    <div ref={attach} className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      {git.dialogs}
      <ChangesHeader
        // The file column has the picker beside its changed files, except while it is hidden or lists a run's files.
        repoPicker={
          bindings.length > 1 && (!column.shown || current === 'turn') ? (
            <RepositoryPicker changes={changes} />
          ) : undefined
        }
        project={column.shown ? null : project}
        scope={current}
        scopes={scopes}
        // Last turn is the thread's latest, also after an earlier run was opened.
        onScope={(next) => choose({ scope: next, commit: null, review: null, reviewFile: null })}
        branch={status?.branch ?? null}
        base={comparedWith}
        bases={bases}
        onBase={(base) => choose({ base })}
        more={git.more}
        git={git.git}
        onSearch={column.filter}
        width={width}
        inlineOnly={!splitFits}
        onRefresh={() => {
          void refresh()
          if (status?.remote) git.actions.fetchRepo()
          if (ws.bindings[taskId]) void ws.refreshBindings(taskId).catch(() => {})
        }}
      />
      {readOnly && readOnlyThread && (
        <PaneBanner tone="warn">
          <CircleAlert size={14} />
          <span className="min-w-0 flex-1 truncate">
            {t('{0} is running — changes are read-only here.', { 0: readOnlyThread.title })}
          </span>
          <Button variant="secondary" size="sm" onClick={() => ws.openTask(readOnlyThread.id)}>
            {t('Open thread')}
          </Button>
        </PaneBanner>
      )}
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
            busy={readOnly || git.busy}
            settings={settings}
            reportError={reportError}
          />
        </div>
      )}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">{main()}</main>
    </div>
  )
}
