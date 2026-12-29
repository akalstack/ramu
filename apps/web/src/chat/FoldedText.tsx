import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { ReferenceText } from './ChatReferences'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { UNFOLD_EVENT } from './unfold'
import { t as translate, useLanguage } from '../i18n'

/** Up to this many hidden lines show instead: the control under them would take as much room. */
const SPARE_LINES = 1.5

/**
 * Whether words are worth folding: not while what would hide is about the height of Show more. `height` is all of them.
 */
export const worthFolding = (height: number, lineHeight: number, lines: number) =>
  height > (lines + SPARE_LINES) * lineHeight + 1

/** The control under folded words: it opens and closes them in place. */
export function ShowMore({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="-ml-2 gap-1 self-start font-normal text-muted-foreground"
      aria-expanded={open}
      onClick={onToggle}
    >
      {open ? translate('Show less') : translate('Show more')}
      <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
    </Button>
  )
}

/**
 * `children`, folded to their first lines when long, with Show more under them. All of it stays on the page, so finding
 * words or a quote inside opens it; it opens only when asked, so nothing moves on its own.
 */
export function Folded({
  text,
  lines,
  memoryKey,
  children,
}: {
  /** The words `children` draw. */
  text: string
  /** How many lines stay in view; left out, only a long message folds, by the phone's rule. */
  lines?: 4
  /** Names it in the conversation, so it stays as the person left it. */
  memoryKey?: string
  children: ReactNode
}) {
  useLanguage()
  const long = lines !== undefined || messagePreview(text) !== null
  const [open, setOpen] = useRememberedOpen(memoryKey)
  // Not known until measured; folded until then, so a long message never shows whole for a moment.
  const [hides, setHides] = useState<boolean | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // Measured while folded, before paint, so words that fit show whole with no control under them, and again as the pane
  // changes width.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !long || open) return
    const measure = () => {
      const style = getComputedStyle(el)
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5
      setHides(worthFolding(el.scrollHeight, lineHeight, lines ?? 12))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // The words can need another line without the box, already at its limit, changing size.
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [text, long, open, lines])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const unfold = () => setOpen(true)
    el.addEventListener(UNFOLD_EVENT, unfold)
    return () => el.removeEventListener(UNFOLD_EVENT, unfold)
  }, [setOpen])
  const folded = long && !open && hides !== false
  return (
    <>
      <div
        ref={box}
        data-folded={folded && hides === true}
        className={
          folded
            ? `${lines ? 'max-h-[4lh]' : 'max-h-[12lh]'} overflow-hidden ${hides ? '[mask-image:linear-gradient(to_bottom,black_70%,transparent)]' : ''}`
            : undefined
        }
      >
        {children}
      </div>
      {long && (hides || open) && <ShowMore open={open} onToggle={() => setOpen(!open)} />}
    </>
  )
}

/** A message you sent, folded when it is long. */
export function FoldedText({
  text,
  taskId,
  className,
  memoryKey,
}: {
  text: string
  taskId?: string
  className?: string
  memoryKey?: string
}) {
  return (
    <Folded text={text} memoryKey={memoryKey}>
      <ReferenceText text={text} taskId={taskId} className={className} />
    </Folded>
  )
}
