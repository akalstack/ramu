import { useCallback, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { QuietNote } from '@/components/quiet-note'
import { ArrowLeft, FileDiff, GitBranch, RepositoryGlyph } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { WorkspaceAccessBoundary } from '../components/workspace-access-boundary'
import { useGitChanges } from '../git/useGitChangeCount'
import { t, useLanguage } from '../i18n'
import { useElementWidth } from '../lib/useElementWidth'
import { InitializeRepository } from '../sidebar/scm/InitializeRepository'
import { CreatePullRequestButton } from '../sidebar/scm/CreatePullRequestButton'
import { PullRequestSection } from '../sidebar/scm/PullRequestSection'
import { useAgentSettings } from '../sidebar/scm/useAgentSettings'
import { useRepositoryData } from '../sidebar/scm/useRepositoryData'
import { GitDetailsView } from '../views/GitDetailsView'
import { BorrowedCheckout } from '../workspace/BorrowedCheckout'
import { useWorkspace } from '../workspace/workspace'
import { ChangeReviewTab } from './ChangeReviewTab'
import { actionLabelFits, FULL_HEADER_PX } from './headerLayout'
import { ChangesHeader, type ScopeChoice } from './ChangesHeader'
import { CommitList } from './CommitList'
import { ConflictSection } from './ConflictSection'
import { RepositoryPicker } from './RepositoryPicker'
import { SIDE_BY_SIDE_ROOM } from '../workspace/paneSizes'
import { useRoom } from '../workspace/useRoom'
import { UncommittedChanges } from './UncommittedChanges'
import { useChangesGit } from './useChangesGit'
import { useCompareBase, useGitPatch } from './useComparison'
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
          icon={RepositoryGlyph}
          action={
            !column.shown && (
              <Button variant="secondary" size="sm" onClick={column.show}>
                {t('Show file list')}
              </Button>
            )
          }
        >
          {t('This project has no files of its own. Pick a repository or worktree above the file list.')}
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
    return <QuietNote icon={RepositoryGlyph}>{t('No repository available.')}</QuietNote>
  }
  return (
    <WorkspaceAccessBoundary>
      <div className="changes-tab-pane flex h-full min-h-0 w-full min-w-0 flex-1 flex-col">
        <BorrowedCheckout owner={taskId} pane={viewTaskId}>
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
  const { checkoutId: taskId, picked } = checkout
  const { choice, choose, bindings, review, pinned, scope: current, shownRow } = changes
  const reportError = useCallback(
    (message: string) => notifyError(message, `Git · ${binding.repoName}`),
    [binding.repoName],
  )
  const data = useRepositoryData(taskId, binding, reportError)
  const { status, loading, commits, commitPages, refresh } = data
  const git = useChangesGit({ taskId, binding, data, reportError })
  const [settings] = useAgentSettings(taskId)
  const totals = useGitChanges(taskId, [binding], true)
  const [width, measure] = useElementWidth(FULL_HEADER_PX)
  const [splitFits, measureSplit] = useRoom(SIDE_BY_SIDE_ROOM)
  const { commit } = choice
  const [branchTotals, setBranchTotals] = useState<ScopeChoice['counts']>(null)

  const { root: shortcutRoot } = git
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      shortcutRoot.current = element
      measure(element)
      measureSplit(element)
    },
    [shortcutRoot, measure, measureSplit],
  )
  const {
    base: comparedWith,
    bases,
    loading: findingBase,
  } = useCompareBase({ taskId, binding, status, picked: choice.base })
  // With nothing uncommitted, what the branch itself changed is the next thing to read, so it is offered when there is any.
  const clean = !!status && !status.entries.length && current === 'uncommitted'
  const comparison = useGitPatch(
    taskId,
    binding,
    clean && comparedWith && status.branch ? { base: comparedWith } : null,
  )
  const differs = !!comparison.patch?.files.length
  const scopes: ScopeChoice[] = [
    { id: 'uncommitted', label: t('Uncommitted'), counts: { added: totals.added, removed: totals.removed } },
    ...(bases.length || current === 'branch'
      ? [{ id: 'branch' as const, label: t('Branch'), counts: comparedWith ? branchTotals : null }]
      : []),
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
    if (current === 'branch') {
      if (!status || findingBase) return <LoadingLine className="flex-1" />
      if (!comparedWith) return <QuietNote icon={GitBranch}>{t('Pick a branch above to compare with.')}</QuietNote>
      return (
        <GitDetailsView
          key={comparedWith}
          taskId={taskId}
          binding={binding}
          base={comparedWith}
          visible={visible}
          embedded
          onTotals={setBranchTotals}
          reveal={choice.comparedFile}
          view={{
            kind: 'git',
            id: 'changes-branch',
            repoId: binding.repoId,
            title: `${status.branch ?? ''} → ${comparedWith}`,
          }}
        />
      )
    }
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
            visible={visible}
            embedded
            reveal={choice.comparedFile}
            view={{ kind: 'git', id: 'changes-commit', repoId: binding.repoId, oid: commit.oid, title: commit.title }}
          />
        </>
      ) : (
        <CommitList
          commits={commitPages.commits(commits)}
          pages={commitPages}
          branch={status?.branch ?? null}
          loading={loading}
          onPick={(entry) =>
            choose({ commit: { oid: entry.oid, title: `${entry.shortOid} · ${entry.subject}` }, comparedFile: null })
          }
        />
      )
    if (!status) return <LoadingLine className="flex-1" />
    // Conflicted files are listed above, to be settled there.
    if (!shownRow && status.entries.length) return null
    if (!shownRow)
      return (
        <QuietNote
          icon={FileDiff}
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
      <UncommittedChanges taskId={taskId} binding={binding} status={status} picked={choice.file} visible={visible} />
    )
  }

  // The picker over the file list names the project, so it is only repeated here while the list is hidden.
  const project = picked?.kind === 'project' ? picked.label : null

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
        onScope={(next) => choose({ scope: next, commit: null, comparedFile: null, review: null, reviewFile: null })}
        branch={status?.branch ?? null}
        head={status?.oid ?? null}
        onSwitchBranch={git.switchBranch}
        base={comparedWith}
        bases={bases}
        onBase={(name) => choose({ base: { name, branch: status?.branch ?? null }, comparedFile: null })}
        more={git.more}
        git={git.git}
        action={
          <CreatePullRequestButton
            taskId={taskId}
            repoId={binding.repoId}
            status={status}
            busy={git.busy}
            iconOnly={!actionLabelFits(width, current === 'branch')}
          />
        }
        onSearch={column.filter}
        width={width}
        inlineOnly={!splitFits}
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
            settings={settings}
            reportError={reportError}
          />
        </div>
      )}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">{main()}</main>
    </div>
  )
}
