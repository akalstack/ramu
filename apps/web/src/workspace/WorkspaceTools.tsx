import { Button } from '@/components/desktop-button'
import { SearchField } from '@/components/search-field'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { ArrowLeft } from '@/icons'
import { fuzzy } from '@ramu/shared/fuzzy'
import type { ChangeReview, ViewDescriptor } from '@ramu/shared/types'
import { gitStateMark, type GitMark } from '@ramu/shared/workspace/gitMarks'
import { CHANGED_LIST, NO_CHANGES_PX, NoChanges } from '../changes/ChangedFilesList'
import { openReview, useReviews } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { LineStats } from '../git/LineStats'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t, useLanguage } from '../i18n'
import { rankTop } from '../palette/sources'
import { ExplorerPanel, NoTask } from '../sidebar/ExplorerPanel'
import { ScratchpadSection, useScratchpad } from '../sidebar/explorer/ScratchpadTree'
import { SectionFrame, StackedSections } from '@/components/stacked-sections'
import { TreeRow } from '../sidebar/explorer/TreeRow'
import { fileEntry, sharedNames } from '../sidebar/FileRow'
import { SearchPanel } from '../sidebar/SearchPanel'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'
import { deviceStorage } from '../deviceStorage'
import { BorrowedCheckout } from './BorrowedCheckout'
import { ChatProjectPicker } from './ChatProjectPicker'
import { terminalTargetTitle, useChatPanelTarget } from './panelTarget'

function usePanelTreeTarget() {
  const ws = useWorkspace()
  const taskId = ws.ui.activeTaskId
  const picker = useChatPanelTarget(taskId)
  const targetTaskId = picker.showPicker ? picker.target.contextId : taskId
  const readOnly = picker.showPicker && picker.target.kind === 'worktree' && picker.target.running
  const terminalTitle = picker.showPicker ? terminalTargetTitle(picker.target) : undefined
  return { ws, taskId, picker, targetTaskId, readOnly, terminalTitle }
}

/** The picker row and tree shared by the Files tab and the column beside an open file or change. */
function PanelPickerRow({ picker }: { picker: ReturnType<typeof useChatPanelTarget> }) {
  if (!picker.showPicker) return null
  return (
    <div className="flex-none px-2 pt-2">
      <ChatProjectPicker picker={picker} />
    </div>
  )
}

/** The column beside a file or a change: the chat's picker (if any), a filter, the changed files and all files. */
function WorkspaceTools({ tool, shown }: { tool: 'explorer' | 'scm'; shown: ViewDescriptor | null }) {
  useLanguage()
  const { ws, taskId, picker, targetTaskId, readOnly, terminalTitle } = usePanelTreeTarget()
  return (
    <aside
      className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 flex flex-col h-full min-w-0 min-h-0 overflow-hidden"
      aria-label={tool === 'scm' ? t('Changes') : t('Files')}
    >
      <PanelPickerRow picker={picker} />
      <CachedTool active>
        {taskId && targetTaskId && (
          <BorrowedCheckout owner={targetTaskId} pane={taskId} readOnly={readOnly}>
            <CheckoutTree
              key={ws.workspaceOf(targetTaskId)}
              taskId={targetTaskId}
              viewTaskId={taskId}
              readOnly={readOnly}
              terminalTitle={terminalTitle}
              tab={tool === 'scm' ? 'changes' : 'files'}
              shown={shown}
            />
          </BorrowedCheckout>
        )}
      </CachedTool>
    </aside>
  )
}

/** The Files tab: the file tree, with search in files as a mode of the same tab. */
export function ExplorerTab() {
  useLanguage()
  const { ws, taskId, picker, targetTaskId, readOnly, terminalTitle } = usePanelTreeTarget()
  const searching = ws.ui.sidebar === 'search'
  return (
    <div className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 [&_.search-title]:m-[0_0_4px] [&_.search-title]:min-h-7 flex flex-col flex-1 h-full min-w-0 min-h-0 overflow-hidden">
      <PanelPickerRow picker={picker} />
      {searching && (
        <header className="flex flex-none px-2 pt-2">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => ws.setSidebar('explorer')}>
            <ArrowLeft data-icon="inline-start" />
            {t('Files')}
          </Button>
        </header>
      )}
      <CachedTool active={!searching}>
        {taskId && targetTaskId && (
          <BorrowedCheckout owner={targetTaskId} pane={taskId} readOnly={readOnly}>
            <CheckoutTree
              key={ws.workspaceOf(targetTaskId)}
              taskId={targetTaskId}
              viewTaskId={taskId}
              readOnly={readOnly}
              terminalTitle={terminalTitle}
              tab="files"
              shown={null}
            />
          </BorrowedCheckout>
        )}
      </CachedTool>
      <CachedTool active={searching}>
        {taskId && targetTaskId ? (
          <BorrowedCheckout owner={targetTaskId} pane={taskId} readOnly={readOnly}>
            <SearchPanel key={ws.workspaceOf(targetTaskId)} taskId={targetTaskId} readOnly={readOnly} />
          </BorrowedCheckout>
        ) : (
          <NoTask />
        )}
      </CachedTool>
    </div>
  )
}

/**
 * The tree beside Files and Changes: a filter over every file, the changed files, then all files. It is the same with a
 * file or a diff open as without one.
 */
export function FileTree({
  taskId,
  viewTaskId = taskId,
  readOnly = false,
  terminalTitle,
  hasRepo = true,
  tab,
  unchanged,
  changed,
}: {
  taskId: string
  /** Where opened file tabs live (differs from `taskId` when browsing another checkout from a chat). */
  viewTaskId?: string
  readOnly?: boolean
  terminalTitle?: string
  /** False when inspecting a folder with no Git repository (e.g. a chat): omits the empty Changed files section. */
  hasRepo?: boolean
  /** Files starts with the changed files folded; each tab remembers its own folds and sizes. */
  tab: 'files' | 'changes'
  /** Whether there is nothing to list as changed; undefined while that is not read yet. */
  unchanged: boolean | undefined
  /** The Changed files section's list. */
  changed: ReactNode
}) {
  useLanguage()
  // Reading the changes again keeps the section as the last reading left it.
  const [clean, setClean] = useState(unchanged)
  if (unchanged !== undefined && unchanged !== clean) setClean(unchanged)
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [filter, setFilter] = useState('')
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
  const many = (ws.bindings[taskId] ?? []).length > 1
  const borrowed = viewTaskId !== taskId
  const matches = query ? rankTop(files ?? [], (file) => fuzzy(query, file.path)?.score ?? null, 200).items : []
  return (
    <div className="panel-tree flex flex-col flex-1 min-h-0 min-w-0">
      <div className="flex-none px-2 pt-2 pb-1">
        <SearchField
          size="sm"
          value={filter}
          onChange={setFilter}
          label={t('Filter files')}
          placeholder={t('Filter files…')}
          inputClassName="bg-transparent! hover:bg-(--row-hover)! focus:bg-fill!"
        />
      </div>
      {query ? (
        <OverlayScrollArea className="flex-1 min-h-0" contentClassName="explorer-panel px-2 pb-3">
          <ul className="m-0 list-none p-0" aria-label={t('Matching files')}>
            {matches.map((file) => (
              <li key={`${file.repoId}:${file.path}`}>
                <TreeFileButton
                  repoId={file.repoId}
                  path={file.path}
                  detail={many ? ws.binding(taskId, file.repoId)?.repoName : undefined}
                  onClick={() =>
                    ws.openView(viewTaskId, {
                      kind: 'file',
                      repoId: file.repoId,
                      path: file.path,
                      preview: true,
                      ...(borrowed ? { taskId } : {}),
                      ...(readOnly ? { readOnly: true } : {}),
                    })
                  }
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
            id={tab === 'files' ? 'tree-files' : 'tree-changes-tab'}
            formerId={tab === 'files' ? undefined : 'tree-changes'}
            sections={[
              ...(hasRepo
                ? [
                    {
                      id: 'changed',
                      size: 30,
                      folded: tab === 'files' || clean,
                      fit: clean ? NO_CHANGES_PX : undefined,
                      node: <SectionFrame label={t('Changed files')}>{changed}</SectionFrame>,
                    },
                  ]
                : []),
              {
                id: 'all',
                size: hasRepo ? 50 : 80,
                node: (
                  <SectionFrame label={t('All files')}>
                    <ExplorerPanel
                      targetTaskId={taskId}
                      viewTaskId={viewTaskId}
                      readOnly={readOnly}
                      terminalTitle={terminalTitle}
                    />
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
                          bindings={ws.bindings[taskId] ?? []}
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
  mark,
  meta,
}: {
  repoId: string
  path: string
  detail?: string
  /** The folder beside the name; off, the row reads like the Explorer's and the path is in its tooltip. */
  showDir?: boolean
  active?: boolean
  onClick: () => void
  mark?: GitMark
  meta?: ReactNode
}) {
  const slash = path.lastIndexOf('/')
  return (
    <TreeRow
      entry={fileEntry(path)}
      depth={1}
      repoId={repoId}
      isOpen={false}
      isSelected={active}
      isPicked={false}
      isDropTarget={false}
      mark={mark}
      meta={meta}
      dir={showDir ? (slash > 0 ? path.slice(0, slash) : detail) : undefined}
      handlers={{ onClick }}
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
    <OverlayScrollArea className="min-h-0" contentClassName={CHANGED_LIST}>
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

/**
 * The tree with what changed as the shown change counts it: the files of the turn shown with their line counts,
 * otherwise the checkout's uncommitted files with their state letter. Picking one opens its change.
 */
function CheckoutTree({
  taskId,
  viewTaskId = taskId,
  readOnly = false,
  terminalTitle,
  tab,
  shown,
}: {
  taskId: string
  viewTaskId?: string
  readOnly?: boolean
  terminalTitle?: string
  tab: 'files' | 'changes'
  shown: ViewDescriptor | null
}) {
  useLanguage()
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const { statuses } = useGitChanges(taskId, bindings)
  const review = shown?.kind === 'review' ? reviews.find((entry) => entry.id === shown.reviewId) : undefined
  const many = bindings.length > 1
  if (review)
    return (
      <FileTree
        taskId={taskId}
        viewTaskId={viewTaskId}
        readOnly={readOnly}
        terminalTitle={terminalTitle}
        hasRepo
        tab={tab}
        unchanged={!review.files.length}
        changed={
          <ReviewFiles
            taskId={taskId}
            review={review}
            active={shown?.kind === 'review' ? shown.fileId : undefined}
            onPick={(fileId) => openReview(ws, { id: review.id, taskId: review.taskId, fileId, beside: viewTaskId })}
          />
        }
      />
    )
  const shared = sharedNames(statuses.flatMap(({ status }) => status.entries.map((entry) => entry.path)))
  const rows = statuses.flatMap(({ repoId, status }) =>
    status.entries.map((entry) => {
      const change = entry.unstaged ?? entry.staged
      return (
        <li key={`${repoId}:${entry.path}`}>
          <TreeFileButton
            repoId={repoId}
            path={many ? `${ws.binding(taskId, repoId)?.repoName ?? ''}/${entry.path}` : entry.path}
            showDir={shared.has(entry.path.slice(entry.path.lastIndexOf('/') + 1))}
            active={shown?.kind === 'diff' && shown.repoId === repoId && shown.path === entry.path}
            onClick={() =>
              ws.openView(taskId, {
                kind: 'diff',
                repoId,
                path: entry.path,
                staged: !entry.unstaged,
                preview: true,
              })
            }
            mark={change ? gitStateMark(change) : undefined}
          />
        </li>
      )
    }),
  )
  // One repository read as changed is enough to know; that nothing changed takes all of them.
  const unchanged = rows.length ? false : statuses.length === bindings.length ? true : undefined
  return (
    <FileTree
      taskId={taskId}
      viewTaskId={viewTaskId}
      readOnly={readOnly}
      terminalTitle={terminalTitle}
      hasRepo={bindings.length > 0}
      tab={tab}
      unchanged={unchanged}
      changed={
        rows.length ? (
          <OverlayScrollArea className="min-h-0" contentClassName={CHANGED_LIST}>
            <ul className="m-0 list-none p-0">{rows}</ul>
          </OverlayScrollArea>
        ) : unchanged ? (
          <NoChanges />
        ) : null
      }
    />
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

const RAIL_WIDTH = { key: 'ramu.layout.tools-rail', min: 220, max: 480, fallback: 280 }
const savedRailWidth = () =>
  Math.min(
    RAIL_WIDTH.max,
    Math.max(RAIL_WIDTH.min, Number(deviceStorage.getItem(RAIL_WIDTH.key)) || RAIL_WIDTH.fallback),
  )

/** The panel's tree column, beside a file or a change. */
export function WorkspaceColumn({ tool, shown }: { tool: 'explorer' | 'scm'; shown: ViewDescriptor | null }) {
  return (
    <ColumnRail>
      <WorkspaceTools tool={tool} shown={shown} />
    </ColumnRail>
  )
}

/** A file column with a draggable inner edge. The width is written straight to the element while dragging and saved on release. */
export function ColumnRail({ children }: { children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(savedRailWidth)
  // Another host's window dragged the rail: this one follows.
  useEffect(
    () =>
      deviceStorage.subscribe((key) => {
        if (key === RAIL_WIDTH.key) setWidth(savedRailWidth())
      }),
    [],
  )
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget,
      startX = event.clientX,
      start = rail.current!.offsetWidth
    handle.setPointerCapture(event.pointerId)
    document.documentElement.dataset.railDragging = ''
    handle.dataset.sashActive = ''
    let next = start
    // One style write per frame, however many pointer events arrive in it.
    let frame = 0
    const move = (e: PointerEvent) => {
      next = Math.round(Math.min(RAIL_WIDTH.max, Math.max(RAIL_WIDTH.min, start + startX - e.clientX)))
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (rail.current) rail.current.style.width = `${next}px`
      })
    }
    const end = () => {
      cancelAnimationFrame(frame)
      if (rail.current) rail.current.style.width = `${next}px`
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      delete document.documentElement.dataset.railDragging
      delete handle.dataset.sashActive
      deviceStorage.setItem(RAIL_WIDTH.key, String(next))
      setWidth(next)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }
  const keyboard = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowLeft' ? 16 : event.key === 'ArrowRight' ? -16 : 0
    if (!step) return
    event.preventDefault()
    const next = Math.min(RAIL_WIDTH.max, Math.max(RAIL_WIDTH.min, width + step))
    deviceStorage.setItem(RAIL_WIDTH.key, String(next))
    setWidth(next)
  }
  return (
    <div
      ref={rail}
      className="workspace-rail relative flex-none h-full min-w-0 [border-left:1px_solid_var(--pane-border-color)]"
      style={{ width }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Resize tools panel')}
        aria-valuemin={RAIL_WIDTH.min}
        aria-valuemax={RAIL_WIDTH.max}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={drag}
        onKeyDown={keyboard}
        onDoubleClick={() => {
          deviceStorage.setItem(RAIL_WIDTH.key, String(RAIL_WIDTH.fallback))
          setWidth(RAIL_WIDTH.fallback)
        }}
        className="pane-sash absolute inset-y-0 -left-[3px] z-10 w-[5px] cursor-col-resize outline-none touch-none"
      />
      {children}
    </div>
  )
}
