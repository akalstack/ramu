import { useEffect, useId, useState } from 'react'
import { Tooltip } from '@/components/ui/tooltip'
import { AnchoredTooltip } from '@/components/anchored-tooltip'
import { HOVER_OPEN_DELAY_MS, HOVER_WARM_MS } from '@/lib/hoverIntent'
import {
  cutAt,
  opensNothing,
  popupRow,
  reachCutText,
  tipCovers,
  tipSide,
  tipText,
  wholeText,
  type TipSide,
} from '@/lib/titleTip'
import { cn } from 'cn'

interface Tip {
  text: string
  anchor: HTMLElement
  side: TipSide
  /** A picker or menu row, whose tip is a card beside the list. */
  row: boolean
  /** Text that opens nothing, shown whole: the pointer can go into it to read, scroll and select. */
  whole: boolean
  /** Shown straight after another tip: no delay and no entrance, so moving along a toolbar reads at once. */
  instant: boolean
}

/** How far a tip stands off its control. */
const OFFSET = 6
/** How long whole text stays while the pointer crosses to it. */
const CROSS_MS = 200

/** A titled element while the pointer is on it keeps its text here, so the system never draws its own tooltip too. */
const HELD = 'data-tip-title'
const TITLED = `[title],[${HELD}]`

const titleOf = (element: Element) => element.getAttribute(HELD) ?? element.getAttribute('title')

/**
 * Shows every `title` attribute as Ramu's one tooltip, including on keyboard focus. While the pointer is on a titled
 * element, its title and every enclosing title are held aside until the pointer leaves, so neither a press, a scroll
 * nor a re-render brings the system's tooltip back on top of this one. A tip that would only repeat the visible text
 * stays hidden (`tipText`). Text without a title that opens nothing when clicked shows all of itself while it is cut,
 * in a tip the pointer can go into; Tab stops at it while it is cut, and Escape closes it. A cut picker or menu row
 * shows its whole text this way even without a title (`popupRow`).
 */
export function TitleTooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const id = useId()
  useEffect(() => {
    let current: HTMLElement | null = null,
      hovered: HTMLElement | null = null,
      covered: HTMLElement[] = [],
      description: string | null = null,
      timer: number | undefined,
      closing: number | undefined,
      whole = false,
      /** What the open tip hangs from, and what the pointer was last over. */
      drawn: Element | null = null,
      resting: Element | null = null,
      shown = false,
      warmUntil = 0
    const hold = (element: HTMLElement) => {
      const title = element.getAttribute('title')
      if (title === null) return
      element.setAttribute(HELD, title)
      element.removeAttribute('title')
    }
    const cover = (element: HTMLElement) => {
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        if (!node.hasAttribute('title') && !node.hasAttribute(HELD)) continue
        hold(node)
        covered.push(node)
      }
    }
    const uncover = () => {
      const held = covered
      covered = []
      for (const element of held) {
        const title = element.getAttribute(HELD)
        element.removeAttribute(HELD)
        if (title !== null && !element.hasAttribute('title')) element.setAttribute('title', title)
      }
    }
    const popup = () => document.getElementById(id)
    const inside = (target: EventTarget | null) => whole && target instanceof Node && !!popup()?.contains(target)
    const hide = () => {
      window.clearTimeout(timer)
      window.clearTimeout(closing)
      closing = undefined
      whole = false
      shown = false
      setTip(null)
      if (current) {
        if (description === null) current.removeAttribute('aria-describedby')
        else current.setAttribute('aria-describedby', description)
      }
      current = null
      description = null
    }
    const leave = () => {
      if (shown) warmUntil = Date.now() + HOVER_WARM_MS
      hide()
    }
    /** What a tip for `target` hangs from, and the element inside it whose title it shows. */
    const find = (target: Element | null) => {
      const titled = target?.closest?.<HTMLElement>(TITLED) ?? null
      const row = target?.closest ? popupRow(target) : null
      if (!row) {
        // Whether untitled text is cut is measured only once the pointer rests on it.
        const anchor = titled ?? (target instanceof HTMLElement && opensNothing(target) ? target : null)
        return { anchor, source: anchor, row: false }
      }
      return { anchor: row, source: titled && row.contains(titled) ? titled : row, row: true }
    }
    const show = (
      { anchor: element, source, row }: { anchor: HTMLElement; source: HTMLElement; row: boolean },
      at: Element,
      delay: number,
      instant: boolean,
    ) => {
      if (element.closest('[data-slot="tooltip-trigger"]')) return
      current = element
      description = element.getAttribute('aria-describedby')
      timer = window.setTimeout(() => {
        if (!element.isConnected || current !== element) return
        // Measured when it would show, so a title that has since been cut off (or no longer is) decides correctly.
        const titled = tipText(element, titleOf(source) ?? (row ? element.innerText : null))
        // A title keeps its own tip; text without one, or whose title has nothing to add, shows itself while it is cut.
        const cut = !row && !titled && opensNothing(at) ? cutAt(at) : null
        const words = cut !== null
        const text = cut ? wholeText(cut) : titled
        if (!text) return
        const covers = () => tipCovers(element, text, OFFSET)
        // Whole text was asked for by resting on it, so it goes over the conversation rather than staying away.
        const side = words
          ? covers().bottom === 'field'
            ? 'top'
            : 'bottom'
          : row || element.closest('.rail')
            ? 'right'
            : tipSide(covers(), !!element.innerText?.trim())
        if (!side) return
        element.setAttribute('aria-describedby', [description, id].filter(Boolean).join(' '))
        shown = true
        whole = words
        const anchor = cut ?? element
        drawn = anchor
        setTip({ text, anchor, side, row, whole: words, instant })
      }, delay)
    }
    const stay = () => {
      window.clearTimeout(closing)
      closing = undefined
    }
    /** Whether the pointer is still on the text shown whole, in whichever part of it. */
    const onShown = (target: Element | null) => {
      if (!whole || !shown || !drawn?.contains(target)) return false
      const titled = target?.closest(TITLED)
      return !titled || titled.contains(drawn)
    }
    const enter = (target: Element | null) => {
      const { anchor, source, row } = find(target)
      const warm = shown || Date.now() < warmUntil
      leave()
      uncover()
      hovered = anchor
      if (!anchor || !source) return
      cover(source)
      show({ anchor, source, row }, target!, warm ? 0 : HOVER_OPEN_DELAY_MS, warm)
    }
    const over = (event: MouseEvent) => {
      const target = event.target as Element | null
      resting = target
      // Moving within the same element, including after a press, neither reopens nor restarts its tip.
      if (inside(target) || onShown(target) || find(target).anchor === hovered) return stay()
      // Whole text waits a moment, so the pointer can cross what is between the text and it; another title does not.
      if (whole && shown && !target?.closest?.(TITLED)) closing ??= window.setTimeout(() => enter(resting), CROSS_MS)
      else enter(target)
    }
    const out = (event: MouseEvent) => {
      // Leaving the window: the next mouseover handles every move inside it.
      if (event.relatedTarget) return
      leave()
      uncover()
      hovered = null
    }
    const focus = (event: FocusEvent) => {
      const target = event.target as Element | null
      // Focus from a click is not keyboard focus; a tip left behind by it would cover the next row.
      if (!target?.matches?.(':focus-visible')) return
      const { anchor, source, row } = find(target)
      if (!anchor || !source || anchor === current) return
      hide()
      show({ anchor, source, row }, target, 0, true)
    }
    const blurred = (event: FocusEvent) => {
      if (!current || !(event.target instanceof Node) || !current.contains(event.target)) return
      if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return
      leave()
    }
    // A press, a key or a scroll ends the run of tips: the next one waits again. Titles stay held while the pointer
    // is still on the element, or the system's tooltip would appear under it.
    const cool = () => {
      warmUntil = 0
      hide()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Tab') reachCutText(document)
      if (whole && shown) {
        // Copying what was selected in it must not close it first.
        if (event.metaKey || event.ctrlKey || event.key === 'Shift') return
        // Escape closes only this, not the dialog or panel under it.
        if (event.key === 'Escape') event.stopPropagation()
      }
      cool()
    }
    const scrolled = (event: Event) => {
      if (!inside(event.target)) cool()
    }
    // Before any dialog hears it: a press in the text selects words, and is not a press outside the dialog under it.
    const pressed = (event: Event) => {
      if (inside(event.target)) event.stopPropagation()
      else if (event.type === 'mousedown') cool()
    }
    const PRESSES = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const
    // React sets a changed title again (Copy becomes Copied): hold it aside too and show the new text.
    const titles = new MutationObserver((records) => {
      for (const { target } of records) {
        if (!(target instanceof HTMLElement) || !covered.includes(target) || !target.hasAttribute('title')) continue
        hold(target)
        if (target !== current || !shown || whole) continue
        const text = tipText(target, titleOf(target))
        if (text) setTip((open) => open && { ...open, text })
        else hide()
      }
    })
    titles.observe(document.body, { attributes: true, attributeFilter: ['title'], subtree: true })
    document.addEventListener('mouseover', over, true)
    document.addEventListener('mouseout', out, true)
    document.addEventListener('focusin', focus, true)
    document.addEventListener('focusout', blurred, true)
    for (const press of PRESSES) window.addEventListener(press, pressed, true)
    window.addEventListener('keydown', key, true)
    document.addEventListener('scroll', scrolled, true)
    window.addEventListener('blur', hide)
    return () => {
      titles.disconnect()
      document.removeEventListener('mouseover', over, true)
      document.removeEventListener('mouseout', out, true)
      document.removeEventListener('focusin', focus, true)
      document.removeEventListener('focusout', blurred, true)
      for (const press of PRESSES) window.removeEventListener(press, pressed, true)
      window.removeEventListener('keydown', key, true)
      document.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('blur', hide)
      hide()
      uncover()
    }
  }, [id])
  return (
    <Tooltip open={!!tip}>
      {tip && (
        <AnchoredTooltip
          id={id}
          anchor={tip.anchor}
          side={tip.side}
          sideOffset={tip.row ? 10 : OFFSET}
          align={tip.whole ? 'start' : undefined}
          held={tip.whole}
          data-row-tip={tip.row || undefined}
          data-whole-text={tip.whole || undefined}
          className={cn(
            'ramu-tooltip [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [&_>_svg]:hidden relative z-1300 max-w-[320px] p-[5px_9px] [border:0] rounded-(--radius-s) [background:color-mix(in_srgb,_var(--raised)_80%,_transparent)] [-webkit-backdrop-filter:blur(24px)_saturate(1.6)] [backdrop-filter:blur(24px)_saturate(1.6)] [box-shadow:var(--shadow-tip),_var(--float-highlight)] text-foreground text-caption leading-[16px] whitespace-pre-line',
            tip.whole
              ? 'block max-h-[min(50vh,var(--available-height))] max-w-[min(440px,90vw)] cursor-text overflow-y-auto select-text'
              : 'pointer-events-none',
            tip.instant ? '[animation:none]' : '[animation:tip-in_125ms_var(--ease)]',
          )}
        >
          {tip.text}
        </AnchoredTooltip>
      )}
    </Tooltip>
  )
}
