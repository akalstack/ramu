import { useRef, useState, type ReactNode } from 'react'
import type { RepositoryBinding } from '@ramu/shared/types'
import { Archive, ArrowDown, ArrowUp, CloudUpload, GitBranch, GitCommitHorizontal, GitPullRequest } from '@/icons'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import type { MenuEntry } from '../Menu'
import { chooseCommit } from '../git/CommitDialog'
import { runCommitPlan } from '../git/commitShortcut'
import { openCreatePullRequest } from '../git/CreatePullRequestHost'
import { openPublishRepository } from '../git/PublishRepositoryHost'
import { showPullRequests } from '../git/PullRequestsPage'
import { StashesDialog } from '../git/StashesDialog'
import { SwitchBranchPicker } from '../git/SwitchBranchPicker'
import { switchBranch } from '../git/SwitchBranchDialog'
import { useGitBusy } from '../git/gitBusy'
import { usePullRequestSupport } from '../git/usePullRequestSupport'
import { ConfirmationDialog } from '../sidebar/scm/ConfirmationDialog'
import { RemoteChoiceDialog } from '../sidebar/scm/RemoteChoiceDialog'
import { useCommitShortcut } from '../sidebar/scm/useCommitShortcut'
import { useConfirmation } from '../sidebar/scm/useConfirmation'
import { useGitActions } from '../sidebar/scm/useGitActions'
import type { useRepositoryData } from '../sidebar/scm/useRepositoryData'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/**
 * Everything Git can do with one repository from the Changes tab: the Git menu, the "…" menu's entries, the file list's
 * actions, and the dialogs they open.
 */
export function useChangesGit({
  taskId,
  binding,
  data,
  reportError,
  readOnly = false,
}: {
  taskId: string
  binding: RepositoryBinding
  data: ReturnType<typeof useRepositoryData>
  reportError: (message: string) => void
  /** True when inspecting a running thread's worktree from a chat: all Git mutations are disabled. */
  readOnly?: boolean
}) {
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const { canWrite } = useHostWriteAccess()
  const { status, commits, stashes, branches, load } = data
  // Shared per repository, so work started from the shortcut or a command also disables this tab.
  const busy = useGitBusy(taskId, binding.repoId)
  const actions = useGitActions({ taskId, binding, load, reportError })
  const [dialog, setDialog] = useState<'branch' | 'stashes' | null>(null)
  // An undone commit's message, offered to the next commit so it can be edited and committed again.
  const undone = useRef('')
  const confirm = useConfirmation({
    taskId,
    repoId: binding.repoId,
    busy,
    run: actions.run,
    requireSaved: actions.requireSaved,
    onUndone: (message) => {
      undone.current = message
    },
  })
  const canCreatePr = usePullRequestSupport(taskId, binding.repoId, status?.branch ?? null, status?.remote)

  const staged = status?.entries.filter((entry) => entry.staged && entry.staged !== 'unmerged') ?? []
  const unstaged = status?.entries.filter((entry) => entry.unstaged && entry.unstaged !== 'unmerged') ?? []
  const conflicted = !!status?.entries.some((entry) => entry.staged === 'unmerged')
  // Why the changes can't be stashed now; null when they can.
  const stashBlocked = !status
    ? t('Loading changes…')
    : !status.oid
      ? t('No commits yet.')
      : conflicted
        ? t('Resolve the conflicts first')
        : status.operation
          ? t('Finish the {0} in progress first', { '0': status.operation })
          : !status.entries.length
            ? t('Nothing to stash')
            : null
  const commitBlocked =
    readOnly || !status || busy || !!status.operation || conflicted || (!staged.length && !unstaged.length)

  const commit = async (action: 'commit' | 'push', pullRequest = false) => {
    if (!status || commitBlocked || !canWrite()) return
    const plan = await chooseCommit({
      taskId,
      repoId: binding.repoId,
      repoName: binding.repoName,
      status,
      action,
      message: undone.current,
      pullRequest,
    })
    if (!plan) return
    undone.current = ''
    await runCommitPlan(ws, taskId, binding, status, plan, invoke)
  }
  const root = useCommitShortcut({
    taskId,
    repoId: binding.repoId,
    staged: staged.length,
    unstaged: unstaged.map((entry) => entry.path),
    publishable: !readOnly && !!status?.branch && !!status.remote && !status.operation && !conflicted,
    commit: (pullRequest) => commit('push', pullRequest),
    reportError,
  })

  const onBranch = (name: string, create: boolean) =>
    void actions.run(async () => {
      actions.requireSaved()
      if (create) await invoke('git.createBranch', taskId, binding.repoId, name)
      else await switchBranch(invoke, taskId, binding.repoId, name)
    })

  const item = (key: string, icon: ReactNode, label: string, onSelect: () => void, disabled = false): MenuEntry => ({
    key,
    label: (
      <>
        {icon}
        {label}
      </>
    ),
    disabled,
    onSelect,
  })
  const ahead = status?.ahead ?? 0
  const behind = status?.behind ?? 0
  const publish = !!status && !status.remote
  const git: MenuEntry[] = [
    item(
      'commit',
      <GitCommitHorizontal size={14} />,
      t('Commit…'),
      () => void commit('commit').catch((reason) => reportError(errorText(reason))),
      commitBlocked,
    ),
    publish
      ? item(
          'push',
          <CloudUpload size={14} />,
          t('Publish to GitHub'),
          () => void openPublishRepository(taskId, binding.repoId, binding.repoName),
          readOnly || busy || !status.oid,
        )
      : item(
          'push',
          <ArrowUp size={14} />,
          !status?.upstream ? t('Publish branch') : ahead ? t('Push ({0})', { '0': ahead }) : t('Push'),
          () => void actions.pushRepo(),
          readOnly || busy || !status?.branch || !!status.operation,
        ),
    item(
      'pull',
      <ArrowDown size={14} />,
      behind ? t('Pull ({0})', { '0': behind }) : t('Pull'),
      () => void actions.pull(),
      readOnly || busy || !status?.upstream || !!status.operation,
    ),
    { key: 'branch-sep', separator: true },
    item(
      'branch',
      <GitBranch size={14} />,
      t('Switch branch…'),
      () => setDialog('branch'),
      readOnly || busy || !status,
    ),
    item(
      'pull-request',
      <GitPullRequest size={14} />,
      t('Create pull request…'),
      () => void openCreatePullRequest(taskId, binding.repoId),
      readOnly || busy || !canCreatePr || !status?.branch || !!status.operation,
    ),
    { key: 'stash-sep', separator: true },
    item(
      'stash',
      <Archive size={14} />,
      t('Stash changes…'),
      () => confirm.ask({ kind: 'stash' }),
      readOnly || busy || !!stashBlocked,
    ),
    item('stashes', <Archive size={14} />, t('Stashes ({0})…', { '0': stashes.length }), () => setDialog('stashes')),
  ]

  const head = commits.find((entry) => entry.oid === status?.oid)
  const canUndo =
    !!head &&
    !busy &&
    commits.length > 1 &&
    !status?.detached &&
    !status?.operation &&
    !conflicted &&
    !(status?.upstream && status.ahead === 0)
  const more: MenuEntry[] = [
    { key: 'fetch-sep', separator: true },
    { key: 'fetch', label: t('Fetch'), disabled: busy || !status?.remote, onSelect: actions.fetchRepo },
    {
      key: 'stage-all',
      label: t('Stage all changes'),
      disabled: readOnly || busy || !unstaged.length,
      onSelect: () =>
        actions.stagePaths(
          unstaged.map((entry) => entry.path),
          true,
        ),
    },
    {
      key: 'unstage-all',
      label: t('Unstage all changes'),
      disabled: readOnly || busy || !staged.length,
      onSelect: () =>
        actions.stagePaths(
          staged.map((entry) => entry.path),
          false,
        ),
    },
    {
      key: 'discard-all',
      label: t('Discard all unstaged changes…'),
      danger: true,
      disabled: readOnly || busy || !unstaged.length,
      onSelect: () => confirm.request({ kind: 'discard', paths: unstaged.map((entry) => entry.path) }),
    },
    {
      key: 'undo',
      label: t('Undo last commit…'),
      disabled: readOnly || !canUndo,
      onSelect: () => head && confirm.request({ kind: 'undo', oid: head.oid, title: head.subject }),
    },
    ...(status?.remote
      ? [
          {
            key: 'pull-requests',
            label: t('All pull requests'),
            onSelect: () => showPullRequests(ws, { host, repoId: binding.repoId }),
          },
        ]
      : []),
  ]

  const dialogs = (
    <>
      {actions.remoteChoices && (
        <RemoteChoiceDialog
          branch={status?.branch ?? null}
          remotes={actions.remoteChoices}
          busy={busy}
          onCancel={actions.cancelRemoteChoice}
          onChoose={actions.pushTo}
        />
      )}
      {confirm.confirmation && (
        <ConfirmationDialog
          confirmation={confirm.confirmation}
          busy={busy}
          operationName={confirm.operationName}
          onOperationName={confirm.setOperationName}
          onCancel={confirm.cancel}
          onConfirm={confirm.confirm}
        />
      )}
      {dialog === 'branch' && (
        <SwitchBranchPicker
          branches={branches}
          current={status?.branch ?? null}
          cwd={binding.cwd}
          onSwitch={(name) => onBranch(name, false)}
          onCreate={(name) => onBranch(name, true)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'stashes' && (
        <StashesDialog
          taskId={taskId}
          binding={binding}
          stashes={stashes}
          busy={busy}
          onApply={(stash) => void actions.applyStash(stash)}
          onPop={(stash) => void actions.popStash(stash)}
          onDrop={(stash) => confirm.request({ kind: 'drop-stash', oid: stash.oid, title: stash.subject })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )

  return {
    root,
    invoke,
    busy,
    actions,
    git,
    more,
    dialogs,
    stashBlocked,
    discard: (paths: string[]) => confirm.request({ kind: 'discard', paths }),
    stash: (paths: string[]) => confirm.ask({ kind: 'stash', paths }),
  }
}
