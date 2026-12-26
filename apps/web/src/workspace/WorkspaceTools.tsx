import { Button } from '@/components/desktop-button'
import { LIST_FILTER_INPUT, SearchField } from '@/components/search-field'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { ArrowLeft } from '@/icons'
import { fuzzy } from '@ramu/shared/fuzzy'
import type { ChangeReview, GitStatus, PullRequestFile, RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { CHANGED_LIST, ChangedFilesList } from '../changes/ChangedFilesList'
import type { ChangeRow } from '../changes/changeRows'
import type { ChangesChoice } from '../changes/changesChoice'
import { RepositoryPicker } from '../changes/RepositoryPicker'
import { stashBlockedBy, useChangedFileActions } from '../changes/useChangedFileActions'
import {
  useCheckoutChanges,
  usePanelCheckout,
  type ChangesTarget,
  type PanelCheckout,
} from '../changes/useCheckoutChanges'
import { patchTotals, useCompareBase, useGitPatch } from '../changes/useComparison'
import { notifyError } from '../chat/Notifications'
import { LineStats } from '../git/LineStats'
import { useGitChanges } from '../git/useGitChangeCount'
import type { useAppear } from '../lib/appear'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatCount, t, useLanguage } from '../i18n'
import { rankTop } from '../palette/sources'
import { ExplorerPanel } from '../sidebar/ExplorerPanel'
import { COLUMN_SCROLL } from '../sidebar/explorer/constants'
import { ExplorerActions } from '../sidebar/explorer/ExplorerActions'
import { ScratchpadSection, useScratchpad } from '../sidebar/explorer/ScratchpadTree'
import { SectionFrame, SectionLine, StackedSections } from '@/components/stacked-sections'
import { TreeRow } from '../sidebar/explorer/TreeRow'
import { fileEntry, sharedNames } from '../sidebar/FileRow'
import { SearchPanel } from '../sidebar/SearchPanel'
import { useHost } from './HostProvider'
import { listCss, listRange } from './paneSizes'
import { useListSize } from './panelLayout'
import { useWorkspace } from './workspace'
import { BorrowedCheckout } from './BorrowedCheckout'
import { ChatProjectPicker } from './ChatProjectPicker'

/**
 * What the file column lists: a filter, the changed files and all files of the checkout a tab shows, or the search in
 * them. Files, an open file and Changes share one, which stays mounted while the tabs beside it change, so its
 * filter, open folders and scroll place never move.
 */
export function FileColumn({
  taskId,
  target,
  shown,
  visible,
  onPicked,
}: {
  taskId: string
  /** Another thread whose changes the tab shows. */
  target?: ChangesTarget
  /** The tab it is beside. */
  shown: ViewDescriptor | null
  /** Whether its pane is on screen: search takes the keyboard as it opens. */
  visible: boolean
  /** Runs when a changed file was picked, also the one already shown. */
  onPicked: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const checkout = usePanelCheckout(taskId, target)
  const { picker, checkoutId } = checkout
  const searching = visible && !target && ws.ui.sidebar === 'search'
  const key = ws.workspaceOf(checkoutId)
  // Another checkout starts with no filter.
  const [filter, setFilter] = useState({ key, text: '' })
  const query = filter.key === key ? filter.text : ''
  return (
    <aside
      className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 [&_.search-title]:m-[0_0_4px] [&_.search-title]:min-h-7 flex flex-col flex-1 h-full min-w-0 min-h-0 overflow-hidden"
      aria-label={t('Files')}
    >
      <header className="flex flex-none flex-col px-2">
        {picker.showPicker && picker.options.length > 1 && (
          <div className="flex h-10 items-center">
            <ChatProjectPicker picker={picker} />
          </div>
        )}
        <div className="flex h-10 items-center gap-1">
          {searching ? (
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => ws.setSidebar('explorer')}>
              <ArrowLeft data-icon="inline-start" />
              {t('Files')}
            </Button>
          ) : (
            <SearchField
              size="sm"
              className="file-filter flex-1"
              value={query}
              onChange={(text) => setFilter({ key, text })}
              label={t('Filter files')}
              placeholder={t('Filter files…')}
              inputClassName={LIST_FILTER_INPUT}
            />
          )}
        </div>
      </header>
      <CachedTool active={!searching}>
        <BorrowedCheckout owner={checkoutId} pane={taskId}>
          <CheckoutTree
            key={key}
            filter={query}
            taskId={taskId}
            checkout={checkout}
            target={target}
            shown={shown}
            onPicked={onPicked}
          />
        </BorrowedCheckout>
      </CachedTool>
      <CachedTool active={searching}>
        <BorrowedCheckout owner={checkoutId} pane={taskId}>
          <SearchPanel key={key} taskId={checkoutId} />
        </BorrowedCheckout>
      </CachedTool>
    </aside>
  )
}

/** The file column's list: a filter over every file, the changed files, then all files. */
export function FileTree({
  filter,
  taskId,
  viewTaskId = taskId,
  terminalTitle,
  hasRepo = true,
  unchanged,
  changed,
  changedMeta,
  changedTotal,
  changedActions,
}: {
  /** What is typed over the list: it shows the matching files instead of the sections. */
  filter: string
  taskId: string
  /** Where opened file tabs live (differs from `taskId` when browsing another checkout from a chat). */
  viewTaskId?: string
  terminalTitle?: string
  /** False when inspecting a folder with no Git repository (e.g. a chat): omits the empty Changed files section. */
  hasRepo?: boolean
  /** Whether there is nothing to list as changed; undefined while that is not read yet. */
  unchanged: boolean | undefined
  /** The Changed files section's list. */
  changed: ReactNode
  /** Which changes they are, beside the heading, and what picks others. */
  changedMeta?: ReactNode
  /** How many lines they are, at the heading's end. */
  changedTotal?: ReactNode
  changedActions?: ReactNode
}) {
  useLanguage()
  // Reading the changes again keeps the section as the last reading left it.
  const [clean, setClean] = useState(unchanged)
  if (unchanged !== undefined && unchanged !== clean) setClean(unchanged)
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [files, setFiles] = useState<{ repoId: string; path: string }[] | null>(null)
  const query = filter.trim()
  useEffect(() => {
    if (!query || files) return
    let disposed = false
    void invoke('files.all', taskId).then(
      (value) => !disposed && setFiles(value),
      () => !disposed && setFiles([]),
    )
    return () => {
      disposed = true
    }
  }, [query, files, invoke, taskId])
  const scratchpad = useScratchpad(taskId)
  const bindings = ws.bindings[taskId] ?? []
  const many = bindings.length > 1
  // With one folder its heading stands in for the folder's own row, which is left out.
  const only = bindings.length === 1 ? bindings[0] : undefined
  const borrowed = viewTaskId !== taskId
  const openFile = (file: { repoId: string; path: string }, preview: boolean) =>
    ws.openView(viewTaskId, {
      kind: 'file',
      repoId: file.repoId,
      path: file.path,
      preview,
      ...(borrowed ? { taskId } : {}),
    })
  const matches = query ? rankTop(files ?? [], (file) => fuzzy(query, file.path)?.score ?? null, 200).items : []
  return (
    <div className="panel-tree flex flex-col flex-1 min-h-0 min-w-0">
      {query ? (
        <OverlayScrollArea className={`flex-1 min-h-0 ${COLUMN_SCROLL}`} contentClassName="explorer-panel px-2 pb-3">
          <ul className="m-0 list-none p-0" aria-label={t('Matching files')}>
            {matches.map((file) => (
              <li key={`${file.repoId}:${file.path}`}>
                <TreeFileButton
                  repoId={file.repoId}
                  path={file.path}
                  detail={many ? ws.binding(taskId, file.repoId)?.repoName : undefined}
                  onClick={() => openFile(file, true)}
                  onOpenPinned={() => openFile(file, false)}
                />
              </li>
            ))}
          </ul>
          {files && !matches.length && (
            <p className="m-0 px-2 py-1.5 text-caption text-muted-foreground">{t('No matching files')}</p>
          )}
        </OverlayScrollArea>
      ) : (
        <>
          <StackedSections
            id="tree-changes-tab"
            formerId="tree-changes"
            sections={[
              ...(hasRepo
                ? [
                    {
                      id: 'changed',
                      size: 30,
                      quiet: clean,
                      node: clean ? (
                        <SectionLine label={t('Changed files')} actions={changedActions}>
                          {t('No changes')}
                        </SectionLine>
                      ) : (
                        <SectionFrame
                          label={t('Changed files')}
                          meta={changedMeta}
                          total={changedTotal}
                          actions={changedActions}
                        >
                          {changed}
                        </SectionFrame>
                      ),
                    },
                  ]
                : []),
              {
                id: 'all',
                size: hasRepo ? 50 : 80,
                node: (
                  <SectionFrame label={t('All files')} title={only?.cwd} hoverActions={<ExplorerActions />}>
                    <ExplorerPanel targetTaskId={taskId} viewTaskId={viewTaskId} terminalTitle={terminalTitle} />
                  </SectionFrame>
                ),
              },
              ...(scratchpad.listing
                ? [
                    {
                      id: 'scratchpad',
                      size: 20,
                      folded: true,
                      bottom: true,
                      node: (
                        <ScratchpadSection
                          taskId={taskId}
                          bindings={bindings}
                          listing={scratchpad.listing}
                          refresh={scratchpad.refresh}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </>
      )}
    </div>
  )
}

function TreeFileButton({
  repoId,
  path,
  detail,
  showDir = true,
  active = false,
  onClick,
  onOpenPinned,
  meta,
}: {
  repoId: string
  path: string
  detail?: string
  /** The folder beside the name; off, the row reads like the Explorer's and the path is in its tooltip. */
  showDir?: boolean
  active?: boolean
  onClick: () => void
  /** Opens it in a tab of its own (⌘-click, middle click, double click). */
  onOpenPinned?: () => void
  meta?: ReactNode
}) {
  const slash = path.lastIndexOf('/')
  return (
    <TreeRow
      entry={fileEntry(path)}
      depth={0}
      repoId={repoId}
      isOpen={false}
      isSelected={active}
      isPicked={false}
      isDropTarget={false}
      meta={meta}
      dir={showDir ? (slash > 0 ? path.slice(0, slash) : detail) : undefined}
      handlers={{ onClick, onOpenPinned }}
    />
  )
}

/** The files of a turn's review, with their line counts; picking one opens its change. */
export function ReviewFiles({
  taskId,
  review,
  active,
  onPick,
}: {
  taskId: string
  review: ChangeReview
  active?: string
  onPick: (fileId: string) => void
}) {
  const ws = useWorkspace()
  const many = (ws.bindings[taskId] ?? []).length > 1
  const shared = sharedNames(review.files.map((file) => file.path))
  return (
    <OverlayScrollArea className={`min-h-0 ${COLUMN_SCROLL}`} contentClassName={CHANGED_LIST}>
      <ul className="m-0 list-none p-0">
        {review.files.map((file) => (
          <li key={file.id}>
            <TreeFileButton
              repoId={file.repoName}
              path={many ? `${file.repoName}/${file.path}` : file.path}
              showDir={shared.has(file.path.slice(file.path.lastIndexOf('/') + 1))}
              active={active === file.id}
              onClick={() => onPick(file.id)}
              meta={<LineStats files={[file]} />}
            />
          </li>
        ))}
      </ul>
    </OverlayScrollArea>
  )
}

/** The files of a branch comparison or a commit, with their line counts; picking one brings its change into view. */
function ComparedFiles({
  repoId,
  files,
  active,
  onPick,
}: {
  repoId: string
  files: PullRequestFile[]
  active?: string
  onPick: (path: string) => void
}) {
  const shared = sharedNames(files.map((file) => file.path))
  return (
    <OverlayScrollArea className={`min-h-0 ${COLUMN_SCROLL}`} contentClassName={CHANGED_LIST}>
      <ul className="m-0 list-none p-0">
        {files.map((file) => (
          <li key={file.path}>
            <TreeFileButton
              repoId={repoId}
              path={file.path}
              showDir={shared.has(file.path.slice(file.path.lastIndexOf('/') + 1))}
              active={active === file.path}
              onClick={() => onPick(file.path)}
              meta={
                <LineStats
                  files={[{ binary: file.patch === null, addedLines: file.additions, removedLines: file.deletions }]}
                />
              }
            />
          </li>
        ))}
      </ul>
    </OverlayScrollArea>
  )
}

/** The changed lines, at the end of the Changed files heading. */
function LineTotals({ added, removed }: { added: number; removed: number }) {
  if (!added && !removed) return null
  return (
    <span
      className="flex flex-none items-center gap-1 pr-2 text-caption tabular-nums"
      role="note"
      aria-label={t('{0} lines added, {1} lines removed', { 0: added, 1: removed })}
    >
      {added > 0 && <span className="text-ok">+{formatCount(added)}</span>}
      {removed > 0 && <span className="text-bad">−{formatCount(removed)}</span>}
    </span>
  )
}

/** The files of a checkout, with the changes chosen in it. Picking one of those shows it in the Changes tab. */
function CheckoutTree({
  filter,
  taskId: viewTaskId,
  checkout,
  target,
  shown,
  onPicked,
}: {
  filter: string
  taskId: string
  checkout: PanelCheckout
  target?: ChangesTarget
  shown: ViewDescriptor | null
  onPicked: () => void
}) {
  const ws = useWorkspace()
  const { checkoutId: taskId, terminalTitle } = checkout
  const changes = useCheckoutChanges(checkout, target)
  const { binding, bindings, status, review, pinned, scope, choice, choose, shownRow } = changes
  const lines = useGitChanges(taskId, binding ? [binding] : [], true)
  const inChanges = !!target || shown?.kind === 'scm'
  // The tab comes first: opening it without naming a run would let go of the one picked in.
  const show = (patch: Partial<ChangesChoice>) => {
    if (!inChanges) ws.openView(viewTaskId, { kind: 'scm' })
    choose({ commit: null, ...patch })
    onPicked()
  }
  const turn = scope === 'turn' && review ? review : null
  // A branch comparison or a commit lists its own files: the ones the diff beside this list is of.
  const commit = scope === 'commits' ? choice.commit : null
  const comparing = scope === 'branch'
  const { base, loading } = useCompareBase({ taskId, binding, status, picked: choice.base, enabled: comparing })
  const { patch } = useGitPatch(taskId, binding, commit ? { oid: commit.oid } : comparing && base ? { base } : null)
  const compared = comparing || commit ? (patch?.files ?? null) : null
  const comparedTotals = compared && patchTotals(compared)
  // A diff an older version left open as its own tab still shows which file it is of.
  const diffTab =
    shown?.kind === 'diff' && !shown.oid && shown.repoId === binding?.repoId
      ? `${shown.staged === true ? 's' : 'u'}:${shown.path}`
      : null
  return (
    <FileTree
      filter={filter}
      taskId={taskId}
      viewTaskId={viewTaskId}
      terminalTitle={terminalTitle}
      hasRepo={bindings.length > 0 || !!turn}
      unchanged={
        turn
          ? !turn.files.length
          : comparing || commit
            ? // With no base to compare with there is nothing to list; until the files are read that is not known.
              compared
              ? !compared.length
              : comparing && !!status && !loading && !base
                ? true
                : undefined
            : status
              ? !status.entries.length
              : undefined
      }
      changedMeta={
        <>
          <span className="font-normal text-caption tabular-nums">
            {formatCount(turn ? turn.files.length : comparing || commit ? (compared?.length ?? 0) : lines.count)}
          </span>
          {(turn || comparing || commit) && (
            <span className="truncate font-normal text-caption">
              {turn ? t('Last turn') : commit ? commit.oid.slice(0, 7) : t('Branch')}
            </span>
          )}
        </>
      }
      changedTotal={
        turn ? (
          <LineTotals
            added={turn.files.reduce((sum, file) => sum + (file.addedLines ?? 0), 0)}
            removed={turn.files.reduce((sum, file) => sum + (file.removedLines ?? 0), 0)}
          />
        ) : (
          // With several repositories the picker takes this room; the Changes toolbar has the lines.
          bindings.length < 2 && (
            <LineTotals {...(comparing || commit ? (comparedTotals ?? { added: 0, removed: 0 }) : lines)} />
          )
        )
      }
      changedActions={
        bindings.length > 1 && !turn ? (
          <RepositoryPicker changes={changes} className="max-w-[45%] flex-none" />
        ) : undefined
      }
      changed={
        turn ? (
          <ReviewFiles
            taskId={taskId}
            review={turn}
            active={inChanges ? (choice.reviewFile?.id ?? pinned?.fileId) : undefined}
            onPick={(id) =>
              show({
                scope: 'turn',
                ...(target ? {} : { review: choice.review }),
                reviewFile: { id, request: crypto.randomUUID() },
              })
            }
          />
        ) : binding && (comparing || commit) ? (
          compared && (
            <ComparedFiles
              repoId={binding.repoId}
              files={compared}
              active={inChanges ? choice.comparedFile?.path : undefined}
              onPick={(path) =>
                show({ scope, commit: choice.commit, comparedFile: { path, request: crypto.randomUUID() } })
              }
            />
          )
        ) : binding && status ? (
          <UncommittedFiles
            key={binding.repoId}
            taskId={taskId}
            viewTaskId={viewTaskId}
            binding={binding}
            status={status}
            shown={inChanges ? (scope === 'uncommitted' ? (shownRow?.key ?? null) : null) : diffTab}
            onShow={(row) => show({ scope: 'uncommitted', file: { path: row.entry.path, staged: row.staged } })}
            onConflict={() => show({ scope: 'uncommitted' })}
          />
        ) : null
      }
    />
  )
}

function UncommittedFiles({
  taskId,
  viewTaskId,
  binding,
  status,
  shown,
  onShow,
  onConflict,
}: {
  taskId: string
  viewTaskId: string
  binding: RepositoryBinding
  status: GitStatus
  shown: string | null
  onShow: (row: ChangeRow) => void
  onConflict: () => void
}) {
  const reportError = useCallback(
    (message: string) => notifyError(message, `Git · ${binding.repoName}`),
    [binding.repoName],
  )
  const git = useChangedFileActions({ taskId, binding, reportError })
  return (
    <>
      {git.dialog}
      <ChangedFilesList
        taskId={taskId}
        viewTaskId={viewTaskId}
        binding={binding}
        entries={status.entries}
        shown={shown}
        busy={git.busy}
        stashBlocked={stashBlockedBy(status)}
        onShow={onShow}
        onConflict={onConflict}
        onStage={git.stage}
        onDiscard={git.discard}
        onStash={git.stash}
        reportError={reportError}
      />
    </>
  )
}

/** Cache visited tools across switching and reopening; hidden tools keep their drafts and scroll. */
function CachedTool({ active, children }: { active: boolean; children: ReactNode }) {
  const visited = useRef(active)
  if (active) visited.current = true
  if (!visited.current) return null
  return (
    <div
      className="sidebar-body flex-col flex-1 min-h-0 min-w-0 overflow-auto [&:has(.scm-panel)]:overflow-hidden [&:has(.explorer-panel)]:overflow-hidden"
      style={{ display: active ? 'flex' : 'none' }}
      inert={!active}
      aria-hidden={!active}
    >
      {children}
    </div>
  )
}

const RAIL = listRange('files')
/** What the column was before its width was automatic. */
const FORMER_RAIL_DEFAULT = 280

/**
 * The file column with a draggable inner edge. It hangs over the tab in a narrow panel, at the same place, and stays
 * mounted while hidden. The width is written straight to the element while dragging and saved on release.
 */
export function ColumnRail({
  over,
  whole = false,
  beside,
  shown,
  appear,
  onClose,
  children,
}: {
  over: boolean
  /** While it hangs over a tab with nothing to show, it takes the whole panel. */
  whole?: boolean
  /** The least it leaves the tab while it stands beside it. */
  beside: number
  shown: boolean
  /** Moves it in and out while it hangs over the tab. */
  appear?: ReturnType<typeof useAppear<HTMLDivElement>>['props']
  /** Closes it while it hangs over the tab; Escape does so too. */
  onClose?: () => void
  children: ReactNode
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [chosen, setChosen] = useListSize('tools-rail', FORMER_RAIL_DEFAULT)
  const width = chosen === null ? listCss('files') : Math.max(RAIL.min, Math.min(RAIL.max, chosen))
  // What it measures, for a screen reader on its divider.
  const [measured, setMeasured] = useState<number>(RAIL.min)
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget,
      startX = event.clientX,
      start = rail.current!.offsetWidth,
      // Beside the tab it stops where the file or diff would get less than it needs.
      most = over ? RAIL.max : Math.min(RAIL.max, rail.current!.parentElement!.clientWidth - beside)
    handle.setPointerCapture(event.pointerId)
    document.documentElement.dataset.railDragging = ''
    handle.dataset.sashActive = ''
    let next = start
    // One style write per frame, however many pointer events arrive in it.
    let frame = 0
    const move = (e: PointerEvent) => {
      next = Math.round(Math.max(RAIL.min, Math.min(most, start + startX - e.clientX)))
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (rail.current) rail.current.style.width = `${next}px`
      })
    }
    const end = () => {
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      delete document.documentElement.dataset.railDragging
      delete handle.dataset.sashActive
      // The width kept for a wider panel stays when nothing was dragged.
      if (next === start) return
      if (rail.current) rail.current.style.width = `${next}px`
      setChosen(next)
      setMeasured(next)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }
  const keyboard = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowLeft' ? 16 : event.key === 'ArrowRight' ? -16 : 0
    if (!step) return
    event.preventDefault()
    const next = Math.min(RAIL.max, Math.max(RAIL.min, rail.current!.offsetWidth + step))
    setChosen(next)
    setMeasured(next)
  }
  return (
    <div
      {...(over ? appear : {})}
      ref={(element) => {
        rail.current = element
        if (appear) appear.ref.current = element
      }}
      data-appear-edge={over ? '' : undefined}
      className={`workspace-rail isolate h-full min-w-0 flex-none flex-col bg-surface [border-left:1px_solid_var(--pane-border-color)] ${over ? `absolute inset-y-0 right-0 z-20 ${whole ? '' : 'max-w-[85%] shadow-(--shadow-float)'}` : 'relative'}`}
      style={{
        width: over && whole ? '100%' : width,
        maxWidth: over ? undefined : `calc(100% - ${beside}px)`,
        display: shown ? 'flex' : 'none',
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose?.()
      }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Resize tools panel')}
        aria-valuemin={RAIL.min}
        aria-valuemax={RAIL.max}
        aria-valuenow={measured}
        onFocus={() => setMeasured(rail.current!.offsetWidth)}
        tabIndex={0}
        onPointerDown={drag}
        onKeyDown={keyboard}
        // Back to the automatic width.
        onDoubleClick={() => setChosen(null)}
        className="pane-sash absolute inset-y-0 -left-[3px] z-10 w-[5px] cursor-col-resize outline-none touch-none"
      />
      {children}
    </div>
  )
}
