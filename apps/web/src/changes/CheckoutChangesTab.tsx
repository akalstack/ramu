import { useEffect, useState } from 'react'
import type { GitStatusEntry, RepositoryBinding } from '@ramu/shared/types'
import { GIT_STATE_LETTER } from '@ramu/shared/workspace/gitMarks'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { useGitChanges } from '../git/useGitChangeCount'
import { t, useLanguage } from '../i18n'
import { FileRowLabel } from '../sidebar/FileRow'
import { DiffView } from '../views/DiffView'
import { useWorkspace } from '../workspace/workspace'
import { ReviewCommitDock } from './ReviewCommitDock'

interface Changed {
  binding: RepositoryBinding
  entry: GitStatusEntry
}

const fileKey = ({ binding, entry }: Changed) => `${binding.repoId}:${entry.path}`

/**
 * Another thread's uncommitted changes, read and committed beside the thread the person stays in. Source Control only
 * shows the active thread's checkout, so it would take them there.
 */
export function CheckoutChangesTab({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const unread = !ws.bindings[taskId]
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (unread) void refreshBindings(taskId).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; the function is not stable
  }, [unread, taskId])
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const { statuses } = useGitChanges(taskId, bindings)
  const changed: Changed[] = statuses.flatMap(({ repoId, status }) => {
    const binding = bindings.find((b) => b.repoId === repoId)
    return binding ? status.entries.map((entry) => ({ binding, entry })) : []
  })
  const [picked, setPicked] = useState<string | null>(null)
  const shown = changed.find((file) => fileKey(file) === picked) ?? changed[0]
  if (!shown)
    return (
      <p className="p-6 text-center text-muted-foreground">
        {unread || statuses.length < bindings.length ? t('Loading…') : t('No uncommitted changes.')}
      </p>
    )
  return (
    <div className="flex flex-col flex-1 min-h-0 min-w-0" data-checkout-changes="">
      <OverlayScrollArea className="max-h-[30%] flex-none border-b border-border" contentClassName="p-1">
        <ul className="m-0 list-none p-0" aria-label={t('Changes')}>
          {changed.map((file) => (
            <li key={fileKey(file)}>
              <Button
                variant="tree"
                className="w-full justify-start gap-1.5 px-2 py-1 aria-[current=true]:bg-accent"
                aria-current={file === shown ? 'true' : undefined}
                title={file.entry.path}
                onClick={() => setPicked(fileKey(file))}
              >
                <FileRowLabel
                  gutter={false}
                  path={file.entry.path}
                  name={file.entry.path.slice(file.entry.path.lastIndexOf('/') + 1)}
                  dir={[
                    bindings.length > 1 ? file.binding.repoName : '',
                    file.entry.path.slice(0, Math.max(0, file.entry.path.lastIndexOf('/'))),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <span className="ml-auto flex-none text-caption text-muted-foreground">
                  {GIT_STATE_LETTER[(file.entry.unstaged ?? file.entry.staged)!]}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      </OverlayScrollArea>
      <DiffView
        key={fileKey(shown)}
        taskId={taskId}
        binding={shown.binding}
        view={{
          kind: 'diff',
          id: `checkout:${taskId}:${fileKey(shown)}`,
          repoId: shown.binding.repoId,
          path: shown.entry.path,
          staged: 'all',
        }}
      />
      <ReviewCommitDock taskId={taskId} repoIds={bindings.map((b) => b.repoId)} />
    </div>
  )
}
