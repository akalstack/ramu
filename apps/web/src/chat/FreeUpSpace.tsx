import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { memorySize } from '@ramu/shared/resources'
import {
  checkedItems,
  preselected,
  type FreeChoice,
  type StorageFreeResult,
  type StorageDiskUse,
  type StorageItem,
} from '@ramu/shared/storage'
import {
  chosenCount,
  chosenSize,
  countsEach,
  diskLabel,
  FREE_GROUP,
  foldRows,
  freeable,
  freeGroups,
  freeRequest,
  groupCheck,
  itemName,
  keepRows,
  leftOut,
  listedDisks,
  looseState,
  removeText,
  rowDisks,
  setChecked,
  staying,
  toggleGroup,
  type FreeGroup,
  type FreeRow,
} from '@ramu/shared/freeSpace'
import { ChevronDown, ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ChipMenu } from '@/components/chip-menu'
import { ConfirmFooter } from '@/components/confirm-footer'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/dialog'
import { RowButton } from '@/components/row-button'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { notifyError } from './Notifications'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { cn } from 'cn'

const NO_CHANGES: FreeChoice = { unchecked: [], checked: [] }

const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

/** What sets an item apart: why a group's checkbox leaves it out, or when it goes by itself. */
const noteOf = (item: StorageItem) => {
  const why = leftOut(item)
  if (why) return { text: t(why.text, why.values), need: item.removable }
  const state = looseState(item)
  if (state) return { text: t(state.text), need: false }
  if (item.goesAt) return { text: t('Goes on {0}', { 0: day(item.goesAt) }), need: false }
  return null
}

function Note({ item }: { item: StorageItem }) {
  const note = noteOf(item)
  return (
    note && (
      <span className={cn('min-w-0 truncate text-caption', note.need ? 'text-need' : 'text-(--text-3)')}>
        {note.text}
      </span>
    )
  )
}

const Size = ({ bytes }: { bytes: number }) => (
  <span className="ml-auto flex-none pl-2 text-caption tabular-nums text-(--text-2)">{memorySize(bytes)}</span>
)

/** Every row's place as the person first saw it, so neither newer figures nor another disk's list move any. */
function useKeptOrder(rows: FreeRow[]) {
  const [order, setOrder] = useState(() => rows.map((row) => row.key))
  const kept = keepRows(order, rows)
  if (kept.some((row, index) => row.key !== order[index])) setOrder(kept.map((row) => row.key))
  return kept.map((row) => row.key)
}

/**
 * Free up space: what Ramu can remove, one row a thread, the safe ones checked. A group's checkbox takes everything in
 * it but what may be the only copy of something, which is checked one by one. Anything that cannot be undone is
 * confirmed once for all of it.
 */
export function FreeUpSpace({
  hostId,
  items: every,
  disks = [],
  checksOnFree,
  onClose,
  onFreed,
}: {
  hostId: string
  items: StorageItem[]
  /** The host's disks; with several, each row says its disk and the list can show one of them. */
  disks?: StorageDiskUse[]
  /** The host keeps what stopped being safe since these figures. */
  checksOnFree?: boolean
  onClose: () => void
  onFreed: (result: StorageFreeResult) => void
}) {
  const [disk, setDisk] = useState('')
  const filters = listedDisks(every, disks)
  // Only what is listed is removed, so choosing a disk also keeps what is checked on another.
  const only = filters.length > 1 ? filters.find((entry) => entry.id === disk) : undefined
  const items = only ? every.filter((item) => item.disk === only.id) : every
  const candidates = freeable(items)
  const keyed = (groups: FreeGroup[]) =>
    groups.flatMap((group) => group.rows.map((row) => ({ ...row, key: `${group.key}:${row.key}` })))
  const bySize = (rows: FreeRow[]) => [...rows].sort((a, b) => b.bytes - a.bytes)
  const groups = freeGroups(items)
  const all = keyed(freeGroups(every))
  const placed = keepRows(useKeptOrder(all), keyed(groups))
  const biggest = keepRows(useKeptOrder(bySize(all)), keyed(groups))
  const [choice, setChoice] = useState<FreeChoice>(NO_CHANGES)
  const [order, setOrder] = useState<'group' | 'biggest'>('group')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [freeing, setFreeing] = useState(false)
  /** The row last pressed and which way, where a Shift-click range starts. */
  const anchor = useRef<{ key: string; on: boolean } | null>(null)
  const chosen = checkedItems(candidates, choice)
  const safeIds = preselected(candidates)
  const onlySafe = chosen.length === safeIds.length && safeIds.every((id) => chosen.includes(id))
  const size = chosenSize(candidates, chosen, t)
  const remove = removeText(candidates, chosen, disks, t)
  const count = chosenCount(groups, chosen)
  const request = freeRequest(candidates, chosen, !!checksOnFree)
  const rest = staying(
    items,
    (only ? [only] : disks).reduce((sum, entry) => sum + entry.ramuBytes, 0),
  )
  const toggleOpen = (key: string) =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })

  const free = async () => {
    setConfirming(false)
    setFreeing(true)
    try {
      onFreed(
        (await invokeOn(
          hostId,
          'storage.free',
          request.ids,
          request.confirmed,
          ...(request.safe ? [request.safe] : []),
        )) as StorageFreeResult,
      )
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setFreeing(false)
    }
  }

  if (!groups.length && !only)
    return (
      <div className="flex flex-col gap-2 rounded-(--radius-m) px-3.5 py-3 text-caption text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-2)]">
        {t('Nothing Ramu can remove here yet. Worktrees of open threads stay until they are done or archived.')}
        <Button size="xs" variant="ghost" className="self-start" onClick={onClose}>
          {t('Close')}
        </Button>
      </div>
    )

  /** The rows on screen in order, for a Shift-click range: folded ones are not part of it. */
  const lists: { key: string; rows: FreeRow[]; label?: string; line?: string; bytes: number }[] =
    order === 'biggest'
      ? [
          {
            key: 'all',
            rows: biggest,
            label: t('Everything here'),
            bytes: groups.reduce((sum, group) => sum + group.bytes, 0),
          },
        ]
      : groups.map((group) => ({
          key: group.key,
          rows: placed.filter((row) => row.key.startsWith(`${group.key}:`)),
          label: t(FREE_GROUP[group.key].title),
          line: t(FREE_GROUP[group.key].line),
          bytes: group.bytes,
        }))
  const folded = lists.map((list) => ({ ...list, ...foldRows(list.rows) }))
  const onScreen = folded.flatMap((list) => [...list.shown, ...(open.has(`more:${list.key}`) ? list.more : [])])

  const press = (row: FreeRow, event?: MouseEvent) => {
    const start = anchor.current && onScreen.findIndex((entry) => entry.key === anchor.current!.key)
    const end = onScreen.findIndex((entry) => entry.key === row.key)
    if (event?.shiftKey && start != null && start >= 0 && end >= 0) {
      const members = onScreen.slice(Math.min(start, end), Math.max(start, end) + 1).flatMap((entry) => entry.items)
      const { on } = anchor.current!
      setChoice((value) =>
        setChecked(
          candidates,
          value,
          members.filter((item) => !on || !leftOut(item)).map((item) => item.id),
          on,
        ),
      )
      return
    }
    const next =
      row.items.length > 1
        ? toggleGroup(candidates, choice, row.items)
        : setChecked(candidates, choice, [row.items[0]!.id], !chosen.includes(row.items[0]!.id))
    anchor.current = {
      key: row.key,
      on: checkedItems(candidates, next).some((id) => row.items.some((item) => item.id === id)),
    }
    setChoice(next)
  }

  const line = (lead: ReactNode, body: ReactNode, key: string, indent = false) => (
    <div
      key={key}
      className={cn(
        'flex h-7 items-center gap-2 rounded-(--radius-row) px-2 whitespace-nowrap hover:bg-hover',
        indent && 'pl-[52px]',
      )}
    >
      {lead}
      {body}
    </div>
  )

  const rowView = (row: FreeRow) => {
    const title = row.copy ? t(row.title) : row.title
    const several = row.items.length > 1
    const check = groupCheck(row.items, chosen)
    const single = row.items[0]!
    const expanded = open.has(row.key)
    const about = [row.project, row.branch, only ? '' : rowDisks(row, disks, t)].filter(Boolean).join(' · ')
    return (
      <li key={row.key}>
        {line(
          <Checkbox
            aria-label={several ? t('Everything in {0}', { 0: title }) : title}
            checked={several ? check.state === 'all' : chosen.includes(single.id)}
            indeterminate={several && check.state === 'some'}
            disabled={several ? !check.takes.length && check.state === 'none' : !single.removable}
            onCheckedChange={(_, { event }) => press(row, event as unknown as MouseEvent)}
          />,
          <>
            {several ? (
              <RowButton
                className="h-7 min-w-0 flex-[0_1_auto] gap-1 px-0 py-0 hover:bg-transparent"
                aria-expanded={expanded}
                onClick={() => toggleOpen(row.key)}
              >
                <span className="min-w-0 truncate text-control text-foreground">{title}</span>
                <span className="flex-none text-(--text-3)" aria-hidden="true">
                  {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              </RowButton>
            ) : (
              <span
                className="min-w-0 flex-[0_1_auto] cursor-default truncate text-control text-foreground select-none"
                title={single.path}
                onClick={(event) => press(row, event)}
              >
                {title}
              </span>
            )}
            {countsEach(row) ? (
              <span className="flex-none text-caption tabular-nums text-(--text-3)">{row.items.length}</span>
            ) : (
              about && <span className="min-w-0 truncate text-caption text-(--text-3)">{about}</span>
            )}
            {several ? <LeftOut count={check.left} /> : <Note item={single} />}
            {several && row.items.some((item) => item.goesAt) && (
              <span className="min-w-0 truncate text-caption text-(--text-3)">
                {t('Each goes by itself a week or more after its thread finished')}
              </span>
            )}
            <Size bytes={row.bytes} />
          </>,
          row.key,
        )}
        {several && expanded && (
          <ul className="m-0 list-none p-0" aria-label={title}>
            {row.items.map((item) => {
              const name = itemName(item, row)
              const label = name.copy ? t(name.title) : name.title
              const id = `storage-free-${item.id}`
              return (
                <li key={item.id}>
                  <label htmlFor={id} className="block cursor-default">
                    {line(
                      <Checkbox
                        id={id}
                        aria-label={label}
                        checked={chosen.includes(item.id)}
                        disabled={!item.removable}
                        onCheckedChange={(value) =>
                          setChoice((current) => setChecked(candidates, current, [item.id], value === true))
                        }
                      />,
                      <>
                        <span
                          className="min-w-0 flex-[0_1_auto] truncate text-caption text-(--text-2)"
                          title={item.path}
                        >
                          {label}
                        </span>
                        <Note item={item} />
                        <Size bytes={item.bytes} />
                      </>,
                      item.id,
                      true,
                    )}
                  </label>
                </li>
              )
            })}
          </ul>
        )}
      </li>
    )
  }

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-(--radius-m) bg-raised shadow-[inset_0_0_0_1px_var(--line-2)]">
      <div className="flex items-center gap-2 border-b border-line py-2 pr-2.5 pl-3.5">
        <span className="min-w-0 flex-1 text-control font-semibold text-foreground">{t('Free up space')}</span>
        {filters.length > 1 && (
          <ChipMenu
            label={t('Disk')}
            value={only?.id ?? ''}
            options={[
              { value: '', label: t('All disks') },
              ...filters.map((entry) => ({ value: entry.id, label: diskLabel(entry, t) })),
            ]}
            onChange={(value) => {
              anchor.current = null
              setDisk(value)
            }}
          />
        )}
        <SegmentedControl
          aria-label={t('Order')}
          value={[order]}
          onValueChange={(values) => {
            if (values[0] !== 'group' && values[0] !== 'biggest') return
            anchor.current = null
            setOrder(values[0])
          }}
        >
          <SegmentedItem value="group" className="h-[22px] min-h-[22px] px-2 text-caption">
            {t('Grouped')}
          </SegmentedItem>
          <SegmentedItem value="biggest" className="h-[22px] min-h-[22px] px-2 text-caption">
            {t('Biggest')}
          </SegmentedItem>
        </SegmentedControl>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pt-0.5 pb-1.5">
        {folded.map((list) => {
          const members = list.rows.flatMap((row) => row.items)
          const check = groupCheck(members, chosen)
          const moreOpen = open.has(`more:${list.key}`)
          return (
            <section key={list.key} aria-label={list.label}>
              <h5 className="m-0 mt-1.5 flex h-7 items-center gap-2 px-2 text-caption font-medium whitespace-nowrap text-(--text-2)">
                <Checkbox
                  aria-label={t('Everything in {0}', { 0: list.label! })}
                  checked={check.state === 'all'}
                  indeterminate={check.state === 'some'}
                  disabled={!check.takes.length && check.state === 'none'}
                  onCheckedChange={() => setChoice(toggleGroup(candidates, choice, members))}
                />
                <span className="flex-none">{list.label}</span>
                <span className="flex-none font-normal tabular-nums text-(--text-3)">{list.rows.length}</span>
                {list.line && <span className="min-w-0 truncate font-normal text-(--text-3)">{list.line}</span>}
                <LeftOut count={check.left} />
                <Size bytes={list.bytes} />
              </h5>
              <ul className="m-0 list-none p-0">{[...list.shown, ...(moreOpen ? list.more : [])].map(rowView)}</ul>
              {list.more.length > 0 && (
                <Button
                  size="xs"
                  variant="ghost"
                  className="ml-[30px] font-normal text-(--text-3)"
                  aria-expanded={moreOpen}
                  onClick={() => toggleOpen(`more:${list.key}`)}
                >
                  {moreOpen
                    ? t('Show less')
                    : t('Show {0} more · {1}', {
                        0: list.more.length,
                        1: memorySize(list.more.reduce((sum, row) => sum + row.bytes, 0)),
                      })}
                </Button>
              )}
            </section>
          )
        })}
        {rest.map((row) => (
          <p key={row.text} className="m-0 mt-1.5 flex h-7 items-center px-2 text-caption text-(--text-3)">
            {t(row.text)}
            <Size bytes={row.bytes} />
          </p>
        ))}
      </div>
      <div className="flex h-11 flex-none items-center gap-1.5 border-t border-line pr-2.5 pl-3.5">
        <span className="min-w-0 flex-1 truncate text-caption tabular-nums text-(--text-2)" role="status">
          {count ? t('{0} checked', { 0: count }) : t('Nothing checked')}
        </span>
        {safeIds.length > 0 && !onlySafe && (
          <Button size="sm" variant="ghost" disabled={freeing} onClick={() => setChoice(NO_CHANGES)}>
            {t('Check the safe ones')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onClose} disabled={freeing}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          variant={request.asking ? 'destructive' : 'default'}
          disabled={!chosen.length || freeing}
          onClick={() => (request.asking ? setConfirming(true) : void free())}
        >
          {/* Both labels hold the cell, so the button keeps its width while it works. */}
          <span className="grid *:col-start-1 *:row-start-1">
            <span className={cn(freeing && 'invisible')}>{remove}</span>
            <span className={cn(!freeing && 'invisible')}>{t('Removing…')}</span>
          </span>
        </Button>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {count === 1
                ? t('Remove 1 thing, {0}?', { 0: size })
                : t('Remove {0} things, {1}?', { 0: count, 1: size })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('This can’t be undone.')}
              {request.unsaved > 0 &&
                ` ${
                  request.unsaved === 1
                    ? t('The changes of 1 worktree that is not pushed are kept in Git.')
                    : t('The changes of {0} worktrees that are not pushed are kept in Git.', { 0: request.unsaved })
                }`}
              {request.trashed > 0 && ` ${t('Leftover project folders go to Ramu’s trash instead.')}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ConfirmFooter label={remove} destructive onConfirm={() => void free()} />
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function LeftOut({ count }: { count: number }) {
  return (
    count > 0 && <span className="flex-none text-caption font-normal text-need">{t('{0} left out', { 0: count })}</span>
  )
}
