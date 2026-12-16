import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Check, ChevronDown, RefreshCcw } from '@/icons'
import type { GitBranchInfo, GitStatus, PullMode, RepositoryBinding } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverTrigger, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { repositoryQueryKey } from './repositoryQueryKey'
import { BranchPicker, SyncButton } from './GitControls'
import { useGitBusy } from './gitBusy'

/** All repository branches stay within reach without changing the status bar's target first. */
export function RepositoryPicker({
  taskId,
  bindings,
  value,
  onChange,
  onBranchChange,
  onSync,
  onSyncAll,
  onPublishRepository,
  pullMode,
  syncing = false,
}: {
  taskId: string
  bindings: RepositoryBinding[]
  value: string
  onChange: (repoId: string) => void
  onBranchChange: (binding: RepositoryBinding, branch: string) => void
  onSync: (binding: RepositoryBinding) => void
  onSyncAll: (bindings: RepositoryBinding[]) => void
  onPublishRepository: (binding: RepositoryBinding) => void
  pullMode: PullMode
  syncing?: boolean
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const { id: host } = useHost()
  const call = queryInvokerFor(host)
  const statuses = useQueries({
    queries: bindings.map((binding) => ({
      queryKey: repositoryQueryKey(host, 'git.status', binding),
      queryFn: () => call('git.status', taskId, binding.repoId),
      enabled: open,
    })),
  })
  const branches = useQueries({
    queries: bindings.map((binding) => ({
      queryKey: repositoryQueryKey(host, 'git.branches', binding),
      queryFn: () => call('git.branches', taskId, binding.repoId),
      enabled: open,
    })),
  })
  const syncable = bindings.filter((_binding, index) => {
    const status = statuses[index]?.data
    return status?.branch && status.remote && !status.detached && !status.operation
  })
  const selected = bindings.find((binding) => binding.repoId === value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" className="status-repo strong font-semibold" />}
        aria-label={t('Switch repository')}
        title={t('Switch repository')}
      >
        <span className="min-w-0 truncate">{selected?.repoName}</span>
        <span className="text-muted-foreground">{bindings.length}</span>
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[520px] max-w-[calc(100vw-16px)] gap-1 p-2 text-caption">
        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <PopoverTitle className="m-0 text-caption text-muted-foreground">{t('Repositories')}</PopoverTitle>
          <Button
            variant="ghost"
            className="min-h-6 gap-1.5 px-1.5 py-0 text-caption!"
            disabled={syncing || !syncable.length}
            title={
              syncable.length
                ? undefined
                : t(
                    'No repository here can sync: each needs a branch with a remote and no merge or rebase in progress.',
                  )
            }
            onClick={() => {
              onSyncAll(syncable)
            }}
          >
            <RefreshCcw
              data-icon="inline-start"
              className={syncing ? 'animate-spin motion-reduce:animate-none' : undefined}
            />
            {t('Sync all')}
          </Button>
        </div>
        <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {bindings.map((binding, index) => {
            const result = statuses[index]!
            const branchResult = branches[index]!
            const error = result.isError || branchResult.isError
            return (
              <div key={binding.repoId} role="group" aria-label={binding.repoName} className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  className="min-w-0 flex-1 justify-start gap-1.5 px-1.5 py-1 text-caption!"
                  aria-pressed={binding.repoId === value}
                  title={binding.cwd}
                  disabled={syncing}
                  onClick={() => onChange(binding.repoId)}
                >
                  <span className="truncate">{binding.repoName}</span>
                  <Check
                    className={binding.repoId === value ? 'ml-auto shrink-0' : 'invisible ml-auto shrink-0'}
                    aria-hidden="true"
                  />
                </Button>
                <div className="min-w-0 flex-[2]">
                  {result.data ? (
                    <RepositoryBranchControl
                      taskId={taskId}
                      syncing={syncing}
                      binding={binding}
                      status={result.data}
                      branches={branchResult.data ?? []}
                      onChange={(branch) => onBranchChange(binding, branch)}
                      onSync={() => onSync(binding)}
                      onPublishRepository={() => {
                        setOpen(false)
                        onPublishRepository(binding)
                      }}
                      pullMode={pullMode}
                    />
                  ) : (
                    <span className="block truncate px-1.5 text-caption text-muted-foreground">
                      {error ? t('Could not load branch') : t('Loading…')}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RepositoryBranchControl({
  taskId,
  syncing,
  ...props
}: {
  taskId: string
  syncing: boolean
  binding: RepositoryBinding
  status: GitStatus
  branches: GitBranchInfo[]
  onChange: (branch: string) => void
  onSync: () => void
  onPublishRepository: () => void
  pullMode: PullMode
}) {
  const repoBusy = useGitBusy(taskId, props.binding.repoId)
  const busy = repoBusy || syncing
  return (
    <div className="flex min-w-0 items-center gap-1">
      <BranchPicker {...props} busy={busy} className="min-w-0 flex-1 text-caption!" />
      <div className="flex w-24 shrink-0 justify-end [&_button]:min-h-6 [&_button]:text-caption!">
        <SyncButton
          status={props.status}
          busy={busy}
          pullMode={props.pullMode}
          onSync={props.onSync}
          onPublishRepository={props.onPublishRepository}
        />
      </div>
    </div>
  )
}
