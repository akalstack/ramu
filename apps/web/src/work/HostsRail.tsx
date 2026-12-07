import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { idleAgents, memoryBreakdown, memorySize, ramuTotalUsage, type ResourceSnapshot } from '@ramu/shared/resources'
import type { StorageSnapshot } from '@ramu/shared/storage'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { Monitor } from '@/icons'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { openResources, resourcesQuery } from '../chat/ResourcesStatus'
import { storageQuery } from '../chat/StorageSection'
import { StatusDot, statusText, useComputers } from '../workspace/computers'
import { WorkLive } from '../live/WorkLive'
import { PinnedArtifacts } from './PinnedArtifacts'
import type { HostThreads } from './hostThreads'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** Work reads its hosts' figures less often than the open Resources panel, since the page can stay open all day. */
const POLL_MS = 15_000

/** One host's figures for Work: what its agents, memory and disk hold, once read. */
export interface HostFigures {
  id: string
  resources?: ResourceSnapshot
  storage?: StorageSnapshot
  refetch: () => void
}

/**
 * Every connected host's resources and disk, shared with Resources by their query keys. Read only while `shown`, so a
 * hidden Work page runs no `ps` on its hosts.
 */
export function useHostFigures(shown: boolean): HostFigures[] {
  const ids = (useComputers()?.computers ?? [])
    .filter((computer) => computer.status === 'connected')
    .map((computer) => computer.id)
  const resources = useQueries({
    queries: ids.map((id) => ({ ...resourcesQuery(id), enabled: shown, refetchInterval: POLL_MS })),
  })
  const storage = useQueries({ queries: ids.map((id) => ({ ...storageQuery(id), enabled: shown })) })
  return ids.map((id, index) => ({
    id,
    resources: resources[index]?.data,
    storage: storage[index]?.data,
    refetch: () => void resources[index]?.refetch(),
  }))
}

/**
 * Stops the agents of every thread on every host that has no turn in progress, which hold memory between turns; each
 * starts again with its thread's next message. Nothing shows while no agent is idle.
 */
export function StopIdleAgents({ figures }: { figures: HostFigures[] }) {
  useLanguage()
  const [stopping, setStopping] = useState(false)
  const idle = figures.flatMap((host) => {
    const { taskIds } = idleAgents(host.resources?.threads ?? [])
    return taskIds.length ? [{ host, taskIds }] : []
  })
  if (!idle.length) return null
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={stopping}
      title={t('Each starts again with its thread’s next message. Servers and terminals keep running.')}
      onClick={() => {
        setStopping(true)
        void Promise.all(
          idle.map(({ host, taskIds }) => stopIdleThreads(invokeOn as unknown as Invoke, host.id, taskIds)),
        )
          .then(() => idle.forEach(({ host }) => host.refetch()))
          .catch((error: unknown) => notifyError(errorText(error)))
          .finally(() => setStopping(false))
      }}
    >
      {stopping ? t('Stopping…') : t('Stop idle agents')}
    </Button>
  )
}

/**
 * Work's right rail: each host as a card with its room for agents, memory and disk, a Low disk warning with Free up
 * space, then the live apps and pinned pages.
 */
export function HostsRail({ figures, sources }: { figures: HostFigures[]; sources: HostThreads[] }) {
  useLanguage()
  const computers = useComputers()
  return (
    <aside
      aria-label={t('Hosts')}
      className="flex w-[300px] flex-none flex-col gap-3.5 overflow-y-auto border-l border-(--line) px-4 py-3.5"
    >
      <h3 className="m-0 flex items-center gap-1.5 text-caption font-semibold text-muted-foreground">
        <Monitor size={14} aria-hidden />
        {t('Hosts')}
      </h3>
      {(computers?.computers ?? []).map((computer) => (
        <HostCard
          key={computer.id}
          name={computer.name}
          status={computer.status}
          own={computer.id === computers?.current}
          figures={figures.find((entry) => entry.id === computer.id)}
        />
      ))}
      <WorkLive sources={sources} project={null} />
      <PinnedArtifacts />
    </aside>
  )
}

function HostCard({
  name,
  status,
  own,
  figures,
}: {
  name: string
  status: Parameters<typeof StatusDot>[0]['status']
  own: boolean
  figures?: HostFigures
}) {
  const room = figures?.resources?.room
  const memory = figures?.resources?.memory
  const usage = figures?.resources ? ramuTotalUsage(figures.resources) : null
  const split = memory && usage ? memoryBreakdown(memory, usage.rawThreadBytes, usage.rawRamuBytes) : null
  const disk = figures?.storage?.disk
  const low = !!figures?.storage?.low
  const note =
    status !== 'connected'
      ? statusText(status)
      : own
        ? t('this host')
        : room
          ? t('{0} running', { 0: room.agents })
          : ''
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2.5 rounded-(--radius-m) bg-surface p-3 shadow-(--shadow-1)"
    >
      <div className="flex min-w-0 items-center gap-2 text-control font-semibold text-foreground">
        <StatusDot status={status} />
        <span className="min-w-0 truncate">{name}</span>
        <span className="ml-auto flex-none text-caption font-normal text-muted-foreground">{note}</span>
      </div>
      {room && (
        <Meter
          label={t('Room for agents')}
          value={t('{0} of {1}', { 0: Math.round(room.used * 10) / 10, 1: room.limit })}
          parts={[{ share: room.used / Math.max(room.limit, room.used, 1), className: 'bg-(--run)' }]}
        />
      )}
      {memory && split && (
        <Meter
          label={t('Memory')}
          value={t('{0} of {1}', {
            0: memorySize(memory.totalBytes - memory.availableBytes),
            1: memorySize(memory.totalBytes),
          })}
          parts={[
            { share: (split.threads + split.ramu) / memory.totalBytes, className: 'bg-primary' },
            { share: split.other / memory.totalBytes, className: 'bg-(--line-2)' },
          ]}
        />
      )}
      {disk && (
        <Meter
          label={t('Storage')}
          value={t('{0} free', { 0: memorySize(disk.freeBytes) })}
          warn={low}
          parts={[
            {
              share: Math.min(figures?.storage?.ramuBytes ?? 0, disk.totalBytes - disk.freeBytes) / disk.totalBytes,
              className: 'bg-primary',
            },
            {
              share:
                (disk.totalBytes - disk.freeBytes - Math.min(figures?.storage?.ramuBytes ?? 0, disk.totalBytes)) /
                disk.totalBytes,
              className: low ? 'bg-need' : 'bg-(--line-2)',
            },
          ]}
        />
      )}
      {low && figures && (
        <div className="flex items-center gap-1.5 text-caption text-need">
          <StatusGlyph status="needs-you" size={12} label={null} />
          <span className="min-w-0 flex-1 truncate">
            {figures.storage?.critical ? t('Disk nearly full') : t('Low disk')}
          </span>
          <Button size="xs" onClick={() => openResources(figures.id)}>
            {t('Free up space')}
          </Button>
        </div>
      )}
    </section>
  )
}

/** One figure of a host card: its name and value over a thin bar of its parts. */
function Meter({
  label,
  value,
  parts,
  warn = false,
}: {
  label: string
  value: string
  parts: { share: number; className: string }[]
  warn?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-1.5 text-caption text-muted-foreground">
        {label}
        <span className={cn('ml-auto font-medium tabular-nums', warn ? 'text-need' : 'text-foreground')}>{value}</span>
      </div>
      <div className="flex h-1 overflow-hidden rounded-full bg-(--line)" role="img" aria-label={`${label}: ${value}`}>
        {parts.map((part, index) => (
          <span
            key={index}
            className={cn('block h-full', part.className)}
            style={{ width: `${Math.max(0, Math.min(1, part.share)) * 100}%` }}
          />
        ))}
      </div>
    </div>
  )
}
