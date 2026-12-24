import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Minimize2, Minus, Plus, RotateCw } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Menu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { VIEWER_TOOL_CLASS, ViewerDivider, ViewerPager, ViewerToolbar } from './ViewerDialog'
import {
  fitView,
  keepInFrame,
  MAX_SCALE,
  MIN_SCALE,
  stepScale,
  zoomTo,
  type ImageView,
  type Insets,
  type Size,
} from './imageView'

/** Scaled up this far, a picture is being looked at by its pixels, so they are drawn sharp. */
const PIXELS_FROM = 4
const PAN_STEP = 60
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * How far the chrome drawn over the canvas reaches in from each of its edges: its own zoom bar, and anything its viewer
 * lays over it marked `data-image-chrome`, such as the arrows to the next picture. Each piece counts against the edge it
 * takes the least room to clear.
 */
function chromeInsets(canvas: HTMLElement): Insets {
  const box = canvas.getBoundingClientRect()
  // A dialog that opens by growing scales everything in it for a moment; the insets are in the canvas's own pixels.
  const zoom = box.width / canvas.offsetWidth || 1
  const insets = { ...NO_INSETS }
  for (const piece of (canvas.parentElement ?? canvas).querySelectorAll<HTMLElement>('[data-image-chrome]')) {
    const r = piece.getBoundingClientRect()
    if (
      !r.width ||
      !r.height ||
      r.right <= box.left ||
      r.left >= box.right ||
      r.bottom <= box.top ||
      r.top >= box.bottom
    )
      continue
    const reach = {
      top: r.bottom - box.top,
      right: box.right - r.left,
      bottom: box.bottom - r.top,
      left: r.right - box.left,
    }
    const edge = (Object.keys(reach) as (keyof Insets)[]).reduce((a, b) => (reach[b] < reach[a] ? b : a))
    insets[edge] = Math.max(insets[edge], Math.ceil(reach[edge] / zoom))
  }
  return insets
}

export interface ImageNavigation {
  index: number
  count: number
  previousLabel: string
  nextLabel: string
  onStep: (direction: 1 | -1) => void
}

/**
 * A picture on a canvas that moves as in Figma: scrolling or dragging pans, a pinch or ⌘/Ctrl and scroll zooms where
 * the pointer is, and the bar at the bottom holds the zoom (and previous/next arrows when there are multiple items).
 * It opens fitted and stays so as its frame changes size until it is moved or zoomed, and each new `src` opens fitted.
 */
export function ImageCanvas({
  src,
  alt,
  onSize,
  onError,
  navigation,
  notice,
  arrowsNeedFocus = false,
}: {
  /** Null while there is no picture to draw: it is still being read, or `notice` says why it cannot be shown. */
  src: string | null
  alt: string
  onSize?: (size: Size) => void
  onError?: () => void
  /** Previous/next controls shown at the start of the bottom toolbar and wired to the arrow keys while fitted. */
  navigation?: ImageNavigation
  /** Drawn in the picture's place, over the frame. */
  notice?: ReactNode
  /** In a tab, where other things hold the keyboard too: the arrow keys work only while the focus is in here. */
  arrowsNeedFocus?: boolean
}) {
  useLanguage()
  const canvasRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [frame, setFrame] = useState<Size>({ width: 0, height: 0 })
  const [insets, setInsets] = useState<Insets>(NO_INSETS)
  const [natural, setNatural] = useState<Size | null>(null)
  const [rotation, setRotation] = useState(0)
  // Null while fitted, which follows the frame.
  const [moved, setMoved] = useState<ImageView | null>(null)
  const [dragging, setDragging] = useState(false)
  const [drawn, setDrawn] = useState(src)
  if (drawn !== src) {
    setDrawn(src)
    setNatural(null)
    setRotation(0)
    setMoved(null)
    setDragging(false)
  }
  const turned = rotation % 180 !== 0
  const image = natural && (turned ? { width: natural.height, height: natural.width } : natural)
  const fitted = image && frame.width ? fitView(image, frame, insets) : null
  const view = moved && image ? keepInFrame(moved, image, frame, insets) : fitted

  // The frame and the chrome over it are measured again whenever either changes size, as the window does.
  useEffect(() => {
    const canvas = canvasRef.current
    const element = frameRef.current
    if (!canvas || !element) return
    const measure = () => {
      setFrame((current) =>
        current.width === element.clientWidth && current.height === element.clientHeight
          ? current
          : { width: element.clientWidth, height: element.clientHeight },
      )
      const next = chromeInsets(canvas)
      setInsets((current) =>
        (Object.keys(next) as (keyof Insets)[]).every((edge) => current[edge] === next[edge]) ? current : next,
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const piece of (canvas.parentElement ?? canvas).querySelectorAll('[data-image-chrome]'))
      observer.observe(piece)
    return () => observer.disconnect()
  }, [])

  const change = (next: (view: ImageView) => ImageView) =>
    setMoved((current) => {
      const from = current ?? fitted
      return from && image ? keepInFrame(next(from), image, frame, insets) : current
    })
  const zoom = (scale: (current: number) => number, at?: { x: number; y: number }) =>
    change((current) => zoomTo(current, scale(current.scale), at))
  const fit = () => setMoved(null)
  /** A pointer's place from the middle of the frame, where the view is measured from. */
  const placeOf = (event: { clientX: number; clientY: number }) => {
    const box = frameRef.current!.getBoundingClientRect()
    return { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 }
  }

  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? frame.height : 1
    // A trackpad pinch arrives as a wheel with Ctrl held, in much smaller steps than a mouse wheel.
    if (event.ctrlKey || event.metaKey) {
      const delta = Math.max(-60, Math.min(60, event.deltaY * unit))
      zoom((scale) => scale * Math.exp(-delta * 0.01), placeOf(event))
    } else
      change((current) => ({
        ...current,
        // Shift turns a mouse's one wheel sideways, where the system has not already.
        x: current.x - (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit,
        y: current.y - (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit,
      }))
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.target instanceof Element && event.target.closest('input, textarea, [role="menu"], [aria-haspopup]'))
      return
    const pan = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]
    if (pan && arrowsNeedFocus && !canvasRef.current?.contains(event.target as Node)) return
    // Shift+1 and Shift+0 are Figma's, by key rather than character, since layouts differ in what Shift types.
    if (event.shiftKey && event.code === 'Digit1') fit()
    else if (event.shiftKey && event.code === 'Digit0') zoom(() => 1)
    else if (event.key === '0') fit()
    else if (event.key === '1') zoom(() => 1)
    else if (event.key === '+' || event.key === '=') zoom((scale) => stepScale(scale, 1))
    else if (event.key === '-') zoom((scale) => stepScale(scale, -1))
    else if (pan && !moved && pan[0]) {
      if (!navigation || navigation.count <= 1) return
      navigation.onStep(event.key === 'ArrowRight' ? 1 : -1)
    } else if (pan && moved)
      change((current) => ({ ...current, x: current.x + pan[0]! * PAN_STEP, y: current.y + pan[1]! * PAN_STEP }))
    else return
    event.preventDefault()
  }
  // Wheel needs a listener that can stop the page from scrolling; both read the current view on each event. Keys are
  // taken as they go down: the viewer's dialog stops arrow keys from bubbling past it, so the window never hears them.
  const latest = useRef({ onWheel, onKey })
  latest.current = { onWheel, onKey }
  useEffect(() => {
    const element = frameRef.current
    const wheel = (event: WheelEvent) => latest.current.onWheel(event)
    const key = (event: KeyboardEvent) => latest.current.onKey(event)
    element?.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key, true)
    return () => {
      element?.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key, true)
    }
  }, [])

  const percent = view ? `${Math.round(view.scale * 100)}%` : '…'
  return (
    <div ref={canvasRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-surface">
      <div
        ref={frameRef}
        role="region"
        tabIndex={0}
        aria-label={t(
          'Image. Scroll or drag to move, pinch or hold Command or Control and scroll to zoom, 0 to fit, 1 for actual size.',
        )}
        className={`absolute inset-0 touch-none overflow-hidden outline-none focus-visible:[box-shadow:inset_0_0_0_2px_var(--line-2)] ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onDoubleClick={(event) => (moved ? fit() : zoom(() => 1, placeOf(event)))}
        onPointerDown={(event) => {
          if (event.button !== 0 && event.button !== 1) return
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          setDragging(true)
        }}
        onPointerMove={(event) => {
          if (!dragging || (!event.movementX && !event.movementY)) return
          change((current) => ({ ...current, x: current.x + event.movementX, y: current.y + event.movementY }))
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        {src && (
          <img
            key={src}
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(event) => {
              // A vector picture may have no size of its own.
              const size = {
                width: event.currentTarget.naturalWidth || 1024,
                height: event.currentTarget.naturalHeight || 1024,
              }
              setNatural(size)
              onSize?.(size)
            }}
            onError={onError}
            className="absolute top-1/2 left-1/2 max-w-none select-none [background:repeating-conic-gradient(var(--fill)_0_25%,transparent_0_50%)_0_0/16px_16px]"
            style={
              view && natural
                ? {
                    width: natural.width * view.scale,
                    height: natural.height * view.scale,
                    transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${rotation}deg)`,
                    imageRendering: view.scale >= PIXELS_FROM ? 'pixelated' : undefined,
                  }
                : { visibility: 'hidden' }
            }
          />
        )}
      </div>
      {notice && <div className="absolute inset-0 flex flex-col overflow-auto">{notice}</div>}
      <ViewerToolbar label={t('Zoom')}>
        {navigation && navigation.count > 1 && (
          <>
            <ViewerPager
              position
              navigation={{
                ...navigation,
                // An arrow that reaches its end is disabled and would drop the focus, and the arrow keys with it.
                onStep: (direction) => {
                  frameRef.current?.focus({ preventScroll: true })
                  navigation.onStep(direction)
                },
              }}
            />
            <ViewerDivider />
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          round
          className={VIEWER_TOOL_CLASS}
          aria-label={t('Zoom out (-)')}
          title={t('Zoom out (-)')}
          disabled={!view || view.scale <= MIN_SCALE}
          onClick={() => zoom((scale) => stepScale(scale, -1))}
        >
          <Minus size={15} />
        </Button>
        <Menu
          label={t('Zoom: {0}', { '0': percent })}
          disabled={!view}
          align="start"
          className={`${VIEWER_TOOL_CLASS} h-7 w-16 justify-center gap-1 rounded-(--radius-full) px-0 text-control font-normal tabular-nums`}
          icon={
            <>
              <span>{percent}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </>
          }
          items={[
            { key: 'fit', label: t('Fit image (0)'), onSelect: fit },
            ...[0.5, 1, 2, 4].map((scale) => ({
              key: String(scale),
              label: scale === 1 ? t('Actual size (1)') : `${scale * 100}%`,
              onSelect: () => zoom(() => scale),
            })),
          ]}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          round
          className={VIEWER_TOOL_CLASS}
          aria-label={t('Zoom in (+)')}
          title={t('Zoom in (+)')}
          disabled={!view || view.scale >= MAX_SCALE}
          onClick={() => zoom((scale) => stepScale(scale, 1))}
        >
          <Plus size={15} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          round
          className={VIEWER_TOOL_CLASS}
          aria-label={t('Fit image (0)')}
          title={t('Fit image (0)')}
          disabled={!moved}
          onClick={fit}
        >
          <Minimize2 size={15} />
        </Button>
        <ViewerDivider />
        <Button
          variant="ghost"
          size="icon-sm"
          round
          className={VIEWER_TOOL_CLASS}
          aria-label={t('Rotate clockwise')}
          disabled={!view}
          onClick={() => {
            setRotation((current) => (current + 90) % 360)
            fit()
          }}
        >
          <RotateCw size={15} />
        </Button>
      </ViewerToolbar>
    </div>
  )
}
