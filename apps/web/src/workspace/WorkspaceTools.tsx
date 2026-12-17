import { Button } from '@/components/desktop-button'
import { SearchField } from '@/components/search-field'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { ArrowLeft, ChevronDown } from '@/icons'
import { fuzzy } from '@ramu/shared/fuzzy'
import type { ViewDescriptor } from '@ramu/shared/types'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import { openReview, useReviews } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { LineStats } from '../git/LineStats'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatLocale, t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { rankTop } from '../palette/sources'
import { ExplorerPanel } from '../sidebar/ExplorerPanel'
import { ScratchpadSection, useScratchpad } from '../sidebar/explorer/ScratchpadTree'
import { SectionFrame, StackedSections } from '@/components/stacked-sections'
import { FileRowLabel } from '../sidebar/FileRow'
import { ScmPanel } from '../sidebar/ScmPanel'
import { LETTER } from '../sidebar/scm/constants'
import { SearchPanel } from '../sidebar/SearchPanel'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'
import { openUncommitted } from './workspaceModel'
import { deviceStorage } from '../deviceStorage'

/**
 * The column beside a file or a change: one tree, a filter, the changed files and all files; beside a file it opens
 * on all files, beside a change on what changed.
 */
function WorkspaceTools({ tool, shown }: { tool: 'explorer' | 'scm'; shown: ViewDescriptor | null }) {
  useLanguage()
  const ws = useWorkspace()
  const taskId = ws.ui.activeTaskId
  return (
    <aside
      className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 flex flex-col h-full min-w-0 min-h-0 overflow-hidden"
      aria-label={tool === 'scm' ? t('Source control') : t('Explorer')}
    >
      <CachedTool active>
        {taskId && <FileTree key={taskId} taskId={taskId} changes={tool === 'scm'} shown={shown} />}
      </CachedTool>
    </aside>
  )
}

/** The Explorer tab: the file tree, with search in files as a mode of the same tab. */
export function ExplorerTab() {
  useLanguage()
  const ws = useWorkspace()
  const taskId = ws.ui.activeTaskId
  const searching = ws.ui.sidebar === 'search'
  return (
    <div className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 [&_.search-title]:m-[0_0_4px] [&_.search-title]:min-h-7 flex flex-col flex-1 h-full min-w-0 min-h-0 overflow-hidden">
      {searching && (
        <header className="flex flex-none px-2 pt-2">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => ws.setSidebar('explorer')}>
            <ArrowLeft data-icon="inline-start" />
            {t('Explorer')}
          </Button>
        </header>
      )}
      <CachedTool active={!searching}>
        {taskId && <FileTree key={taskId} taskId={taskId} changes={false} shown={null} />}
      </CachedTool>
      <CachedTool active={searching}>
        <SearchPanel key={taskId ? ws.workspaceOf(taskId) : 'empty'} />
      </CachedTool>
    </div>
  )
}

/** The Source control tab: what changed, and commit, stage and branches, as two sections of one tab. */
export function SourceControlTab() {
  useLanguage()
  const ws = useWorkspace()
  const taskId = ws.ui.activeTaskId
  if (!taskId) return null
  return (
    <div className="workspace-tools flex flex-col flex-1 h-full min-w-0 min-h-0 overflow-hidden">
      <StackedSections
        id="source-control"
        sections={[
          {
            id: 'changed',
            size: 40,
            node: (
              <SectionFrame label={t('Changed files')}>
                <ChangedFiles taskId={taskId} shown={null} />
              </SectionFrame>
            ),
          },
          {
            id: 'source-control',
            size: 60,
            node: (
              <SectionFrame label={t('Source control')}>
                <ScmPanel />
              </SectionFrame>
            ),
          },
        ]}
      />
    </div>
  )
}

/** The tree beside Files and Changes: a filter over every file, the changed files, then all files. */
function FileTree({ taskId, changes, shown }: { taskId: string; changes: boolean; shown: ViewDescriptor | null }) {
  useLanguage()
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
  // Files opens on all files and Changes on what changed; each remembers its own folds and sizes.
  const mode = changes ? 'changes' : 'files'
  const scratchpad = useScratchpad(taskId)
  const many = (ws.bindings[taskId] ?? []).length > 1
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
        />
      </div>
      {query ? (
        <OverlayScrollArea className="flex-1 min-h-0" contentClassName="px-1 pb-3">
          <ul className="m-0 list-none p-0" aria-label={t('Matching files')}>
            {matches.map((file) => (
              <li key={`${file.repoId}:${file.path}`}>
                <TreeFileButton
                  path={file.path}
                  detail={many ? ws.binding(taskId, file.repoId)?.repoName : undefined}
                  onClick={() =>
                    ws.openView(taskId, { kind: 'file', repoId: file.repoId, path: file.path, preview: true })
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
            id={`tree-${mode}`}
            sections={[
              {
                id: 'changed',
                size: 30,
                folded: !changes,
                node: (
                  <SectionFrame label={t('Changed files')}>
                    <ChangedFiles taskId={taskId} shown={shown} />
                  </SectionFrame>
                ),
              },
              {
                id: 'all',
                size: 50,
                folded: changes,
                node: (
                  <SectionFrame label={t('All files')}>
                    <ExplorerPanel />
                  </SectionFrame>
                ),
              },
              ...(scratchpad.listing
                ? [
                    {
                      id: 'scratchpad',
                      size: 20,
                      folded: true,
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
  path,
  detail,
  active = false,
  onClick,
  children,
}: {
  path: string
  detail?: string
  active?: boolean
  onClick: () => void
  children?: ReactNode
}) {
  const slash = path.lastIndexOf('/')
  return (
    <Button
      variant="tree"
      className={`w-full justify-start gap-1.5 px-2 ${active ? 'bg-accent text-foreground' : ''}`}
      title={path}
      aria-current={active || undefined}
      onClick={onClick}
    >
      <FileRowLabel
        gutter={false}
        path={path}
        name={path.slice(slash + 1)}
        dir={slash > 0 ? path.slice(0, slash) : detail}
      />
      {children}
    </Button>
  )
}

/**
 * What changed, as the shown change counts it: the files of the turn shown with their line counts, otherwise the
 * checkout's uncommitted files with their state letter. Picking one opens its change.
 */
function ChangedFiles({ taskId, shown }: { taskId: string; shown: ViewDescriptor | null }) {
  useLanguage()
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const { statuses } = useGitChanges(taskId, bindings)
  const review = shown?.kind === 'review' ? reviews.find((entry) => entry.id === shown.reviewId) : undefined
  const many = bindings.length > 1
  const rows = review
    ? review.files.map((file) => (
        <li key={file.id}>
          <TreeFileButton
            path={many ? `${file.repoName}/${file.path}` : file.path}
            active={shown?.kind === 'review' && shown.fileId === file.id}
            onClick={() => openReview(ws, { id: review.id, taskId: review.taskId, fileId: file.id })}
          >
            <span className="ml-auto flex-none">
              <LineStats files={[file]} />
            </span>
          </TreeFileButton>
        </li>
      ))
    : statuses.flatMap(({ repoId, status }) =>
        status.entries.map((entry) => {
          const change = entry.unstaged ?? entry.staged
          return (
            <li key={`${repoId}:${entry.path}`}>
              <TreeFileButton
                path={many ? `${ws.binding(taskId, repoId)?.repoName ?? ''}/${entry.path}` : entry.path}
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
              >
                <span
                  className={`ml-auto w-3.5 flex-none text-center font-mono text-caption ${change === 'deleted' ? 'text-bad' : change === 'added' || change === 'untracked' ? 'text-ok' : 'text-need'}`}
                >
                  {LETTER[change ?? '']}
                </span>
              </TreeFileButton>
            </li>
          )
        }),
      )
  return rows.length ? (
    <OverlayScrollArea className="min-h-0" contentClassName="px-1 pb-1">
      <ul className="m-0 list-none p-0">{rows}</ul>
    </OverlayScrollArea>
  ) : (
    <p className="m-0 px-3 py-1 text-caption text-muted-foreground">{t('No changes')}</p>
  )
}

/**
 * Which changes the panel shows, picked above them: the last turn's, what is uncommitted, or the branch against its
 * upstream, each with its line counts where they are known.
 */
export function ChangesScope({ taskId, shown }: { taskId: string; shown: ViewDescriptor | null }) {
  useLanguage()
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const review = latestReview(reviews, taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(taskId, bindings, true)
  const upstream = changes.statuses.find(({ status }) => status.upstream)
  const shownReview = shown?.kind === 'review' ? reviews.find((entry) => entry.id === shown.reviewId) : undefined
  const scope = shown?.kind === 'review' ? 'turn' : shown?.kind === 'git' && !shown.oid ? 'branch' : 'uncommitted'
  const sum = (files: { addedLines?: number; removedLines?: number }[]) => ({
    added: files.reduce((total, file) => total + (file.addedLines ?? 0), 0),
    removed: files.reduce((total, file) => total + (file.removedLines ?? 0), 0),
  })
  const scopes = [
    review && {
      id: 'turn',
      label: shownReview && shownReview.id !== review.id ? t('Earlier turn') : t('Last turn'),
      counts: sum((shownReview ?? review).files),
      open: () => openReview(ws, { id: review.id, taskId: review.taskId }),
    },
    {
      id: 'uncommitted',
      label: t('Uncommitted'),
      counts: { added: changes.added, removed: changes.removed },
      open: () => openUncommitted(ws, taskId, changes.statuses),
    },
    upstream && {
      id: 'branch',
      label: t('Branch'),
      counts: null,
      open: () => ws.openView(taskId, { kind: 'git', repoId: upstream.repoId, title: t('Compare with upstream') }),
    },
  ].filter((entry) => !!entry)
  const current = scopes.find((entry) => entry.id === scope) ?? scopes[0]!
  const counts = (value: { added: number; removed: number } | null) =>
    value && (value.added > 0 || value.removed > 0) ? (
      <span
        className="inline-flex gap-1 tabular-nums"
        aria-label={t('{0} lines added, {1} lines removed', { '0': value.added, '1': value.removed })}
      >
        <span className="text-ok">+{value.added.toLocaleString(formatLocale())}</span>
        <span className="text-bad">−{value.removed.toLocaleString(formatLocale())}</span>
      </span>
    ) : null
  return (
    <div className="changes-scope flex flex-none items-center gap-1 px-2 pt-1.5">
      <Menu
        label={t('Changes shown')}
        className="ghost inline-flex h-7 items-center gap-1.5 rounded-(--radius-s) border-transparent bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover"
        icon={
          <>
            {current.label}
            <ChevronDown size={13} className="text-muted-foreground" />
            {counts(current.counts)}
          </>
        }
        items={scopes.map((entry) => ({
          key: entry.id,
          selected: entry.id === scope,
          label: (
            <span className="flex w-full items-center gap-3">
              {entry.label}
              <span className="ml-auto">{counts(entry.counts)}</span>
            </span>
          ),
          onSelect: entry.open,
        }))}
      />
    </div>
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

/** The panel's tree or Source Control column, with a draggable inner edge. The width is written straight to the element while dragging and saved on release. */
export function WorkspaceColumn({ tool, shown }: { tool: 'explorer' | 'scm'; shown: ViewDescriptor | null }) {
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
      <WorkspaceTools tool={tool} shown={shown} />
    </div>
  )
}
