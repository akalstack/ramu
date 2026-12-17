import { createContext, useCallback, useContext, useState, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ChevronDown, ChevronRight } from '@/icons'
import { deviceStorage } from '../deviceStorage'
import { t } from '../i18n'
import { useLayoutEpoch, usePanelLayout } from '../workspace/panelLayout'

/** A folded section is just its heading. */
const HEADER_PX = 32
/** The least an open section keeps, so dragging a divider never squeezes one to nothing. */
const MIN_PX = 88
const STORAGE_PREFIX = 'ramu.sections.'

export interface StackedSection {
  id: string
  /** Its share of the pane's height until the person drags a divider. */
  size: number
  /** Whether it starts folded; what the person folds is remembered after that. */
  folded?: boolean
  /** Draws a `SectionFrame`, which gives the heading and the room below it. */
  node: ReactNode
}

const SectionContext = createContext({ folded: false, toggle: () => {} })

function readFolded(id: string): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(deviceStorage.getItem(STORAGE_PREFIX + id) ?? '{}')
    return value && typeof value === 'object' ? (value as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/**
 * Sections stacked in a pane the way Source Control stacks its own: each has a heading that folds and unfolds it, and
 * a horizontal divider between open sections that drags to resize them, moves by keyboard (arrow keys) and resets on
 * a double click. Sizes and what is folded are remembered per pane, on this device.
 */
export function StackedSections({ id, sections }: { id: string; sections: StackedSection[] }) {
  const ids = sections.map((section) => section.id)
  const total = sections.reduce((sum, section) => sum + section.size, 0)
  const initial = () => Object.fromEntries(sections.map((section) => [section.id, (section.size / total) * 100]))
  const layout = usePanelLayout(`stack-${id}`, ids, initial)
  const epoch = useLayoutEpoch()
  const [saved, setSaved] = useState(() => readFolded(id))
  const foldedOf = (section: StackedSection) => saved[section.id] ?? section.folded ?? false
  const setFolded = useCallback(
    (section: string, folded: boolean) =>
      setSaved((current) => {
        if (current[section] === folded) return current
        const next = { ...current, [section]: folded }
        deviceStorage.setItem(STORAGE_PREFIX + id, JSON.stringify(next))
        return next
      }),
    [id],
  )
  const reset = () => {
    const sizes = initial()
    layout.groupRef.current?.setLayout(sizes)
    layout.onLayoutChanged(sizes, { isUserInteraction: true })
  }
  return (
    <ResizablePanelGroup
      key={epoch}
      orientation="vertical"
      id={`stack-${id}`}
      groupRef={layout.groupRef}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      className="flex-1 min-h-0"
    >
      {sections.map((section, index) => (
        <StackedPanel
          key={section.id}
          section={section}
          folded={foldedOf(section)}
          setFolded={(folded) => setFolded(section.id, folded)}
          divider={
            index > 0 ? { disabled: foldedOf(section) || foldedOf(sections[index - 1]!), onReset: reset } : undefined
          }
        />
      ))}
    </ResizablePanelGroup>
  )
}

function StackedPanel({
  section,
  folded,
  setFolded,
  divider,
}: {
  section: StackedSection
  folded: boolean
  setFolded: (folded: boolean) => void
  divider?: { disabled: boolean; onReset: () => void }
}) {
  const toggle = useCallback(() => setFolded(!folded), [folded, setFolded])
  return (
    <>
      {divider && (
        <ResizableHandle
          disabled={divider.disabled}
          aria-label={t('Resize sections')}
          onDoubleClick={divider.onReset}
        />
      )}
      {/* Folded, the panel's height is fixed to its heading; unfolded it takes what the divider gave it, at least MIN_PX. */}
      <ResizablePanel id={section.id} minSize={folded ? HEADER_PX : MIN_PX} maxSize={folded ? HEADER_PX : '100%'}>
        <SectionContext.Provider value={{ folded, toggle }}>{section.node}</SectionContext.Provider>
      </ResizablePanel>
    </>
  )
}

/** A stacked section's heading and the room below it, which scrolls on its own. Used inside `StackedSections`. */
export function SectionFrame({
  label,
  icon,
  meta,
  actions,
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
  title?: string
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void
  children: ReactNode
}) {
  const { folded, toggle } = useContext(SectionContext)
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label={label}>
      <div className="flex flex-none items-center gap-0.5 px-1" style={{ height: HEADER_PX }}>
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 flex-1 justify-start gap-1.5 px-1.5 font-medium text-muted-foreground hover:text-foreground aria-expanded:bg-transparent"
          aria-expanded={!folded}
          title={title}
          onClick={toggle}
          onContextMenu={onContextMenu}
        >
          {folded ? <ChevronRight data-icon="inline-start" /> : <ChevronDown data-icon="inline-start" />}
          {icon}
          <span className="truncate">{label}</span>
          {meta}
        </Button>
        {actions}
      </div>
      {!folded && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>}
    </section>
  )
}
