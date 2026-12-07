import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { memorySize } from '@ramu/shared/resources'
import {
  freeCandidates,
  hasUnsavedWork,
  isSafeToFree,
  needsConfirmation,
  preselected,
  selectedBytes,
  STORAGE_CATEGORIES,
  STORAGE_CATEGORY_LABEL,
  STORAGE_UNDO_TEXT,
  type StorageFreeResult,
  type StorageItem,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ContentSkeleton } from '@/components/content-skeleton'
import { Pill, type Tone } from '@/components/tone'
import { notifyError } from './Notifications'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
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

/** Items the section names as the biggest. */
const BIGGEST = 5

const THREAD_MARK: Record<NonNullable<StorageItem['thread']>, { text: string; tone: Tone } | null> = {
  archived: { text: 'Archived', tone: 'neutral' },
  done: { text: 'Done', tone: 'neutral' },
  landed: { text: 'Landed', tone: 'ok' },
  active: null,
  none: { text: 'No thread', tone: 'neutral' },
}

/** What the person reads for an item: a worktree's thread, a cache's place, or the kind for what Ramu only counts. */
const itemTitle = (item: StorageItem) =>
  item.category === 'worktree' ||
  item.category === 'build-cache' ||
  item.category === 'logs' ||
  item.category === 'updates'
    ? item.label
    : t(STORAGE_CATEGORY_LABEL[item.category])

function Marks({ item }: { item: StorageItem }) {
  const thread = item.thread ? THREAD_MARK[item.thread] : null
  return (
    <>
      {/* Only where the title is not already the kind. */}
      {item.category !== 'worktree' && itemTitle(item) !== t(STORAGE_CATEGORY_LABEL[item.category]) && (
        <span className="truncate">{t(STORAGE_CATEGORY_LABEL[item.category])}</span>
      )}
      {thread && (
        <Pill tone={thread.tone} size="caption" className="px-1.5 py-0 font-medium">
          {t(thread.text)}
        </Pill>
      )}
      {item.busy && <span className="flex-none text-need">{t('Working now')}</span>}
      {hasUnsavedWork(item) && (
        <Pill tone="warn" size="caption" className="px-1.5 py-0 font-medium">
          {item.work === 'unpushed'
            ? t('Not pushed')
            : item.work === 'uncommitted'
              ? t('Not committed')
              : t('Unreadable')}
        </Pill>
      )}
    </>
  )
}

/**
 * Free up space, inline in the section: every removable item with what removing it does, the safe ones checked. One
 * holding work that is not committed or pushed is never checked for the person, and removing it takes a second,
 * explicit confirmation.
 */
export function FreeUpSpace({
  hostId,
  items,
  onClose,
  onFreed,
}: {
  hostId: string
  items: StorageItem[]
  onClose: () => void
  onFreed: (result: StorageFreeResult) => void
}) {
  const candidates = freeCandidates(items)
  const [chosen, setChosen] = useState<string[]>(() => preselected(candidates))
  const [confirmed, setConfirmed] = useState(false)
  const [freeing, setFreeing] = useState(false)
  const unsaved = needsConfirmation(candidates, chosen)
  const bytes = selectedBytes(candidates, chosen)
  const toggle = (id: string, on: boolean) => {
    setChosen((value) => (on ? [...value, id] : value.filter((entry) => entry !== id)))
    setConfirmed(false)
  }
  const free = async () => {
    setFreeing(true)
    try {
      const result = (await invokeOn(
        hostId,
        'storage.free',
        chosen,
        unsaved.map((item) => item.id),
      )) as StorageFreeResult
      onFreed(result)
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setFreeing(false)
    }
  }
  if (!candidates.length)
    return (
      <div className="flex flex-col gap-2 rounded-(--radius-s) bg-fill px-3 py-2.5 text-caption text-muted-foreground">
        {t('Nothing Ramu can remove here yet. Worktrees of open threads stay until they are done or archived.')}
        <Button size="xs" variant="ghost" className="self-start" onClick={onClose}>
          {t('Close')}
        </Button>
      </div>
    )
  return (
    <div className="flex flex-col gap-2 rounded-(--radius-s) border border-line px-2.5 py-2">
      <p className="m-0 text-caption text-muted-foreground">
        {t('Checked items are removed. Safe ones are checked for you; anything with unsaved work never is.')}
      </p>
      <ul className="m-0 flex max-h-64 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain p-0">
        {candidates.map((item) => {
          const checked = chosen.includes(item.id)
          const id = `storage-free-${item.id}`
          return (
            <li key={item.id} className="flex items-start gap-2 rounded-(--radius-s) px-1 py-1 hover:bg-hover">
              <Checkbox
                id={id}
                className="mt-0.5"
                checked={checked}
                onCheckedChange={(value) => toggle(item.id, value === true)}
              />
              <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-control text-foreground" title={item.path}>
                    {itemTitle(item)}
                  </span>
                  <span className="flex-none text-caption tabular-nums text-muted-foreground">
                    {memorySize(item.bytes)}
                  </span>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
                  <Marks item={item} />
                  {!isSafeToFree(item) && !hasUnsavedWork(item) && !item.busy && (
                    <span className="flex-none">{t('Not checked for you')}</span>
                  )}
                </span>
                <span className={cn('text-caption', hasUnsavedWork(item) ? 'text-need' : 'text-muted-foreground')}>
                  {t(STORAGE_UNDO_TEXT[item.undo])}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {unsaved.length > 0 && (
        <label className="flex items-start gap-2 rounded-(--radius-s) bg-need/10 px-2 py-1.5 text-caption text-foreground">
          <Checkbox className="mt-0.5" checked={confirmed} onCheckedChange={(value) => setConfirmed(value === true)} />
          <span>
            {unsaved.length === 1
              ? t('Remove 1 worktree with work that is not pushed. Its changes are kept in Git, but the folder goes.')
              : t(
                  'Remove {0} worktrees with work that is not pushed. Their changes are kept in Git, but the folders go.',
                  {
                    0: unsaved.length,
                  },
                )}
          </span>
        </label>
      )}
      <div className="flex items-center gap-2">
        <span className="flex-1 text-caption tabular-nums text-muted-foreground" role="status">
          {chosen.length ? t('Frees about {0}', { 0: memorySize(bytes) }) : t('Nothing checked')}
        </span>
        <Button size="xs" variant="ghost" onClick={onClose} disabled={freeing}>
          {t('Cancel')}
        </Button>
        <Button
          size="xs"
          variant={unsaved.length ? 'destructive' : 'default'}
          disabled={!chosen.length || freeing || (unsaved.length > 0 && !confirmed)}
          onClick={() => void free()}
        >
          {freeing ? t('Removing…') : t('Remove {0}', { 0: memorySize(bytes) })}
        </Button>
      </div>
    </div>
  )
}

/**
 * The host's disk and what Ramu holds on it: free space with a low-disk warning, Ramu's use by kind, the biggest
 * items, and Free up space. The figures come from the host's background measurement, so opening this never waits on it.
 */
export function StorageSection({ hostId, focus }: { hostId: string; focus?: number }) {
  useLanguage()
  const client = useQueryClient()
  const options = storageQuery(hostId)
  const query = useQuery(options)
  const [freeing, setFreeing] = useState(false)
  const [result, setResult] = useState<StorageFreeResult | null>(null)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  const data = query.data
  const measure = () =>
    void (invokeOn(hostId, 'storage.measure') as Promise<StorageSnapshot>).then(
      (snapshot) => client.setQueryData(options.queryKey, snapshot),
      (error) => notifyError(errorText(error)),
    )
  const disk = data?.disk ?? null
  const used = disk ? disk.totalBytes - disk.freeBytes : 0
  const ramu = disk ? Math.min(data?.ramuBytes ?? 0, used) : 0
  const totals = STORAGE_CATEGORIES.filter((category) => (data?.totals[category] ?? 0) > 0)
  const biggest = (data?.items ?? []).filter((item) => item.category !== 'build-cache').slice(0, BIGGEST)
  const safe = data ? selectedBytes(data.items, preselected(data.items)) : 0
  return (
    <section ref={ref} className="flex flex-col gap-2.5" aria-label={t('Storage')}>
      <div className="flex items-baseline gap-2">
        <h4 className="m-0 text-caption font-medium text-muted-foreground">{t('Storage')}</h4>
        {data?.low && (
          <Pill tone={data.critical ? 'bad' : 'warn'} size="caption" className="font-medium">
            {data.critical ? t('Disk nearly full') : t('Low disk')}
          </Pill>
        )}
        {disk && (
          <span className="ml-auto flex items-baseline gap-1.5 tabular-nums" role="status">
            <span className="text-control font-semibold text-foreground">
              {t('{0} free', { 0: memorySize(disk.freeBytes) })}
            </span>
            <span className="text-caption text-muted-foreground">
              {t('of {0}', { 0: memorySize(disk.totalBytes) })}
            </span>
          </span>
        )}
      </div>
      {disk && (
        <>
          <div
            role="img"
            aria-label={t('Ramu {0}, other {1}, free {2}', {
              0: memorySize(ramu),
              1: memorySize(used - ramu),
              2: memorySize(disk.freeBytes),
            })}
            className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-foreground/8"
          >
            {[
              { key: 'ramu', value: ramu, className: 'bg-brand' },
              { key: 'other', value: used - ramu, className: data?.low ? 'bg-need/70' : 'bg-foreground/25' },
            ]
              .filter((part) => part.value > 0)
              .map((part) => (
                <span
                  key={part.key}
                  className={cn('h-full min-w-[3px] first:rounded-l-full', part.className)}
                  style={{ width: `${Math.min(100, (part.value / disk.totalBytes) * 100)}%` }}
                />
              ))}
          </div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-0.5 text-caption text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 flex-none rounded-full bg-brand" />
              {t('Ramu')} {memorySize(ramu)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn('size-2 flex-none rounded-full', data?.low ? 'bg-need/70' : 'bg-foreground/25')}
              />
              {t('Other apps and files')} {memorySize(used - ramu)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 flex-none rounded-full border border-foreground/30" />
              {t('{0} free', { 0: memorySize(disk.freeBytes) })}
            </span>
          </div>
        </>
      )}
      {!data?.measuredAt ? (
        query.isError ? (
          <p className="m-0 text-caption text-muted-foreground">{t('This host cannot measure its disk use.')}</p>
        ) : (
          // Held at about the size of the result, so the totals and biggest items don't push the page down on arrival.
          <ContentSkeleton rows={5} label={t('Measuring what Ramu holds on disk…')} />
        )
      ) : (
        <>
          {!freeing && (
            <>
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-caption">
                {totals.map((category) => (
                  <div key={category} className="contents">
                    <dt className="truncate text-muted-foreground">{t(STORAGE_CATEGORY_LABEL[category])}</dt>
                    <dd className="m-0 text-right tabular-nums text-foreground">
                      {memorySize(data.totals[category] ?? 0)}
                    </dd>
                  </div>
                ))}
              </dl>
              {biggest.length > 0 && (
                <div className="flex flex-col gap-1">
                  <h5 className="m-0 text-caption font-medium text-muted-foreground">{t('Biggest')}</h5>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {biggest.map((item) => (
                      <li
                        key={item.id}
                        className="flex min-h-9 items-center gap-2.5 rounded-(--radius-s) bg-fill px-2.5 py-1"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-control text-foreground" title={item.path}>
                            {itemTitle(item)}
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
                            <Marks item={item} />
                            {item.projectName && item.category === 'worktree' && (
                              <span className="truncate">{item.projectName}</span>
                            )}
                          </span>
                        </span>
                        <span className="flex-none text-caption tabular-nums text-muted-foreground">
                          {memorySize(item.bytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {result && !freeing && (
            <p className="m-0 text-caption text-muted-foreground" role="status">
              {t('Freed {0}', { 0: memorySize(result.freedBytes) })}
              {result.skipped.length > 0 &&
                ` · ${t('{0} left as they were: {1}', {
                  0: result.skipped.length,
                  1: result.skipped
                    .slice(0, 2)
                    .map((entry) => `${entry.label} (${t(entry.reason)})`)
                    .join(', '),
                })}`}
            </p>
          )}
          {freeing ? (
            <FreeUpSpace
              hostId={hostId}
              items={data.items}
              onClose={() => setFreeing(false)}
              onFreed={(freed) => {
                setResult(freed)
                setFreeing(false)
                void query.refetch()
              }}
            />
          ) : (
            <div className="flex items-center gap-2">
              <Button size="xs" variant={data.low ? 'default' : 'outline'} onClick={() => setFreeing(true)}>
                {t('Free up space')}
              </Button>
              {safe > 0 && (
                <span className="text-caption tabular-nums text-muted-foreground">
                  {t('{0} can be freed safely', { 0: memorySize(safe) })}
                </span>
              )}
              <Button
                size="xs"
                variant="ghost"
                className="ml-auto text-muted-foreground"
                disabled={data.measuring}
                title={t('Measured at {0}', {
                  0: new Date(data.measuredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                })}
                onClick={measure}
              >
                {data.measuring ? t('Measuring…') : t('Measure again')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
