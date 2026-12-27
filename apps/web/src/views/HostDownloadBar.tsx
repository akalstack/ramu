import { useEffect } from 'react'
import type { HostDownload } from '@ramu/shared/hostDownload'
import { formatSize } from '@ramu/shared/formatSize'
import { opensInApp } from '@ramu/shared/openInApp'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { invoke } from '../ipc'
import { errorText } from '../lib/errors'
import { revealLabel } from '../lib/systemNames'
import { showInTab, useHostDownloads } from './hostDownloads'

/** What a download says about itself: how far it is, that it waits for its host, or how it ended. */
export const downloadText = (item: HostDownload, hostName: string): string =>
  item.state === 'done'
    ? t('Saved {0} to Downloads', { 0: item.name })
    : item.state === 'failed'
      ? t(item.error ?? 'The download failed.')
      : item.state === 'waiting'
        ? t('Waiting for {0}. The download goes on when it is back.', { 0: hostName })
        : t('{0} of {1}', { 0: formatSize(item.received), 1: formatSize(item.size) })

export type DownloadStep = { label: string; method: `hostDownloads.${'open' | 'reveal' | 'retry' | 'cancel'}` }
/** What can be done with a download now, the main one first. */
export const downloadSteps = (item: HostDownload): DownloadStep[] =>
  item.state === 'done'
    ? [
        ...(opensInApp(item.name) ? [{ label: t('Open'), method: 'hostDownloads.open' as const }] : []),
        { label: revealLabel(), method: 'hostDownloads.reveal' },
      ]
    : item.state === 'failed'
      ? [
          { label: t('Retry'), method: 'hostDownloads.retry' },
          { label: t('Cancel'), method: 'hostDownloads.cancel' },
        ]
      : [{ label: t('Cancel'), method: 'hostDownloads.cancel' }]

export const takeStep = (item: HostDownload, step: DownloadStep) =>
  void invoke(step.method, item.id).catch((error: unknown) => notifyError(errorText(error), step.label))

/** In an open file's tab: its own download from the host it is on, with Cancel, then the ways to the saved file. */
export function HostDownloadBar({
  hostId,
  hostName,
  taskId,
  repoId,
  path,
}: {
  hostId: string
  hostName: string
  taskId: string
  repoId: string
  path: string
}) {
  const item = useHostDownloads().find(
    (entry) => entry.hostId === hostId && entry.taskId === taskId && entry.repoId === repoId && entry.path === path,
  )
  useEffect(() => showInTab({ hostId, taskId, repoId, path }), [hostId, taskId, repoId, path])
  if (!item) return null
  const moving = item.state === 'running' || item.state === 'waiting'
  const share = item.size ? Math.round((item.received / item.size) * 100) : 0
  return (
    <div className="flex flex-none items-center gap-3 border-b border-line px-3 py-1.5 text-control">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span
          role={item.state === 'failed' ? 'alert' : 'status'}
          className={`truncate tabular-nums ${item.state === 'failed' ? 'text-bad' : 'text-muted-foreground'}`}
        >
          {downloadText(item, hostName)}
        </span>
        {moving && (
          <span
            role="progressbar"
            aria-label={t('Downloading to this computer…')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={share}
            className="block h-1 overflow-hidden rounded-full bg-(--line)"
          >
            <span className="block h-full rounded-full bg-muted-foreground" style={{ width: `${share}%` }} />
          </span>
        )}
      </div>
      {downloadSteps(item).map((step) => (
        <Button key={step.method} variant="secondary" size="sm" onClick={() => takeStep(item, step)}>
          {step.label}
        </Button>
      ))}
    </div>
  )
}
