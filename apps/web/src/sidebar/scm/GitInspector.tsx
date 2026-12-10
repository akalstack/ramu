import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Archive, GitCommitHorizontal, GitPullRequest } from '@/icons'
import type { GitBranchInfo, GitCommit, GitStash, GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { t } from '../../i18n'
import { BranchSection } from './BranchSection'
import { GIT_INSPECTOR } from './classes'
import { CommitsPane } from './CommitsPane'
import { GitInspectorHead } from './GitInspectorHead'
import { StashesPane } from './StashesPane'
import { Button } from '@/components/desktop-button'
import { showPullRequests } from '../../git/PullRequestsPage'
import { useWorkspace } from '../../workspace/workspace'
import { useHost } from '../../workspace/HostProvider'
import type { GitTab } from './types'

/** The pinned Git section: branch, tracking state, commit history and stashes of one repository. */
export function GitInspector({
  taskId,
  binding,
  status,
  branches,
  commits,
  stashes,
  loading,
  busy,
  stashBlocked,
  canUndo,
  open,
  tab,
  switchableRepos,
  onOpen,
  onTab,
  onRepo,
  onFetch,
  onSync,
  onCheckout,
  onPull,
  onPush,
  onUndo,
  onApplyStash,
  onPopStash,
  onDropStash,
  onStash,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus | null
  branches: GitBranchInfo[]
  commits: GitCommit[]
  stashes: GitStash[]
  loading: boolean
  busy: boolean
  stashBlocked: string | null
  canUndo: boolean
  open: boolean
  tab: GitTab
  switchableRepos: RepositoryBinding[]
  onOpen: (open: boolean) => void
  onTab: (tab: GitTab) => void
  onRepo: (repoId: string) => void
  onFetch: () => void
  onSync: () => void
  onCheckout: (branch: string) => void
  onPull: () => Promise<void>
  onPush: () => Promise<void>
  onUndo: (commit: GitCommit) => void
  onApplyStash: (stash: GitStash) => void
  onPopStash: (stash: GitStash) => void
  onDropStash: (stash: GitStash) => void
  onStash: () => void
}) {
  const ws = useWorkspace()
  const host = useHost().id
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTab(value as GitTab)}
      render={<section />}
      className={`${GIT_INSPECTOR} ${open ? '' : ' collapsed'}`}
    >
      <GitInspectorHead
        repoId={binding.repoId}
        switchableRepos={switchableRepos}
        status={status}
        busy={busy}
        open={open}
        onToggle={() => onOpen(!open)}
        onRepo={onRepo}
        onFetch={onFetch}
        onSync={onSync}
      />
      {open && (
        <>
          <BranchSection
            taskId={taskId}
            binding={binding}
            status={status}
            branches={branches}
            busy={busy}
            onCheckout={onCheckout}
            onPull={onPull}
            onPush={onPush}
          />
          <TabsList className="git-tabs" aria-label={t('Git view')}>
            <TabsTrigger value="commits" className="git-tab" aria-label={t('Commits')}>
              <GitCommitHorizontal size={14} className="flex-none" aria-hidden="true" />
              {t('Commits')}
            </TabsTrigger>
            <TabsTrigger value="stashes" className="git-tab" aria-label={t('Stashes ({0})', { '0': stashes.length })}>
              <Archive size={14} className="flex-none" aria-hidden="true" />
              {t('Stashes')}
              {!!stashes.length && (
                <span className="git-tab-count inline-grid place-items-center min-w-4 h-4 p-[0_4px] rounded-(--radius-s) bg-accent text-muted-foreground text-[length:10px] leading-[1] tabular-nums">
                  {stashes.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
          {!!status?.remote && (
            // The repository's other pull requests live on the Pull requests page; the branch's own one is above.
            <Button
              variant="ghost"
              size="sm"
              className="mx-1 h-7 min-w-0 justify-start gap-1.5 px-1.5"
              title={t('All pull requests in {0}', { '0': binding.repoName })}
              onClick={() => showPullRequests(ws, { host, repoId: binding.repoId })}
            >
              <GitPullRequest size={13} className="flex-none" aria-hidden="true" />
              <span className="min-w-0 truncate">{t('All pull requests in {0}', { '0': binding.repoName })}</span>
            </Button>
          )}
          <CommitsPane
            taskId={taskId}
            binding={binding}
            status={status}
            commits={commits}
            loading={loading}
            canUndo={canUndo}
            onUndo={onUndo}
          />
          <StashesPane
            taskId={taskId}
            binding={binding}
            stashes={stashes}
            loading={loading}
            busy={busy}
            stashBlocked={stashBlocked}
            onApply={onApplyStash}
            onPop={onPopStash}
            onDrop={onDropStash}
            onStash={onStash}
          />
        </>
      )}
    </Tabs>
  )
}
