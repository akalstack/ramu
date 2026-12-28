import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Button } from '@/components/desktop-button'
import { canDrag, draggedShares, HEADER_PX, sectionHeights, sectionLimits } from '@/components/stacked-layout'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ChevronDown, ChevronRight } from '@/icons'
import { deviceStorage } from '../deviceStorage'
import { t } from '../i18n'
import { useLayoutEpoch, usePanelLayout } from '../workspace/panelLayout'

const STORAGE_PREFIX = 'ramu.sections.'

export interface StackedSection {
  id: string
  /** Its share of the pane's height until the person drags a divider. */
  size: number
  /** Whether it is folded until the person folds or opens it; only what they do is remembered. */
  folded?: boolean
  /** Has nothing to list: only the heading's line, whatever was folded, with no divider below it. */
  quiet?: boolean
  /** Rests on the pane's bottom edge even when every section is folded. */
  bottom?: boolean
  /** Draws a `SectionFrame`, which gives the heading and the room below it. */
  node: ReactNode
}

const SectionContext = createContext({ folded: false, toggle: () => {} })

function readFolded(id: string, formerId = id): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(
      deviceStorage.getItem(STORAGE_PREFIX + id) ?? deviceStorage.getItem(STORAGE_PREFIX + formerId) ?? '{}',
    )
    return value && typeof value === 'object' ? (value as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/**
 * Sections stacked in a pane the way VS Code stacks its own: each has a heading that folds and unfolds it, and a
 * horizontal divider between open sections that drags to resize them, moves by keyboard (arrow keys) and resets on a
 * double click. A folded section is only its heading and the open ones share the rest, so nothing is left empty below
 * a folded one. Sizes and what is folded are remembered per pane, on this device, and every pane drawn with the same
 * `id` follows them: the tree stays mounted out of sight in one tab while another shows it beside a file.
 */
export function StackedSections({
  id,
  formerId = id,
  sections,
}: {
  id: string
  /** The id an older version saved this pane's sizes and folds under, read until `id` has its own. */
  formerId?: string
  sections: StackedSection[]
}) {
  const ids = sections.map((section) => section.id)
  const total = sections.reduce((sum, section) => sum + section.size, 0)
  const initial = () => Object.fromEntries(sections.map((section) => [section.id, (section.size / total) * 100]))
  const former = usePanelLayout(`stack-${formerId}`, ids, initial)
  const layout = usePanelLayout(`stack-${id}`, ids, () => former.defaultLayout)
  const epoch = useLayoutEpoch()
  // The panels find their group by its id, so two panes of one `id` must not share it.
  const groupId = useId()
  const [, reread] = useReducer((count: number) => count + 1, 0)
  useEffect(
    () =>
      deviceStorage.subscribe((key) => {
        if (key === STORAGE_PREFIX + id || key.includes(`:stack-${id}:`)) reread()
      }),
    [id],
  )
  const saved = readFolded(id, formerId)
  const setFolded = (section: string, folded: boolean) =>
    deviceStorage.setItem(STORAGE_PREFIX + id, JSON.stringify({ ...readFolded(id, formerId), [section]: folded }))
  const defaults = initial()
  const stack = sections.map((section) => {
    const share = layout.defaultLayout[section.id]
    return {
      id: section.id,
      folded: section.quiet || (saved[section.id] ?? section.folded ?? false),
      share: share && share > 0 ? share : defaults[section.id]!,
      bottom: section.bottom,
    }
  })
  const limits = sectionLimits(stack)
  const save = (shares: Record<string, number>) => layout.onLayoutChanged(shares, { isUserInteraction: true })

  const group = useRef<HTMLDivElement>(null)
  const { groupRef } = layout
  const stackKey = JSON.stringify(stack)
  // The panels only know limits and proportions, so the heights are set whenever a section or the pane changes. An
  // observer reports once as it starts, after the panels took their new limits and before anything is painted.
  useLayoutEffect(() => {
    const element = group.current
    if (!element) return
    const current = JSON.parse(stackKey) as typeof stack
    const observer = new ResizeObserver(() => {
      // The dividers between the sections are 1px each.
      const room = element.clientHeight - (current.length - 1)
      if (room <= 0) return
      const heights = sectionHeights(current, room)
      groupRef.current?.setLayout(
        Object.fromEntries(current.map((section, index) => [section.id, (heights[index]! / room) * 100])),
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [stackKey, epoch, groupRef])

  return (
    <ResizablePanelGroup
      key={epoch}
      orientation="vertical"
      id={groupId}
      elementRef={group}
      groupRef={groupRef}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={(sizes, meta) => {
        if (meta.isUserInteraction) save(draggedShares(stack, sizes))
      }}
      className="flex-1 min-h-0"
    >
      {sections.map((section, index) => (
        <StackedPanel
          key={section.id}
          section={section}
          folded={stack[index]!.folded}
          limits={limits[index]!}
          setFolded={(folded) => setFolded(section.id, folded)}
          divider={
            index > 0
              ? {
                  disabled: !canDrag(stack, index),
                  hidden: sections[index - 1]!.quiet,
                  onReset: () => save(initial()),
                }
              : undefined
          }
        />
      ))}
    </ResizablePanelGroup>
  )
}

function StackedPanel({
  section,
  folded,
  limits,
  setFolded,
  divider,
}: {
  section: StackedSection
  folded: boolean
  limits: { min: number; max: number | '100%' }
  setFolded: (folded: boolean) => void
  divider?: { disabled: boolean; hidden?: boolean; onReset: () => void }
}) {
  const toggle = useCallback(() => setFolded(!folded), [folded, setFolded])
  return (
    <>
      {divider && (
        <ResizableHandle
          disabled={divider.disabled}
          className={divider.hidden ? 'opacity-0' : undefined}
          aria-label={t('Resize sections')}
          onDoubleClick={divider.onReset}
        />
      )}
      <ResizablePanel id={section.id} minSize={limits.min} maxSize={limits.max}>
        <SectionContext.Provider value={{ folded, toggle }}>{section.node}</SectionContext.Provider>
      </ResizablePanel>
    </>
  )
}

/** A `quiet` section: one muted line where its heading would be. */
export function SectionLine({ label, actions, children }: { label: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section
      className="flex items-center gap-0.5 px-2 text-control text-muted-foreground"
      style={{ height: HEADER_PX }}
      aria-label={label}
    >
      <p className="m-0 min-w-0 flex-1 truncate px-2">{children}</p>
      {actions}
    </section>
  )
}

/** A stacked section's heading and the room below it, which scrolls on its own. Used inside `StackedSections`. */
export function SectionFrame({
  label,
  icon,
  meta,
  actions,
  hoverActions,
  title,
  onContextMenu,
  children,
}: {
  label: string
  icon?: ReactNode
  /** Counts or sizes beside the label. */
  meta?: ReactNode
  /** Buttons at the heading's end that stay while it is folded. */
  actions?: ReactNode
  /** Buttons that show while the open section is pointed at or has the keyboard. */
  hoverActions?: ReactNode
  title?: string
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void
  children: ReactNode
}) {
  const { folded, toggle } = useContext(SectionContext)
  return (
    <section className="group/section flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label={label}>
      <div className="flex flex-none items-center px-2" style={{ height: HEADER_PX }}>
        <div className="row-fill flex min-w-0 flex-1 items-center gap-0.5 rounded-(--radius-row)">
          <Button
            variant="ghost"
            size="sm"
            // The arrow and label stand in the columns of the rows' arrows and icons.
            className="row-main min-w-0 flex-1 justify-start gap-1.5 px-2 font-medium text-muted-foreground hover:text-foreground"
            aria-expanded={!folded}
            title={title}
            onClick={toggle}
            onContextMenu={onContextMenu}
          >
            {folded ? <ChevronRight className="size-3!" /> : <ChevronDown className="size-3!" />}
            {icon}
            <span className="truncate">{label}</span>
            {meta}
          </Button>
          {actions}
          {!folded && hoverActions && (
            <div className="flex flex-none items-center opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 [@media(hover:none)]:opacity-100">
              {hoverActions}
            </div>
          )}
        </div>
      </div>
      {!folded && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>}
    </section>
  )
}
