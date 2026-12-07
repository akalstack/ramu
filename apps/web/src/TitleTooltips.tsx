import { useEffect, useId, useState } from 'react'
import { Tooltip } from '@/components/ui/tooltip'
import { AnchoredTooltip } from '@/components/anchored-tooltip'
import { cn } from 'cn'

interface Tip {
  text: string
  anchor: HTMLElement
  side: 'bottom' | 'right'
  /** Shown straight after another tip: no delay and no entrance, so moving along a toolbar reads at once. */
  instant: boolean
}

/** How long after a tip closes the next one still opens at once. */
const WARM_MS = 300

/** Adapts existing title attributes to the shared tooltip, including keyboard focus. */
export function TitleTooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const id = useId()
  useEffect(() => {
    let current: HTMLElement | null = null,
      original = '',
      description: string | null = null,
      timer: number | undefined,
      shown = false,
      warmUntil = 0
    const hide = () => {
      window.clearTimeout(timer)
      shown = false
      setTip(null)
      if (current) {
        if (original && !current.hasAttribute('title')) current.setAttribute('title', original)
        if (description === null) current.removeAttribute('aria-describedby')
        else current.setAttribute('aria-describedby', description)
      }
      current = null
      original = ''
      description = null
    }
    const over = (event: MouseEvent | FocusEvent) => {
      const target = event.target as Element | null
      const element = target?.closest?.('[title]') as HTMLElement | null
      if (current?.contains(target)) return
      const warm = shown || Date.now() < warmUntil
      hide()
      const text = element?.getAttribute('title')?.trim()
      if (!element || !text || element.closest('[data-slot="tooltip-trigger"]')) return
      // Focus from a click is not keyboard focus; a tip left behind by it would cover the next row.
      if (event.type === 'focusin' && !target?.matches(':focus-visible')) return
      current = element
      original = element.getAttribute('title') ?? ''
      description = element.getAttribute('aria-describedby')
      element.removeAttribute('title')
      const side = element.closest('.rail') ? 'right' : 'bottom'
      timer = window.setTimeout(
        () => {
          if (!element.isConnected || current !== element) return
          element.setAttribute('aria-describedby', [description, id].filter(Boolean).join(' '))
          shown = true
          setTip({ text, anchor: element, side, instant: warm })
        },
        event.type === 'focusin' || warm ? 0 : side === 'right' ? 250 : 450,
      )
    }
    const out = (event: MouseEvent | FocusEvent) => {
      if (current && !(event.relatedTarget instanceof Node && current.contains(event.relatedTarget))) {
        if (shown) warmUntil = Date.now() + WARM_MS
        hide()
      }
    }
    // A press, a key or a scroll ends the run of tips: the next one waits again.
    const cool = () => {
      warmUntil = 0
      hide()
    }
    document.addEventListener('mouseover', over, true)
    document.addEventListener('mouseout', out, true)
    document.addEventListener('focusin', over, true)
    document.addEventListener('focusout', out, true)
    document.addEventListener('mousedown', cool, true)
    document.addEventListener('keydown', cool, true)
    document.addEventListener('scroll', cool, true)
    window.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('mouseover', over, true)
      document.removeEventListener('mouseout', out, true)
      document.removeEventListener('focusin', over, true)
      document.removeEventListener('focusout', out, true)
      document.removeEventListener('mousedown', cool, true)
      document.removeEventListener('keydown', cool, true)
      document.removeEventListener('scroll', cool, true)
      window.removeEventListener('blur', hide)
      hide()
    }
  }, [id])
  return (
    <Tooltip open={!!tip}>
      {tip && (
        <AnchoredTooltip
          id={id}
          anchor={tip.anchor}
          side={tip.side}
          sideOffset={6}
          className={cn(
            'ramu-tooltip [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [&_>_svg]:hidden relative z-1300 max-w-[320px] p-[5px_9px] [border:0] rounded-(--radius-s) [background:color-mix(in_srgb,_var(--raised)_80%,_transparent)] [-webkit-backdrop-filter:blur(24px)_saturate(1.6)] [backdrop-filter:blur(24px)_saturate(1.6)] [box-shadow:var(--shadow-tip),_var(--float-highlight)] text-foreground text-caption leading-[16px] whitespace-pre-line pointer-events-none',
            tip.instant ? '[animation:none]' : '[animation:tip-in_125ms_var(--ease)]',
          )}
        >
          {tip.text}
        </AnchoredTooltip>
      )}
    </Tooltip>
  )
}
