import { Button } from '@/components/desktop-button'
import { ArrowLeft, Search } from '@/icons'
import type { ViewDescriptor } from '@ramu/shared/types'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import { openReview, useReviews } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { formatKeys } from '../commands'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t, useLanguage } from '../i18n'
import { ExplorerPanel } from '../sidebar/ExplorerPanel'
import { ScmPanel } from '../sidebar/ScmPanel'
import { SearchPanel } from '../sidebar/SearchPanel'
import { useWorkspace } from './workspace'
import { openUncommitted, type WorkspaceTool } from './workspaceModel'
import { deviceStorage } from '../deviceStorage'

/**
 * The column beside the panel's content: the file tree with search, or Source Control. The panel's Files and Changes
 * tabs pick which, through the same saved `sidebar` value the separate column used.
 */
function WorkspaceTools({ tool, shown }: { tool: WorkspaceTool; shown: ViewDescriptor | null }) {
  useLanguage()
  const ws = useWorkspace()
  const taskId = ws.ui.activeTaskId
  return (
    <aside
      className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 [&_.search-title]:m-[0_0_4px] [&_.search-title]:min-h-7 flex flex-col h-full min-w-0 min-h-0 overflow-hidden"
      aria-label={tool === 'scm' ? t('Changes') : t('Files')}
    >
      {tool === 'explorer' && (
        <header className="flex flex-none px-2 pt-2 pb-1">
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-start gap-1.5 text-muted-foreground"
            onClick={() => ws.setSidebar('search')}
          >
            <Search data-icon="inline-start" />
            <span className="min-w-0 truncate">{t('Search in files')}</span>
            <span className="ml-auto flex-none text-micro text-(--text-3)">{formatKeys('mod+shift+f')}</span>
          </Button>
        </header>
      )}
      {tool === 'search' && (
        <header className="flex flex-none px-2 pt-2">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => ws.setSidebar('explorer')}>
            <ArrowLeft data-icon="inline-start" />
            {t('Files')}
          </Button>
        </header>
      )}
      {tool === 'scm' && taskId && <ChangesScope key={taskId} taskId={taskId} shown={shown} />}
      <CachedTool active={tool === 'explorer'}>
        <ExplorerPanel />
      </CachedTool>
      <CachedTool active={tool === 'scm'}>
        <ScmPanel />
      </CachedTool>
      <CachedTool active={tool === 'search'}>
        <SearchPanel key={taskId ? ws.workspaceOf(taskId) : 'empty'} />
      </CachedTool>
    </aside>
  )
}

/** Which changes the panel shows: what is uncommitted, what this thread's agent changed, or the branch. */
function ChangesScope({ taskId, shown }: { taskId: string; shown: ViewDescriptor | null }) {
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const review = latestReview(reviews, taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const { statuses } = useGitChanges(taskId, bindings)
  const upstream = statuses.find(({ status }) => status.upstream)
  const scope = shown?.kind === 'review' ? 'thread' : shown?.kind === 'git' && !shown.oid ? 'branch' : 'uncommitted'
  if (!review && !upstream) return null
  const scopes = [
    { id: 'uncommitted', label: t('Uncommitted'), open: () => openUncommitted(ws, taskId, statuses) },
    review && {
      id: 'thread',
      label: t('This thread'),
      open: () => openReview(ws, { id: review.id, taskId: review.taskId }),
    },
    upstream && {
      id: 'branch',
      label: t('Branch'),
      open: () => ws.openView(taskId, { kind: 'git', repoId: upstream.repoId, title: t('Compare with upstream') }),
    },
  ].filter((entry) => !!entry)
  return (
    <div role="group" aria-label={t('Changes shown')} className="flex flex-none gap-1 px-2 pt-2 pb-1">
      {scopes.map((entry) => (
        <Button
          key={entry.id}
          variant={scope === entry.id ? 'secondary' : 'ghost'}
          size="sm"
          className="min-w-0 flex-1"
          aria-pressed={scope === entry.id}
          onClick={entry.open}
        >
          <span className="truncate">{entry.label}</span>
        </Button>
      ))}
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
export function WorkspaceColumn({ tool, shown }: { tool: WorkspaceTool; shown: ViewDescriptor | null }) {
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
