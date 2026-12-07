import { useContext, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/desktop-button'
import { Trash2, Undo2 } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { FileIcon } from '../editor/FileIcon'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { ToolTarget } from '../workspace/toolTarget'
import { stepCount } from './choreStep'

/** The host does not announce new steps or files, so what the chat just did shows within a few seconds. */
const POLL_MS = 5_000

/** Files Ramu's chat made, for the Explorer to mark; empty outside the chat's own rail. Shares the Changes list's poll. */
export function useChatMadeFiles(): Set<string> {
  const target = useContext(ToolTarget)
  const host = useHost()
  const made = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'chores.made', target?.taskId ?? ''),
    queryFn: () => queryInvokerFor(host.id)('chores.made', target!.taskId),
    enabled: !!target,
    refetchInterval: POLL_MS,
  })
  return useMemo(() => new Set(made.data ?? []), [made.data])
}

/**
 * Ramu's chat's Changes: the Ramu folder has no Git, so this lists what the chat did there instead. Files it made open in
 * the chat's pane and can go to Ramu's trash; each trash or backup step it took has Undo until it is undone.
 */
export function ChatChanges({ taskId }: { taskId: string }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const queries = useQueryClient()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const stepsKey = ipcQueryKeyOn(host.id, 'chores.steps', taskId)
  const madeKey = ipcQueryKeyOn(host.id, 'chores.made', taskId)
  const steps = useQuery({
    queryKey: stepsKey,
    queryFn: () => queryInvokerFor(host.id)('chores.steps', taskId),
    refetchInterval: POLL_MS,
  })
  const made = useQuery({
    queryKey: madeKey,
    queryFn: () => queryInvokerFor(host.id)('chores.made', taskId),
    refetchInterval: POLL_MS,
  })
  const [busy, setBusy] = useState<string | null>(null)
  const binding = (ws.bindings[taskId] ?? []).find((entry) => entry.setupState === 'ready')
  const act = (key: string, label: string, run: () => Promise<unknown>) => {
    if (!canWrite()) return
    setBusy(key)
    void run()
      .then(() =>
        Promise.all([
          queries.invalidateQueries({ queryKey: stepsKey }),
          queries.invalidateQueries({ queryKey: madeKey }),
        ]),
      )
      .catch((error) => notifyError(errorText(error), label))
      .finally(() => setBusy(null))
  }
  const files = made.data ?? []
  const taken = steps.data ?? []
  if (!files.length && !taken.length)
    return (
      <p className="m-0 px-3 py-2 text-caption leading-[1.5] text-muted-foreground">
        {t(
          'Nothing yet. Files the chat makes in the Ramu folder, and what it moves to Ramu’s trash or backs up, show here with Undo.',
        )}
      </p>
    )
  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto px-1.5 pb-3" aria-label={t('Changes')}>
      {files.length > 0 && (
        <section className="flex flex-col gap-0.5" aria-label={t('Made by the chat')}>
          <h3 className="m-0 px-1.5 py-1 text-caption font-medium text-muted-foreground">{t('Made by the chat')}</h3>
          {files.map((path) => (
            <div
              key={path}
              className="group flex min-h-7 items-center gap-1.5 rounded-(--radius-row) px-1.5 hover:bg-hover"
            >
              <Button
                variant="ghost"
                size="xs"
                className="min-w-0 flex-1 justify-start gap-1.5 px-0 hover:bg-transparent"
                disabled={!binding}
                title={path}
                onClick={() =>
                  binding && ws.openView(taskId, { kind: 'file', repoId: binding.repoId, path, preview: true })
                }
              >
                <FileIcon path={path} />
                <span className="min-w-0 truncate text-control text-foreground">{path.split('/').at(-1)}</span>
                {path.includes('/') && (
                  <span className="min-w-0 truncate text-caption text-muted-foreground">
                    {path.split('/').slice(0, -1).join('/')}
                  </span>
                )}
              </Button>
              {!viewOnly && binding && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  disabled={busy !== null}
                  aria-label={t('Move {0} to Ramu’s trash', { 0: path })}
                  title={t('Move to Ramu’s trash')}
                  onClick={() =>
                    act(path, t('Move to Ramu’s trash'), () =>
                      host.invoke('files.delete', taskId, binding.repoId, path),
                    )
                  }
                >
                  <Trash2 size={12} />
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
      {taken.length > 0 && (
        <section className="flex flex-col gap-0.5" aria-label={t('Trash and backups')}>
          <h3 className="m-0 px-1.5 py-1 text-caption font-medium text-muted-foreground">{t('Trash and backups')}</h3>
          {taken.map((step) => (
            <div key={step.id} className="flex min-h-7 items-center gap-2 px-1.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-control text-foreground" title={step.why}>
                  {step.why}
                </span>
                <span className="truncate text-caption text-muted-foreground">
                  {`${stepCount(step)} · ${timeAgo(step.at)}`}
                </span>
              </span>
              {step.undone ? (
                <span className="flex-none text-caption text-muted-foreground">{t('Undone')}</span>
              ) : (
                !viewOnly && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={busy !== null}
                    onClick={() => act(step.id, t('Undo'), () => host.invoke('chores.undo', step.id))}
                  >
                    <Undo2 data-icon="inline-start" />
                    {t('Undo')}
                  </Button>
                )
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
