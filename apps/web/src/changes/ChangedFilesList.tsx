import { useMemo, useRef, useState } from 'react'
import { LegendList } from '@legendapp/list/react'
import type { GitStatusEntry, RepositoryBinding } from '@ramu/shared/types'
import { gitStateMark } from '@ramu/shared/workspace/gitMarks'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Archive, Copy, FileText, Minus, Plus, Undo2 } from '@/icons'
import { t } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { useContextMenu } from '../Menu'
import { FILE_DRAG_TYPE } from '../composer/ComposerSuggestions'
import { TreeRow } from '../sidebar/explorer/TreeRow'
import { fileEntry, sharedNames } from '../sidebar/FileRow'
import { CHANGE_ROW, ICON_BUTTON } from '../sidebar/scm/classes'
import { ChangeGroupHeader } from '../sidebar/scm/parts'
import { useWorkspace } from '../workspace/workspace'
import { changeRows, pathsOf, selectRows, type ChangeRow } from './changeRows'
import { setFoldChoice, useFoldChoices } from '../lib/folds'

type Item =
  | { key: string; row: ChangeRow }
  | { key: string; conflict: GitStatusEntry }
  | { key: string; header: 'staged' | 'unstaged'; count: number }

/** Where the changed files sit in their section: `explorer-panel` gives their rows the look of All files below. */
export const CHANGED_LIST = 'explorer-panel px-2 pb-1'

/** The height of `NoChanges`, all an open section with nothing to list needs. */
export const NO_CHANGES_PX = 28

export const NoChanges = () => (
  <p className="m-0 flex h-7 flex-none items-center px-3 text-caption text-muted-foreground">{t('No changes')}</p>
)

/**
 * The uncommitted files of one repository. A click shows a file's diff; ⌘-click and ⇧-click pick several, which the
 * row buttons' menu (or the bar above) stages, unstages, discards or stashes together.
 */
export function ChangedFilesList({
  taskId,
  viewTaskId = taskId,
  readOnly = false,
  binding,
  entries,
  shown,
  busy,
  stashBlocked,
  onShow,
  onConflict,
  onStage,
  onDiscard,
  onStash,
  reportError,
}: {
  taskId: string
  /** Where opened file tabs live (differs from `taskId` when browsing another checkout from a chat). */
  viewTaskId?: string
  readOnly?: boolean
  binding: RepositoryBinding
  entries: GitStatusEntry[]
  /** The row whose diff is on screen. */
  shown: string | null
  busy: boolean
  /** Why changes can't be stashed now; null when they can. */
  stashBlocked: string | null
  onShow: (row: ChangeRow) => void
  /** Conflicted files are settled in the Changes tab, so a click goes there. */
  onConflict: () => void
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
              disabled: readOnly || busy,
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
              disabled: readOnly || busy,
              run: () => onStage(pathsOf(staged), false),
            },
          ]
        : []),
      {
        key: 'stash',
        label: t('Stash selected…'),
        icon: <Archive size={14} />,
        disabled: readOnly || busy || !!stashBlocked,
        run: () => onStash(pathsOf(targets, true)),
      },
      ...(unstaged.length
        ? [
            {
              key: 'discard',
              label: t('Discard changes…'),
              icon: <Undo2 size={14} />,
              disabled: readOnly || busy,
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
              ws.openView(viewTaskId, {
                kind: 'file',
                repoId: binding.repoId,
                path: single.entry.path,
                preview: false,
                ...(viewTaskId !== taskId ? { taskId } : {}),
                ...(readOnly ? { readOnly: true } : {}),
              }),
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
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) onShow(row)
  }
  const openMenuFor = (row: ChangeRow) => {
    if (picked.has(row.key)) return setMenuRows(selection)
    setPicked(new Set([row.key]))
    anchor.current = row.key
    setMenuRows([row])
  }
  const choice = useFoldChoices()
  const folded = { staged: choice('changes:staged') === false, unstaged: choice('changes:unstaged') === false }
  const staged = rows.filter((row) => row.staged)
  const unstaged = rows.filter((row) => !row.staged)
  const shownRows = (group: ChangeRow[], name: keyof typeof folded) =>
    folded[name] ? [] : group.map((row) => ({ key: row.key, row }))
  const conflicts: Item[] = entries
    .filter((entry) => entry.staged === 'unmerged' || entry.unstaged === 'unmerged')
    .map((conflict) => ({ key: `c:${conflict.path}`, conflict }))
  // Nothing staged is the usual case: the files then need no group headings, unless one says they are folded away.
  const changed: Item[] =
    staged.length || folded.unstaged
      ? [
          ...(staged.length ? [{ key: 'h:staged', header: 'staged' as const, count: staged.length }] : []),
          ...shownRows(staged, 'staged'),
          ...(unstaged.length ? [{ key: 'h:unstaged', header: 'unstaged' as const, count: unstaged.length }] : []),
          ...shownRows(unstaged, 'unstaged'),
        ]
      : unstaged.map((row) => ({ key: row.key, row }))
  const items = [...conflicts, ...changed]

  const renderRow = (row: ChangeRow) => {
    const { entry } = row
    const slash = entry.path.lastIndexOf('/')
    return (
      <div className={`${CHANGE_ROW} relative rounded-(--radius-s)`}>
        <TreeRow
          entry={fileEntry(entry.path)}
          depth={1}
          repoId={binding.repoId}
          isOpen={false}
          isSelected={picked.size <= 1 && shown === row.key}
          isPicked={picked.size > 1 && picked.has(row.key)}
          isDropTarget={false}
          mark={row.change ? gitStateMark(row.change) : undefined}
          dir={slash > 0 && shared.has(entry.path.slice(slash + 1)) ? entry.path.slice(0, slash) : undefined}
          title={entry.origPath ? `${entry.origPath} → ${entry.path}` : entry.path}
          pressed={picked.has(row.key)}
          // Keeps room for the buttons drawn over the row, which can't be inside its own button.
          meta={<span className={`change-actions hidden ${row.staged ? 'w-6' : 'w-12.5'}`} />}
          handlers={{
            onClick: (event) => click(row, event),
            onContextMenu: (event) => {
              openMenuFor(row)
              menu.onContextMenu(event)
            },
            onContextKey: (event) => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                openMenuFor(row)
                menu.onKeyDown(event)
              }
            },
            onDragStart: (event) => {
              if (row.change === 'deleted') return event.preventDefault()
              event.dataTransfer.setData(
                FILE_DRAG_TYPE,
                JSON.stringify({ repoId: binding.repoId, path: entry.path, kind: 'file' }),
              )
              event.dataTransfer.effectAllowed = 'copy'
            },
          }}
        />
        <span className="change-actions absolute inset-y-0 right-6 hidden items-center gap-0.5">
          {!row.staged && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON}
              disabled={readOnly || busy}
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
            disabled={readOnly || busy}
            aria-label={row.staged ? t('Unstage {0}', { '0': entry.path }) : t('Stage {0}', { '0': entry.path })}
            title={row.staged ? t('Unstage') : t('Stage')}
            onClick={() => onStage([entry.path], !row.staged)}
          >
            {row.staged ? <Minus size={13} /> : <Plus size={13} />}
          </Button>
        </span>
      </div>
    )
  }

  if (!items.length) return <NoChanges />
  return (
    <div className="flex h-full min-h-0 flex-col">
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
      <OverlayScrollArea className="min-h-0 flex-1" contentClassName={CHANGED_LIST} viewportRef={setScroller}>
        <LegendList<Item>
          scrollElement={scroller}
          data={items}
          keyExtractor={(item) => item.key}
          extraData={`${busy}:${shown}:${[...picked].join()}:${folded.staged}${folded.unstaged}`}
          estimatedItemSize={28}
          renderItem={({ item }) =>
            'row' in item ? (
              renderRow(item.row)
            ) : 'conflict' in item ? (
              <TreeRow
                entry={fileEntry(item.conflict.path)}
                depth={1}
                repoId={binding.repoId}
                isOpen={false}
                isSelected={false}
                isPicked={false}
                isDropTarget={false}
                mark={gitStateMark('unmerged')}
                handlers={{ onClick: onConflict }}
              />
            ) : (
              <ChangeGroupHeader
                label={item.header === 'staged' ? t('Staged') : t('Unstaged')}
                open={!folded[item.header]}
                onToggle={() => setFoldChoice(`changes:${item.header}`, folded[item.header])}
                count={item.count}
                actionLabel={item.header === 'staged' ? t('Unstage all') : t('Stage all')}
                actionIcon={item.header === 'staged' ? <Minus size={13} /> : <Plus size={13} />}
                busy={readOnly || busy}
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
