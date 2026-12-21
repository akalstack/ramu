import { useMemo, useRef, useState } from 'react'
import { LegendList } from '@legendapp/list/react'
import type { GitStatusEntry, RepositoryBinding } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Archive, Copy, FileText, Minus, Plus, Undo2 } from '@/icons'
import { t } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { useContextMenu } from '../Menu'
import { FILE_DRAG_TYPE } from '../composer/ComposerSuggestions'
import { FILE_ROW, FileRowLabel, sharedNames } from '../sidebar/FileRow'
import { CHANGE_LIST, CHANGE_ROW, ICON_BUTTON } from '../sidebar/scm/classes'
import { LETTER } from '../sidebar/scm/constants'
import { ChangeGroupHeader } from '../sidebar/scm/parts'
import { useWorkspace } from '../workspace/workspace'
import { changeRows, pathsOf, selectRows, type ChangeRow } from './changeRows'

type Item = { key: string; row: ChangeRow } | { key: string; header: 'staged' | 'unstaged'; count: number }

/**
 * The uncommitted files of one repository. A click shows a file's diff; ⌘-click and ⇧-click pick several, which the
 * row buttons' menu (or the bar above) stages, unstages, discards or stashes together.
 */
export function ChangedFilesList({
  taskId,
  binding,
  entries,
  shown,
  busy,
  stashBlocked,
  onShow,
  onStage,
  onDiscard,
  onStash,
  reportError,
}: {
  taskId: string
  binding: RepositoryBinding
  entries: GitStatusEntry[]
  /** The row whose diff is on screen. */
  shown: string | null
  busy: boolean
  /** Why changes can't be stashed now; null when they can. */
  stashBlocked: string | null
  onShow: (key: string) => void
  onStage: (paths: string[], stage: boolean) => void
  onDiscard: (paths: string[]) => void
  onStash: (paths: string[]) => void
  reportError: (message: string) => void
}) {
  const ws = useWorkspace()
  const rows = useMemo(() => changeRows(entries), [entries])
  const shared = useMemo(() => sharedNames(entries.map((entry) => entry.path)), [entries])
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const anchor = useRef<string | null>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [menuRows, setMenuRows] = useState<ChangeRow[]>([])
  const selection = rows.filter((row) => picked.has(row.key))
  const actionsFor = (targets: ChangeRow[]) => {
    const unstaged = targets.filter((row) => !row.staged)
    const staged = targets.filter((row) => row.staged)
    return [
      ...(unstaged.length
        ? [
            {
              key: 'stage',
              label: t('Stage'),
              icon: <Plus size={14} />,
              disabled: busy,
              run: () => onStage(pathsOf(unstaged), true),
            },
          ]
        : []),
      ...(staged.length
        ? [
            {
              key: 'unstage',
              label: t('Unstage'),
              icon: <Minus size={14} />,
              disabled: busy,
              run: () => onStage(pathsOf(staged), false),
            },
          ]
        : []),
      {
        key: 'stash',
        label: t('Stash selected…'),
        icon: <Archive size={14} />,
        disabled: busy || !!stashBlocked,
        run: () => onStash(pathsOf(targets, true)),
      },
      ...(unstaged.length
        ? [
            {
              key: 'discard',
              label: t('Discard changes…'),
              icon: <Undo2 size={14} />,
              disabled: busy,
              danger: true,
              run: () => onDiscard(pathsOf(unstaged)),
            },
          ]
        : []),
    ]
  }
  const single = menuRows.length === 1 ? menuRows[0]! : null
  const menu = useContextMenu('Changed file actions', [
    ...actionsFor(menuRows).map((action) => ({
      key: action.key,
      label: (
        <>
          {action.icon}
          {action.label}
        </>
      ),
      disabled: action.disabled,
      danger: 'danger' in action && action.danger,
      onSelect: action.run,
    })),
    ...(single
      ? [
          {
            key: 'open',
            label: (
              <>
                <FileText size={14} />
                {t('Open file')}
              </>
            ),
            disabled: single.change === 'deleted',
            onSelect: () =>
              ws.openView(taskId, { kind: 'file', repoId: binding.repoId, path: single.entry.path, preview: false }),
          },
          {
            key: 'copy',
            label: (
              <>
                <Copy size={14} />
                {t('Copy relative path')}
              </>
            ),
            onSelect: () => void copyText(single.entry.path).catch((reason) => reportError(errorText(reason))),
          },
        ]
      : []),
  ])
  const click = (row: ChangeRow, event: React.MouseEvent) => {
    const next = selectRows(rows, picked, anchor.current, row.key, {
      toggle: event.metaKey || event.ctrlKey,
      range: event.shiftKey,
    })
    if (!event.shiftKey) anchor.current = row.key
    setPicked(next)
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) onShow(row.key)
  }
  const openMenuFor = (row: ChangeRow) => {
    if (picked.has(row.key)) return setMenuRows(selection)
    setPicked(new Set([row.key]))
    anchor.current = row.key
    setMenuRows([row])
  }
  const [folded, setFolded] = useState({ staged: false, unstaged: false })
  const staged = rows.filter((row) => row.staged)
  const unstaged = rows.filter((row) => !row.staged)
  const shownRows = (group: ChangeRow[], name: keyof typeof folded) =>
    folded[name] ? [] : group.map((row) => ({ key: row.key, row }))
  // Nothing staged is the usual case: the files then need no group headings.
  const items: Item[] = staged.length
    ? [
        { key: 'h:staged', header: 'staged', count: staged.length },
        ...shownRows(staged, 'staged'),
        ...(unstaged.length ? [{ key: 'h:unstaged', header: 'unstaged' as const, count: unstaged.length }] : []),
        ...shownRows(unstaged, 'unstaged'),
      ]
    : unstaged.map((row) => ({ key: row.key, row }))

  const renderRow = (row: ChangeRow) => {
    const { entry } = row
    const slash = entry.path.lastIndexOf('/')
    const active = picked.size > 1 ? picked.has(row.key) : shown === row.key
    return (
      <div
        draggable={row.change !== 'deleted'}
        onDragStart={(event) => {
          event.dataTransfer.setData(
            FILE_DRAG_TYPE,
            JSON.stringify({ repoId: binding.repoId, path: entry.path, kind: 'file' }),
          )
          event.dataTransfer.effectAllowed = 'copy'
        }}
        className={`${CHANGE_ROW} ${FILE_ROW} pl-2 pr-1 ${active ? 'bg-accent' : ''}`}
        onContextMenu={(event) => {
          openMenuFor(row)
          menu.onContextMenu(event)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            openMenuFor(row)
            menu.onKeyDown(event)
          }
        }}
      >
        <Button
          variant="tree"
          className="change-name h-full min-h-0 py-0 items-center w-auto flex-1 min-w-0 gap-1.5 px-0 [&:hover:not(:disabled)]:bg-transparent"
          title={entry.origPath ? `${entry.origPath} → ${entry.path}` : entry.path}
          aria-pressed={picked.has(row.key)}
          onClick={(event) => click(row, event)}
        >
          <FileRowLabel
            gutter={false}
            path={entry.path}
            name={entry.path.slice(slash + 1)}
            dir={slash > 0 && shared.has(entry.path.slice(slash + 1)) ? entry.path.slice(0, slash) : undefined}
          />
        </Button>
        <span className="change-actions hidden items-center gap-0.5 flex-none">
          {!row.staged && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON}
              disabled={busy}
              aria-label={t('Discard changes to {0}', { '0': entry.path })}
              title={t('Discard changes')}
              onClick={() => onDiscard([entry.path])}
            >
              <Undo2 size={13} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON}
            disabled={busy}
            aria-label={row.staged ? t('Unstage {0}', { '0': entry.path }) : t('Stage {0}', { '0': entry.path })}
            title={row.staged ? t('Unstage') : t('Stage')}
            onClick={() => onStage([entry.path], !row.staged)}
          >
            {row.staged ? <Minus size={13} /> : <Plus size={13} />}
          </Button>
        </span>
        <span
          className={`letter tabular-nums font-mono text-caption w-3.5 text-center ${row.change === 'deleted' ? 'text-bad' : row.change === 'added' || row.change === 'untracked' ? 'text-ok' : 'text-need'}`}
          title={entry.origPath ? t('Renamed') : undefined}
        >
          {LETTER[row.change ?? '']}
        </span>
      </div>
    )
  }

  if (!rows.length) return <p className="m-0 px-3 py-1 text-caption text-muted-foreground">{t('No changes')}</p>
  return (
    <div className={`${CHANGE_LIST} flex flex-col h-full min-h-0`}>
      {menu.menu}
      {selection.length > 1 && (
        <div className="flex flex-none items-center gap-0.5 px-2 pb-1 text-caption text-muted-foreground">
          <span className="flex-1 truncate" role="status">
            {t('{0} selected', { '0': selection.length })}
          </span>
          {actionsFor(selection).map((action) => (
            <Button
              key={action.key}
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON}
              disabled={action.disabled}
              aria-label={action.label}
              title={action.label}
              onClick={action.run}
            >
              {action.icon}
            </Button>
          ))}
        </div>
      )}
      <OverlayScrollArea className="min-h-0 flex-1" contentClassName="px-1 pb-1" viewportRef={setScroller}>
        <LegendList<Item>
          scrollElement={scroller}
          data={items}
          keyExtractor={(item) => item.key}
          extraData={`${busy}:${shown}:${[...picked].join()}:${folded.staged}${folded.unstaged}`}
          estimatedItemSize={28}
          renderItem={({ item }) =>
            'row' in item ? (
              renderRow(item.row)
            ) : (
              <ChangeGroupHeader
                label={item.header === 'staged' ? t('Staged') : t('Unstaged')}
                open={!folded[item.header]}
                onToggle={() => setFolded((now) => ({ ...now, [item.header]: !now[item.header] }))}
                count={item.count}
                actionLabel={item.header === 'staged' ? t('Unstage all') : t('Stage all')}
                actionIcon={item.header === 'staged' ? <Minus size={13} /> : <Plus size={13} />}
                busy={busy}
                onAction={() =>
                  onStage(pathsOf(item.header === 'staged' ? staged : unstaged), item.header !== 'staged')
                }
              />
            )
          }
        />
      </OverlayScrollArea>
    </div>
  )
}
