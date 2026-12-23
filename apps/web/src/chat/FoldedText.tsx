import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { ReferenceText } from './ChatReferences'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { UNFOLD_EVENT } from './unfold'
import { t as translate, useLanguage } from '../i18n'

/**
 * A message you sent, folded to its first lines when it is long, the phone's rule, with Show more under it. All of it stays
 * on the page, so finding words or a quote inside opens it; it opens only when asked, so nothing moves on its own.
 */
export function FoldedText({
  text,
  taskId,
  className,
  memoryKey,
}: {
  text: string
  taskId?: string
  className?: string
  /** Names it in the conversation, so it stays as the person left it. */
  memoryKey?: string
}) {
  useLanguage()
  const long = messagePreview(text) !== null
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const [hides, setHides] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // Measured while folded, before paint, so a long message that still fits shows whole with no control under it.
  useLayoutEffect(() => {
    const el = box.current
    if (el && long && !open) setHides(el.scrollHeight > el.clientHeight + 1)
  }, [text, long, open])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const unfold = () => setOpen(true)
    el.addEventListener(UNFOLD_EVENT, unfold)
    return () => el.removeEventListener(UNFOLD_EVENT, unfold)
  }, [setOpen])
  const folded = long && !open
  return (
    <>
      <div
        ref={box}
        data-folded={folded && hides}
        className={
          folded
            ? `max-h-[12lh] overflow-hidden ${hides ? '[mask-image:linear-gradient(to_bottom,black_70%,transparent)]' : ''}`
            : undefined
        }
      >
        <ReferenceText text={text} taskId={taskId} className={className} />
      </div>
      {long && (hides || open) && (
        <Button
          variant="ghost"
          size="xs"
          className="-ml-2 gap-1 self-start font-normal text-muted-foreground"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? translate('Show less') : translate('Show more')}
          <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </Button>
      )}
    </>
  )
}
