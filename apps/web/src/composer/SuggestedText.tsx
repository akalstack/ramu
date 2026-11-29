import { useRef, useState, type ReactElement } from 'react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'

/**
 * A suggested message on one line, ending in "…" where it does not fit. Resting the pointer on one that is cut off, or
 * reaching it with the keyboard, shows it in full. `trigger` is what it is written in.
 */
export function SuggestedText({ text, trigger }: { text: string; trigger: ReactElement }) {
  const label = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const cut = () => !!label.current && label.current.scrollWidth > label.current.clientWidth
  return (
    <HoverCard open={open} onOpenChange={(next) => setOpen(next && cut())}>
      <HoverCardTrigger delay={300} closeDelay={120} render={trigger}>
        <span ref={label} className="block min-w-0 truncate">
          {text}
        </span>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="start"
        className="w-auto max-w-[min(360px,calc(100vw-16px))] text-control whitespace-pre-wrap break-words"
      >
        {text}
      </HoverCardContent>
    </HoverCard>
  )
}
