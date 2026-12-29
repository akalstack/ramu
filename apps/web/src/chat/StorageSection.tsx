import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { memorySize } from '@ramu/shared/resources'
import {
  freedSummary,
  preselected,
  selectedBytes,
  storageBreakdown,
  storageDisks,
  STORAGE_USE_LABEL,
  type StorageDiskUse,
  type StorageFreeResult,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import { diskLabel, WORTH_FREEING } from '@ramu/shared/freeSpace'
import { Check, ChevronDown, ChevronRight } from '@/icons'
import { RefreshIcon, useAskedFor } from '@/components/refresh-icon'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { MeterTrack } from '@/components/meter'
import { Pill } from '@/components/tone'
import { FreeUpSpace } from './FreeUpSpace'
import { TrashedFolders } from './TrashedFolders'
import { notifyError } from './Notifications'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText, isOlderServiceError } from '../lib/errors'
import { OlderRamuNote } from '@/components/older-ramu-note'
import { cn } from 'cn'

/**
 * One host's disk figures, under the key every reader of them shares. They are read again often while the host still
 * measures, then twice a minute.
 */
export const storageQuery = (hostId: string) => ({
  queryKey: ['storage', hostId],
  queryFn: () => invokeOn(hostId, 'storage.snapshot') as Promise<StorageSnapshot>,
  refetchInterval: (current: { state: { data?: StorageSnapshot } }) =>
    current.state.data?.measuring || !current.state.data?.measuredAt ? 3000 : 30_000,
  retry: false,
})

/** Kinds of use smaller than this are not worth a line. */
const NAMED = 50 * 1024 * 1024

const freeText = ({ freeBytes, totalBytes }: NonNullable<StorageDiskUse['space']>) =>
  t('{0} free of {1}', { 0: memorySize(freeBytes), 1: memorySize(totalBytes) })

const Low = ({ disk }: { disk: StorageDiskUse }) =>
  disk.low && <Pill tone={disk.critical ? 'bad' : 'warn'}>{disk.critical ? t('Disk nearly full') : t('Low disk')}</Pill>

/** One disk's bar and what Ramu holds there, under its name and free space when the host has several (`named`). */
function DiskRow({ disk, named }: { disk: StorageDiskUse; named: boolean }) {
  const [detailed, setDetailed] = useState(false)
  const { space } = disk
  const used = space ? space.totalBytes - space.freeBytes : 0
  const ramu = Math.min(disk.ramuBytes, used)
  const totals = storageBreakdown(disk).filter((row) => row.bytes >= NAMED)
  const uses = named ? disk.uses.map((use) => t(STORAGE_USE_LABEL[use])).join(', ') : ''
  const Chevron = detailed ? ChevronDown : ChevronRight
  const usesText = uses && <span className="min-w-0 truncate text-caption text-(--text-3)">{uses}</span>
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {named && (
        <div className="flex h-5 min-w-0 items-center gap-2">
          <h3 className="m-0 min-w-0 truncate text-control font-normal text-foreground">{diskLabel(disk, t)}</h3>
          <Low disk={disk} />
          <span className="flex-1" />
          <span
            className={cn(
              'flex-none text-caption whitespace-nowrap tabular-nums',
              space ? 'text-(--text-2)' : 'text-(--text-3)',
            )}
          >
            {space ? freeText(space) : t('Not connected')}
          </span>
        </div>
      )}
      {space && (
        <MeterTrack
          total={space.totalBytes}
          label={t('Ramu {0}, other {1}, free {2}', {
            0: memorySize(ramu),
            1: memorySize(used - ramu),
            2: memorySize(space.freeBytes),
          })}
          parts={[
            { key: 'ramu', value: ramu, className: 'bg-brand' },
            { key: 'other', value: used - ramu, className: disk.low ? 'bg-need/70' : 'bg-(--line-2)' },
          ]}
        />
      )}
      {totals.length > 0 ? (
        <div className="flex min-w-0 items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            className="-ml-2 flex-none gap-1 font-normal text-(--text-3)"
            aria-expanded={detailed}
            onClick={() => setDetailed((value) => !value)}
          >
            {t('Ramu holds {0}', { 0: memorySize(ramu) })}
            <Chevron size={13} aria-hidden="true" />
          </Button>
          {usesText}
        </div>
      ) : (
        usesText
      )}
      {detailed && (
        <dl className="m-0 grid max-w-[420px] gap-y-0.5 text-caption">
          {totals.map((row) => (
            <div key={row.key} className="flex h-5 min-w-0 items-center gap-1.5">
              <dt className="min-w-0 truncate text-(--text-3)">{t(row.label)}</dt>
              <dd className="m-0 ml-auto flex-none tabular-nums text-(--text-2)">{memorySize(row.bytes)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/**
 * The host's disks: how much of each is free, one bar, what Ramu holds behind a details line, and Free up space, open from the
 * start when something can be freed safely. The figures come from the host's background measurement, so opening this
 * never waits on it.
 */
export function StorageSection({ hostId, focus }: { hostId: string; focus?: number }) {
  useLanguage()
  const client = useQueryClient()
  const options = storageQuery(hostId)
  const query = useQuery(options)
  // Opens by itself only when something can be freed safely; otherwise the button opens it.
  const [opened, setOpened] = useState<boolean | null>(null)
  const [result, setResult] = useState<StorageFreeResult | null>(null)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  const data = query.data
  const [busy, ask] = useAskedFor(!!data?.measuring)
  const measure = () =>
    void (invokeOn(hostId, 'storage.measure') as Promise<StorageSnapshot>).then(
      (snapshot) => client.setQueryData(options.queryKey, snapshot),
      (error) => notifyError(errorText(error)),
    )
  const disks = data ? storageDisks(data) : []
  const single = disks.length === 1 ? disks[0] : undefined
  const safe = data ? selectedBytes(data.items, preselected(data.items)) : 0
  const freeing = opened ?? safe >= WORTH_FREEING
  return (
    <section ref={ref} className="flex min-h-0 flex-1 flex-col gap-3" aria-label={t('Storage')}>
      <div className="flex flex-col gap-1.5">
        <div className="flex h-7 min-w-0 items-center gap-2">
          <h2 className="m-0 text-control font-medium text-foreground">{t('Storage')}</h2>
          {single && <Low disk={single} />}
          <span className="flex-1" />
          {single?.space && (
            <span className="flex-none text-control whitespace-nowrap tabular-nums text-foreground" role="status">
              {freeText(single.space)}
            </span>
          )}
          {data?.measuredAt ? (
            <Button
              size="icon-sm"
              variant="ghost"
              className="flex-none"
              disabled={data.measuring}
              aria-label={data.measuring ? t('Measuring…') : t('Measure again')}
              title={`${data.measuring ? t('Measuring…') : t('Measure again')} · ${t('Measured at {0}', {
                0: new Date(data.measuredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              })}`}
              onClick={() => {
                ask()
                measure()
              }}
            >
              <RefreshIcon busy={busy} />
            </Button>
          ) : null}
        </div>
        <div className={cn('flex flex-col', single ? 'gap-1.5' : 'gap-3')}>
          {disks.map((disk) => (
            <DiskRow key={disk.id} disk={disk} named={!single} />
          ))}
        </div>
      </div>
      {!data?.measuredAt ? (
        query.isError ? (
          isOlderServiceError(query.error) ? (
            <OlderRamuNote hostId={hostId} />
          ) : (
            <p className="m-0 text-caption text-muted-foreground">
              {errorText(query.error) || t('This host cannot measure its disk use.')}
            </p>
          )
        ) : (
          // Held at about the size of the result, so the list doesn't push the page down on arrival.
          <LoadingLine label={t('Measuring what Ramu holds on disk…')} />
        )
      ) : (
        <>
          {result && (
            <p className="m-0 flex items-center gap-1.5 text-caption text-(--text-3)" role="status">
              <Check size={13} className="flex-none text-ok" aria-hidden="true" />
              <span className="min-w-0 truncate">{freedSummary(result, t)}</span>
            </p>
          )}
          {freeing ? (
            <FreeUpSpace
              hostId={hostId}
              items={data.items}
              disks={disks}
              checksOnFree={data.checksOnFree}
              onClose={() => setOpened(false)}
              onFreed={(freed) => {
                setResult(freed)
                setOpened(false)
                void query.refetch()
              }}
            />
          ) : (
            <Button
              size="sm"
              variant={disks.some((disk) => disk.low) ? 'default' : 'outline'}
              className="self-start"
              onClick={() => setOpened(true)}
            >
              {t('Free up space')}
            </Button>
          )}
          <TrashedFolders hostId={hostId} measuredAt={data.measuredAt} />
        </>
      )}
    </section>
  )
}
