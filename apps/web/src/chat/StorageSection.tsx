import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { memorySize } from '@ramu/shared/resources'
import {
  checkedItems,
  freeCandidates,
  freedSummary,
  groupByUndo,
  hasUnsavedWork,
  isSafeToFree,
  needsConfirmation,
  preselected,
  selectedBytes,
  isScratchpadItem,
  keepOrder,
  scratchpadItemName,
  STORAGE_CATEGORY_LABEL,
  STORAGE_UNDO_GROUP,
  storageBreakdown,
  type FreeChoice,
  type StorageFreeResult,
  type StorageItem,
  type StorageSnapshot,
  type StorageUndo,
} from '@ramu/shared/storage'
import { Check, Download, GitBranch, HardDrive, RefreshCw, ShieldAlert, Trash2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { LoadingLine } from '@/components/loading-line'
import { MeterLegend, MeterTrack } from '@/components/meter'
import { Pill, type Tone } from '@/components/tone'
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

/** Items the section names as the biggest while Free up space is closed. */
const BIGGEST = 5

const THREAD_MARK: Record<NonNullable<StorageItem['thread']>, { text: string; tone: Tone } | null> = {
  archived: { text: 'Archived', tone: 'neutral' },
  done: { text: 'Done', tone: 'neutral' },
  landed: { text: 'Landed', tone: 'ok' },
  active: null,
  none: { text: 'No thread', tone: 'neutral' },
}

const UNDO_ICON: Record<StorageUndo, ReactNode> = {
  rebuilt: <RefreshCw size={13} />,
  'on-remote': <GitBranch size={13} />,
  'kept-in-git': <ShieldAlert size={13} />,
  downloaded: <Download size={13} />,
  none: <Trash2 size={13} />,
}

/** What the person reads for an item: a worktree's thread, a cache's place, or the kind for what Ramu only counts. */
const itemTitle = (item: StorageItem) => {
  const scratchpad = scratchpadItemName(item)
  return scratchpad ? t(scratchpad.text, scratchpad.values) : kindTitle(item)
}

const kindTitle = (item: StorageItem) =>
  item.category === 'worktree' ||
  item.category === 'build-cache' ||
  item.category === 'logs' ||
  item.category === 'updates'
    ? item.label
    : // The removable old pictures and recordings are named apart from the ones that stay with their messages.
      t(item.removable && item.id.startsWith('old:') ? item.label : STORAGE_CATEGORY_LABEL[item.category])

/** The quiet word after an item's name: a worktree's project, or the kind where the name is not already the kind. */
const itemKind = (item: StorageItem) =>
  item.category === 'worktree' || isScratchpadItem(item)
    ? item.projectName
    : itemTitle(item) !== t(STORAGE_CATEGORY_LABEL[item.category])
      ? t(STORAGE_CATEGORY_LABEL[item.category])
      : undefined

function Marks({ item }: { item: StorageItem }) {
  const thread = item.thread ? THREAD_MARK[item.thread] : null
  return (
    <>
      {thread && <Pill tone={thread.tone}>{t(thread.text)}</Pill>}
      {item.busy && <span className="flex-none text-caption text-need">{t('Working now')}</span>}
      {hasUnsavedWork(item) && (
        <Pill tone="warn">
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

/** One item on one 28px line: its name, kind and marks, then its size. `lead` is the checkbox in Free up space. */
function ItemLine({ item, lead, dim }: { item: StorageItem; lead?: ReactNode; dim?: boolean }) {
  return (
    <>
      {lead}
      <span
        className={cn(
          'min-w-0 flex-[0_1_auto] truncate text-control',
          item.category === 'build-cache' && 'font-mono text-caption',
          dim ? 'text-(--text-2)' : 'text-foreground',
        )}
        title={item.path}
      >
        {itemTitle(item)}
      </span>
      {itemKind(item) && <span className="min-w-0 truncate text-caption text-(--text-3)">{itemKind(item)}</span>}
      <Marks item={item} />
      {!isSafeToFree(item) && !hasUnsavedWork(item) && !item.busy && lead && (
        <span className="min-w-0 truncate text-caption text-(--text-3)">{t('Not checked for you')}</span>
      )}
      <span className="ml-auto flex-none pl-2 text-caption tabular-nums text-(--text-2)">{memorySize(item.bytes)}</span>
    </>
  )
}

/** Smaller than this shows as 0 MB, so it is not offered or worth opening Free up space for. */
const WORTH_FREEING = 1024 * 1024
const NO_CHANGES: FreeChoice = { unchecked: [], checked: [] }

/** The items with their rows left where the person first saw them, so newer figures move none. */
function useKeptOrder(items: StorageItem[]) {
  const [order, setOrder] = useState(() => items.map((item) => item.id))
  const kept = keepOrder(order, items)
  if (kept.some((item, index) => item.id !== order[index])) setOrder(kept.map((item) => item.id))
  return kept
}

/**
 * Free up space: every removable item, grouped by what removing it does (or biggest first), the safe ones checked. One
 * holding work that is not committed or pushed is never checked for the person, and removing it takes a second,
 * explicit confirmation.
 */
export function FreeUpSpace({
  hostId,
  items,
  checksOnFree,
  onClose,
  onFreed,
}: {
  hostId: string
  items: StorageItem[]
  /** The host keeps what stopped being safe since these figures. */
  checksOnFree?: boolean
  onClose: () => void
  onFreed: (result: StorageFreeResult) => void
}) {
  // Something too small to show a size frees nothing worth a row, such as an empty trash.
  const found = freeCandidates(items).filter((item) => item.bytes >= WORTH_FREEING || hasUnsavedWork(item))
  const candidates = useKeptOrder(found)
  const biggest = useKeptOrder([...found].sort((a, b) => b.bytes - a.bytes))
  const [choice, setChoice] = useState<FreeChoice>(NO_CHANGES)
  const chosen = checkedItems(candidates, choice)
  const safeIds = preselected(candidates)
  const onlySafe = chosen.length === safeIds.length && safeIds.every((id) => chosen.includes(id))
  const [order, setOrder] = useState<'undo' | 'biggest'>('undo')
  const [confirmed, setConfirmed] = useState(false)
  const [freeing, setFreeing] = useState(false)
  const unsaved = needsConfirmation(candidates, chosen)
  const bytes = selectedBytes(candidates, chosen)
  const toggle = (id: string, on: boolean) => {
    const safe = safeIds.includes(id)
    setChoice((value) => ({
      unchecked: safe && !on ? [...value.unchecked, id] : value.unchecked.filter((entry) => entry !== id),
      checked: !safe && on ? [...value.checked, id] : value.checked.filter((entry) => entry !== id),
    }))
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
        // What was offered as safe stays if it no longer is.
        ...(checksOnFree
          ? [candidates.filter((item) => chosen.includes(item.id) && isSafeToFree(item)).map((item) => item.id)]
          : []),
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
      <div className="flex flex-col gap-2 rounded-(--radius-m) px-3.5 py-3 text-caption text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-2)]">
        {t('Nothing Ramu can remove here yet. Worktrees of open threads stay until they are done or archived.')}
        <Button size="xs" variant="ghost" className="self-start" onClick={onClose}>
          {t('Close')}
        </Button>
      </div>
    )
  const row = (item: StorageItem) => {
    const id = `storage-free-${item.id}`
    const safe = isSafeToFree(item) || hasUnsavedWork(item)
    return (
      <li key={item.id}>
        <label
          htmlFor={id}
          className="flex h-7 cursor-pointer items-center gap-2 rounded-(--radius-row) px-2 whitespace-nowrap hover:bg-hover"
        >
          <ItemLine
            item={item}
            dim={!safe}
            lead={
              <Checkbox
                id={id}
                checked={chosen.includes(item.id)}
                onCheckedChange={(value) => toggle(item.id, value === true)}
              />
            }
          />
        </label>
      </li>
    )
  }
  const confirm = unsaved.length > 0 && (
    <label className="mx-2 my-0.5 ml-[30px] flex min-h-7 items-center gap-2 rounded-(--radius-chip) px-2 py-1 text-caption text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--need)_35%,transparent)]">
      <Checkbox checked={confirmed} onCheckedChange={(value) => setConfirmed(value === true)} />
      <span>
        {unsaved.length === 1
          ? t('Remove 1 worktree with work that is not pushed. Its changes are kept in Git, but the folder goes.')
          : t('Remove {0} worktrees with work that is not pushed. Their changes are kept in Git, but the folders go.', {
              0: unsaved.length,
            })}
      </span>
    </label>
  )
  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-(--radius-m) bg-raised shadow-[inset_0_0_0_1px_var(--line-2)]">
      <div className="flex items-center gap-2 border-b border-line py-2 pr-2.5 pl-3.5">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-control font-semibold text-foreground">{t('Free up space')}</span>
          <span className="truncate text-caption text-(--text-3)">
            {t('Safe items are pre-checked; unsaved work never is.')}
          </span>
        </span>
        <SegmentedControl
          aria-label={t('Order')}
          value={[order]}
          onValueChange={(values) => {
            if (values[0] === 'undo' || values[0] === 'biggest') setOrder(values[0])
          }}
        >
          <SegmentedItem value="undo" className="h-[22px] min-h-[22px] px-2 text-caption">
            {t('By what it undoes')}
          </SegmentedItem>
          <SegmentedItem value="biggest" className="h-[22px] min-h-[22px] px-2 text-caption">
            {t('Biggest')}
          </SegmentedItem>
        </SegmentedControl>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pt-0.5 pb-1.5">
        {order === 'biggest' ? (
          <>
            <ul className="m-0 list-none p-0 pt-1">{biggest.map(row)}</ul>
            {confirm}
          </>
        ) : (
          groupByUndo(candidates).map((group) => (
            <section key={group.undo} aria-label={t(STORAGE_UNDO_GROUP[group.undo])}>
              <h5
                className={cn(
                  'm-0 mt-1 flex h-6 items-center gap-1.5 px-2 text-caption font-medium',
                  group.unsaved ? 'text-need' : 'text-(--text-3)',
                )}
              >
                {UNDO_ICON[group.undo]}
                <span className="min-w-0 truncate">{t(STORAGE_UNDO_GROUP[group.undo])}</span>
                <span className="ml-auto font-normal tabular-nums">{memorySize(group.bytes)}</span>
              </h5>
              <ul className="m-0 list-none p-0">
                {keepOrder(
                  candidates.map((item) => item.id),
                  group.items,
                ).map(row)}
              </ul>
              {group.unsaved &&
                (confirm || (
                  <p className="m-0 mx-2 my-0.5 ml-[30px] px-2 text-caption text-(--text-2)">
                    {t('Checking one asks you to confirm again; its changes stay in Git.')}
                  </p>
                ))}
            </section>
          ))
        )}
      </div>
      <div className="flex h-11 flex-none items-center gap-1.5 border-t border-line pr-2.5 pl-3.5">
        <span className="min-w-0 flex-1 truncate text-caption tabular-nums text-(--text-2)" role="status">
          {chosen.length
            ? t('Frees about {0} · {1} checked', { 0: memorySize(bytes), 1: chosen.length })
            : t('Nothing checked')}
        </span>
        {safeIds.length > 0 && !onlySafe && (
          <Button
            size="sm"
            variant="ghost"
            disabled={freeing}
            onClick={() => {
              setChoice(NO_CHANGES)
              setConfirmed(false)
            }}
          >
            {t('Check the safe ones')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onClose} disabled={freeing}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          variant={unsaved.length ? 'destructive' : 'default'}
          disabled={!chosen.length || freeing || (unsaved.length > 0 && !confirmed)}
          onClick={() => void free()}
        >
          {/* Both labels hold the cell, so the button keeps its width while it works. */}
          <span className="grid *:col-start-1 *:row-start-1">
            <span className={cn(freeing && 'invisible')}>{t('Remove {0}', { 0: memorySize(bytes) })}</span>
            <span className={cn(!freeing && 'invisible')}>{t('Removing…')}</span>
          </span>
        </Button>
      </div>
    </div>
  )
}

/**
 * The host's disk and what Ramu holds on it: free space with a low-disk warning, Ramu's use by kind, and Free up space,
 * open from the start when something can be freed safely; closed, the biggest items show instead. The figures come from the host's background measurement,
 * so opening this never waits on it.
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
  const measure = () =>
    void (invokeOn(hostId, 'storage.measure') as Promise<StorageSnapshot>).then(
      (snapshot) => client.setQueryData(options.queryKey, snapshot),
      (error) => notifyError(errorText(error)),
    )
  const disk = data?.disk ?? null
  const used = disk ? disk.totalBytes - disk.freeBytes : 0
  const ramu = disk ? Math.min(data?.ramuBytes ?? 0, used) : 0
  const otherFill = data?.low ? 'bg-need/70' : 'bg-(--line-2)'
  const totals = data ? storageBreakdown(data) : []
  const biggest = (data?.items ?? []).filter((item) => item.category !== 'build-cache').slice(0, BIGGEST)
  const safe = data ? selectedBytes(data.items, preselected(data.items)) : 0
  const freeing = opened ?? safe >= WORTH_FREEING
  const setFreeing = setOpened
  return (
    <section ref={ref} className="flex min-h-0 flex-1 flex-col gap-3" aria-label={t('Storage')}>
      <div className="flex h-7 min-w-0 items-center gap-2">
        <HardDrive size={16} className="flex-none text-(--text-3)" aria-hidden="true" />
        <h2 className="m-0 text-body font-semibold text-foreground">{t('Storage')}</h2>
        {data?.low && (
          <Pill tone={data.critical ? 'bad' : 'warn'}>{data.critical ? t('Disk nearly full') : t('Low disk')}</Pill>
        )}
        {data?.critical && (
          <span className="min-w-0 truncate text-caption text-(--text-3)">{t('Unattended starts wait for room')}</span>
        )}
        <span className="flex-1" />
        {disk && (
          <span className="flex flex-none items-baseline gap-1.5 whitespace-nowrap tabular-nums" role="status">
            <span className="text-control font-semibold text-foreground">
              {t('{0} free', { 0: memorySize(disk.freeBytes) })}
            </span>
            <span className="text-caption text-(--text-3)">{t('of {0}', { 0: memorySize(disk.totalBytes) })}</span>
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
            onClick={measure}
          >
            <RefreshCw size={14} className={cn(data.measuring && 'animate-spin motion-reduce:animate-none')} />
          </Button>
        ) : null}
      </div>
      {disk && (
        <div className="flex flex-col gap-1.5">
          <MeterTrack
            total={disk.totalBytes}
            label={t('Ramu {0}, other {1}, free {2}', {
              0: memorySize(ramu),
              1: memorySize(used - ramu),
              2: memorySize(disk.freeBytes),
            })}
            parts={[
              { key: 'ramu', value: ramu, className: 'bg-brand' },
              { key: 'other', value: used - ramu, className: otherFill },
            ]}
          />
          <MeterLegend
            entries={[
              { key: 'ramu', label: t('Ramu'), text: memorySize(ramu), className: 'bg-brand' },
              {
                key: 'other',
                label: t('Other apps and files'),
                text: memorySize(used - ramu),
                className: otherFill,
              },
              { key: 'free', label: t('{0} free', { 0: memorySize(disk.freeBytes) }), text: '', className: '' },
            ]}
          />
        </div>
      )}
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
          // Held at about the size of the result, so the totals and the list don't push the page down on arrival.
          <LoadingLine label={t('Measuring what Ramu holds on disk…')} />
        )
      ) : (
        <>
          <dl className="m-0 grid grid-cols-3 gap-x-5 gap-y-0.5 text-caption max-[1100px]:grid-cols-2">
            {totals.map((row) => (
              <div key={row.key} className="flex h-5 min-w-0 items-center gap-1.5">
                <dt className="min-w-0 truncate text-(--text-3)">{t(row.label)}</dt>
                <dd className="m-0 ml-auto flex-none font-medium tabular-nums text-foreground">
                  {memorySize(row.bytes)}
                </dd>
              </div>
            ))}
          </dl>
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
              checksOnFree={data.checksOnFree}
              onClose={() => setFreeing(false)}
              onFreed={(freed) => {
                setResult(freed)
                setFreeing(false)
                void query.refetch()
              }}
            />
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Button size="sm" variant={data.low ? 'default' : 'outline'} onClick={() => setFreeing(true)}>
                  {t('Free up space')}
                </Button>
                {safe > 0 && (
                  <span className="text-caption tabular-nums text-(--text-3)">
                    {t('{0} can be freed safely', { 0: memorySize(safe) })}
                  </span>
                )}
              </div>
              {biggest.length > 0 && (
                <div className="flex flex-col">
                  <h3 className="m-0 flex h-6 items-center text-caption font-semibold text-(--text-3)">
                    {t('Biggest')}
                  </h3>
                  <ul className="m-0 list-none p-0">
                    {biggest.map((item) => (
                      <li key={item.id} className="flex h-7 items-center gap-2 px-2 whitespace-nowrap">
                        <ItemLine item={item} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
