import { Button } from '@/components/desktop-button'
import { Files, GitBranch, History, Search, X } from '@/icons'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { formatKeys } from '../commands'
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { t, useLanguage } from '../i18n'
import { ExplorerPanel } from '../sidebar/ExplorerPanel'
import { ScmPanel } from '../sidebar/ScmPanel'
import { SearchPanel } from '../sidebar/SearchPanel'
import { useWorkspace } from './workspace'
import { deviceStorage } from '../deviceStorage'
import { ChatChanges } from '../ramu/ChatChanges'
import { ToolTarget, useToolTaskId } from './toolTarget'

/** `changes` is Ramu's chat's own: what it did in the Ramu folder, which has no Git to show it. */
export type WorkspaceTool = 'explorer' | 'search' | 'scm' | 'changes'

export const workspaceToolOf = (sidebar: string): WorkspaceTool | null =>
  sidebar === 'explorer' || sidebar === 'search' || sidebar === 'scm' ? sidebar : null

const TOOLS = [
  { id: 'explorer', label: 'Explorer', keys: 'mod+shift+e', Icon: Files },
  { id: 'search', label: 'Search', keys: 'mod+shift+f', Icon: Search },
  { id: 'scm', label: 'Source Control', keys: 'ctrl+shift+g', Icon: GitBranch },
  { id: 'changes', label: 'Changes', keys: null, Icon: History },
] as const

/**
 * Explorer, Search and Source Control share one rail inside the right pane. The top bar or the rail's own icon switch
 * picks the tool, and the rail's close button hides only the rail. Ramu's chat has Changes instead of Source Control,
 * since its folder has no Git.
 */
export function WorkspaceTools({ tool }: { tool: WorkspaceTool }) {
  useLanguage()
  const ws = useWorkspace()
  const target = useContext(ToolTarget)
  const taskId = useToolTaskId()
  const current = TOOLS.find((entry) => entry.id === tool)!
  const choices = TOOLS.filter((entry) => (target ? entry.id !== 'scm' : entry.id !== 'changes'))
  return (
    <aside
      className="workspace-tools [&_.sidebar-body]:flex-1 [&_.sidebar-body]:min-h-0 [&_.explorer-title]:m-[0_0_4px] [&_.explorer-title]:min-h-7 [&_.search-title]:m-[0_0_4px] [&_.search-title]:min-h-7 flex flex-col h-full min-w-0 min-h-0 overflow-hidden"
      aria-label={t(TOOLS.find((entry) => entry.id === tool)!.label)}
    >
      <header className="flex flex-none items-center gap-2 min-h-[40px] pl-3 pr-1.5 py-1.5 text-control font-semibold text-muted-foreground">
        <span className="min-w-0 truncate text-left">{t(current.label)}</span>
        {current.keys && (
          <span className="flex-none text-micro font-normal text-(--text-3)">{formatKeys(current.keys)}</span>
        )}
        <span className="flex-1" />
        <SegmentedControl
          aria-label={t('Tools')}
          value={[tool]}
          onValueChange={(value) => {
            const next = choices.find((entry) => value.includes(entry.id) && entry.id !== tool)
            if (!next) return
            if (target) target.pick(next.id)
            else ws.setSidebar(next.id as 'explorer' | 'search' | 'scm')
          }}
        >
          {choices.map(({ id, label, keys, Icon }) => (
            <SegmentedItem
              key={id}
              value={id}
              aria-label={t(label)}
              title={keys ? `${t(label)} (${formatKeys(keys)})` : t(label)}
              className="w-7 px-0"
            >
              <Icon size={14} />
            </SegmentedItem>
          ))}
        </SegmentedControl>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center"
          aria-label={t('Hide {0}', { '0': t(TOOLS.find((entry) => entry.id === tool)!.label) })}
          title={t('Hide {0}', { '0': t(TOOLS.find((entry) => entry.id === tool)!.label) })}
          onClick={() => (target ? target.close() : ws.setSidebar('projects'))}
        >
          <X data-icon="inline-start" />
        </Button>
      </header>
      <CachedTool active={tool === 'explorer'}>
        <ExplorerPanel />
      </CachedTool>
      <CachedTool active={tool === 'scm'}>
        <ScmPanel />
      </CachedTool>
      <CachedTool active={tool === 'search'}>
        <SearchPanel key={taskId ? ws.workspaceOf(taskId) : 'empty'} />
      </CachedTool>
      {target && (
        <CachedTool active={tool === 'changes'}>
          <ChatChanges taskId={target.taskId} />
        </CachedTool>
      )}
    </aside>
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

/** The tools rail beside the whole task stack, full height, with a draggable inner edge. The width is written straight to the element while dragging and saved on release. */
export function WorkspaceRail({ tool }: { tool: WorkspaceTool }) {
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
      <WorkspaceTools tool={tool} />
    </div>
  )
}
