import type { ReactNode } from 'react'
import { ChevronDown, Minimize2, Minus, Plus } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Menu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { VIEWER_TOOL_CLASS, ViewerNavButton, ViewerToolbar } from '../chat/ViewerDialog'
import type { ImageNavigation } from '../chat/ImageCanvas'

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 5
const STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5]

/** The next zoom step above or below `scale`. */
export const stepZoom = (scale: number, direction: 1 | -1) =>
  (direction > 0 ? STEPS.find((step) => step > scale + 0.01) : STEPS.findLast((step) => step < scale - 0.01)) ??
  (direction > 0 ? MAX_ZOOM : MIN_ZOOM)

/** + and - zoom and 0 fits, unless something is being typed. Answers whether the key was one of them. */
export function zoomKey(
  event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null },
  { onStep, onFit }: { onStep: (direction: 1 | -1) => void; onFit: () => void },
): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false
  if ((event.target as Element | null)?.closest?.('input, textarea')) return false
  if (event.key === '+' || event.key === '=') onStep(1)
  else if (event.key === '-') onStep(-1)
  else if (event.key === '0') onFit()
  else return false
  return true
}

export const ToolbarDivider = () => <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />

/** The bar at the foot of a document's pages, as the image viewer's: zoom, what `children` add, and the next file. */
export function DocumentToolbar({
  scale,
  onScale,
  onFit,
  fitted,
  navigation,
  children,
}: {
  /** Null until the document is drawn. */
  scale: number | null
  onScale: (scale: number) => void
  onFit: () => void
  fitted: boolean
  navigation?: ImageNavigation
  children?: ReactNode
}) {
  useLanguage()
  const percent = scale ? `${Math.round(scale * 100)}%` : '…'
  const several = navigation && navigation.count > 1 ? navigation : null
  return (
    <ViewerToolbar label={t('Document')} className="z-4">
      {several && (
        <>
          <ViewerNavButton
            direction={-1}
            label={several.previousLabel}
            disabled={several.index <= 0}
            onClick={() => several.onStep(-1)}
          />
          <ToolbarDivider />
        </>
      )}
      {children}
      <Button
        variant="ghost"
        size="icon-sm"
        round
        className={VIEWER_TOOL_CLASS}
        aria-label={t('Zoom out (-)')}
        disabled={!scale || scale <= MIN_ZOOM}
        onClick={() => scale && onScale(stepZoom(scale, -1))}
      >
        <Minus size={15} />
      </Button>
      <Menu
        label={t('Zoom: {0}', { '0': percent })}
        disabled={!scale}
        align="start"
        className={`${VIEWER_TOOL_CLASS} h-7 min-w-[72px] justify-center gap-1 rounded-(--radius-full) px-2 text-control font-normal tabular-nums`}
        icon={
          <>
            <span>{percent}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </>
        }
        items={[
          { key: 'fit', label: t('Fit width (0)'), onSelect: onFit },
          ...[0.5, 1, 1.5, 2, 4].map((step) => ({
            key: String(step),
            label: `${step * 100}%`,
            onSelect: () => onScale(step),
          })),
        ]}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        round
        className={VIEWER_TOOL_CLASS}
        aria-label={t('Zoom in (+)')}
        disabled={!scale || scale >= MAX_ZOOM}
        onClick={() => scale && onScale(stepZoom(scale, 1))}
      >
        <Plus size={15} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        round
        className={VIEWER_TOOL_CLASS}
        aria-label={t('Fit width (0)')}
        disabled={!scale || fitted}
        onClick={onFit}
      >
        <Minimize2 size={15} />
      </Button>
      {several && (
        <>
          <ToolbarDivider />
          <ViewerNavButton
            direction={1}
            label={several.nextLabel}
            disabled={several.index >= several.count - 1}
            onClick={() => several.onStep(1)}
          />
        </>
      )}
    </ViewerToolbar>
  )
}
