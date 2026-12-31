import { useState } from 'react'
import type { ConflictChoice } from '@ramu/shared/conflicts'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { Dialog } from '../Menu'
import { t } from '../i18n'
import { CHANGE_LIST } from '../sidebar/scm/classes'
import { CHOICE_LABEL, ConflictList } from '../sidebar/scm/ConflictList'
import { OperationBanner } from '../sidebar/scm/OperationBanner'
import { useAgentSettings } from '../sidebar/scm/useAgentSettings'
import type { GitActions } from '../sidebar/scm/useGitActions'
import { useResolveWithAi } from '../sidebar/scm/useResolveWithAi'
import { useHost } from '../workspace/HostProvider'
import { useFoldChoice } from '../lib/folds'

const ALL_TITLE: Record<ConflictChoice, string> = {
  current: 'Keep the current side in every conflicted file?',
  incoming: 'Keep the incoming side in every conflicted file?',
  both: 'Keep both sides in every conflicted file?',
}

/** A merge or rebase in progress and the conflicted files: finish or abort it, pick sides, or ask the agent. */
export function ConflictSection({
  taskId,
  binding,
  status,
  busy,
  actions,
  reportError,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus | null
  busy: boolean
  actions: GitActions
  reportError: (message: string) => void
}) {
  const { invoke } = useHost()
  const [settings] = useAgentSettings(taskId)
  const [choice, setOpen] = useFoldChoice('conflicts')
  const open = choice ?? true
  const [acceptAll, setAcceptAll] = useState<ConflictChoice | null>(null)
  const conflicts = status?.entries.filter((entry) => entry.staged === 'unmerged') ?? []
  const { resolving, resolveWithAi } = useResolveWithAi({
    taskId,
    binding,
    status,
    conflicts,
    settings,
    requireSaved: actions.requireSaved,
    reportError,
  })
  if (!status?.operation && !conflicts.length) return null
  return (
    <div className={`${CHANGE_LIST} flex-none max-h-[45%] overflow-y-auto px-2 pt-2`}>
      {status?.operation && (
        <OperationBanner
          operation={status.operation}
          conflictCount={conflicts.length}
          resolvedCount={conflicts.filter((entry) => entry.resolved).length}
          busy={busy}
          resolving={resolving}
          onResolveWithAi={() => void resolveWithAi()}
          onStageResolved={() =>
            actions.stagePaths(
              conflicts.filter((entry) => entry.resolved).map((entry) => entry.path),
              true,
            )
          }
          onContinue={() => void actions.run(() => invoke('git.continueOperation', taskId, binding.repoId))}
          onAbort={() => void actions.run(() => invoke('git.abortOperation', taskId, binding.repoId))}
        />
      )}
      {!!conflicts.length && (
        <ConflictList
          taskId={taskId}
          repoId={binding.repoId}
          conflicts={conflicts}
          open={open}
          canResolveWithAi={!status?.operation}
          busy={busy}
          resolving={resolving}
          onToggle={() => setOpen(!open)}
          onResolveWithAi={(paths) => void resolveWithAi(paths)}
          onChoose={(path, choice) =>
            path
              ? void actions.run(async () => {
                  actions.requireSaved()
                  await invoke('git.resolveConflict', taskId, binding.repoId, path, choice)
                })
              : setAcceptAll(choice)
          }
          onMarkResolved={(paths) => actions.stagePaths(paths, true)}
        />
      )}
      {acceptAll && (
        <Dialog
          title={t(ALL_TITLE[acceptAll])}
          confirmLabel={t(CHOICE_LABEL[acceptAll])}
          onConfirm={() => {
            setAcceptAll(null)
            void actions.run(async () => {
              actions.requireSaved()
              const result = await invoke('git.resolveAllConflicts', taskId, binding.repoId, acceptAll)
              if (result.skipped.length)
                reportError(result.skipped.map((entry) => `${entry.path}: ${entry.error}`).join('\n'))
            })
          }}
          onCancel={() => setAcceptAll(null)}
        >
          <p className="m-0">
            {t(
              'Every conflict in {0} files is replaced by that side, and each file is staged. Changes Git merged cleanly stay.',
              { '0': String(conflicts.length) },
            )}
          </p>
        </Dialog>
      )}
    </div>
  )
}
