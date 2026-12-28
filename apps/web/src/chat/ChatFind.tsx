import { t, useLanguage } from '../i18n'
import { useEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { FindBar } from './FindBar'
import { scrollMotion } from '../workspace/panelMotion'
import { releaseFollow } from '../views/agent/hooks/useTranscriptScroll'
import { unfoldAround } from './unfold'

/** How many frames a match's folds get to open before it is shown anyway. */
const SHOW_FRAMES = 20

declare global {
  // The CSS Custom Highlight API is in Electron's Chromium but not yet in the TypeScript DOM types.
  interface Window {
    Highlight?: new (...ranges: Range[]) => unknown
  }
}

/**
 * Find in the conversation: highlights every match in the text of `root`, steps through them, and scrolls to the
 * current one. The transcript draws every loaded row while this is open, and every closed fold whose words match
 * (`onQuery` tells it what is looked for) hidden until found, so matches off screen or folded away are found too. The
 * current one's folds open before it is shown.
 */
export function ChatFind({
  ref,
  root,
  focusRequest = 0,
  initialQuery,
  onQuery,
  onClose,
  className,
}: {
  /** The bar itself, for what has to clear it. */
  ref?: Ref<HTMLDivElement>
  root: RefObject<HTMLElement | null>
  focusRequest?: number
  /** Filled in when a chat is opened from Search chats. */ initialQuery?: string
  /** Told what is looked for, lowercased and trimmed, so folds holding it can be drawn for the search. */
  onQuery?: (needle: string) => void
  onClose: () => void
  /** Places the bar, where something else covers the top of what it searches. */
  className?: string
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [current, setCurrent] = useState(0)
  const ranges = useRef<Range[]>([])
  const input = useRef<HTMLInputElement>(null)
  // The match being read when the person last pressed something in the transcript: a fold they closed then stays closed
  // while new output changes the count, until they go to another match.
  const reading = `${current}:${query}`
  const readingNow = useRef(reading)
  readingNow.current = reading
  const pressed = useRef<string | null>(null)
  useEffect(() => {
    const element = root.current
    const press = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('.chat-find-bar'))
        pressed.current = readingNow.current
    }
    element?.addEventListener('click', press)
    return () => element?.removeEventListener('click', press)
  }, [root])
  // ⌘F again while open goes back to the field and selects the query, as in a browser.
  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery)
      setCurrent(0)
    }
    input.current?.focus()
    input.current?.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [focusRequest] by design; the values it reads beyond these are current as of that run
  }, [focusRequest])

  const scan = () => {
    const el = root.current,
      highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
    ranges.current = []
    const needle = query.trim().toLowerCase()
    if (el && needle) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) =>
          node.parentElement?.closest('.chat-find-bar, script, style')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
      })
      for (let node = walker.nextNode(); node && ranges.current.length < 2000; node = walker.nextNode()) {
        const text = node.textContent?.toLowerCase() ?? ''
        for (
          let at = text.indexOf(needle);
          at >= 0 && ranges.current.length < 2000;
          at = text.indexOf(needle, at + needle.length)
        ) {
          const range = new Range()
          range.setStart(node, at)
          range.setEnd(node, at + needle.length)
          ranges.current.push(range)
        }
      }
    }
    setCount(ranges.current.length)
    setCurrent((value) => Math.min(value, Math.max(0, ranges.current.length - 1)))
    if (highlights && window.Highlight) highlights.set('chat-find', new window.Highlight(...ranges.current))
  }
  // Re-scan when the query changes or the conversation changes underneath (new text, folded sections opening).
  useEffect(() => {
    onQuery?.(query.trim().toLowerCase())
    scan()
    const el = root.current
    if (!el) return
    let timer = 0
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(scan, 150)
    })
    observer.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [query] by design; the values it reads beyond these are current as of that run
  }, [query])
  useEffect(() => {
    const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
    const range = ranges.current[current]
    if (highlights && window.Highlight)
      highlights.set('chat-find-current', range ? new window.Highlight(range) : new window.Highlight())
    const match = range?.startContainer.parentElement
    if (!match || (pressed.current === reading && match.closest('[hidden], [data-folded="true"]'))) return
    pressed.current = null
    // A match found while the agent writes stays in view instead of the chat returning to the latest output.
    releaseFollow(root.current)
    if (!unfoldAround(match)) {
      match.scrollIntoView({ block: 'center', behavior: scrollMotion() })
      return
    }
    // The folds it was in open as they draw again, a frame or two later; it is shown once nothing around it is hidden.
    // Looked up afresh each frame, since what was drawn again can be found anew under it.
    let frame = 0
    const show = (left: number) => {
      const shown = ranges.current[current]?.startContainer.parentElement
      if (left > 0 && (!shown?.isConnected || shown.closest('[hidden]') || left > SHOW_FRAMES - 2)) {
        frame = requestAnimationFrame(() => show(left - 1))
        return
      }
      if (shown?.isConnected) shown.scrollIntoView({ block: 'center', behavior: scrollMotion() })
    }
    frame = requestAnimationFrame(() => show(SHOW_FRAMES))
    return () => cancelAnimationFrame(frame)
  }, [current, count, query, reading, root])
  useEffect(
    () => () => {
      const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
      highlights?.delete('chat-find')
      highlights?.delete('chat-find-current')
    },
    [],
  )

  const step = (delta: number) => {
    if (count) setCurrent((value) => (value + delta + count) % count)
  }
  return (
    <FindBar
      ref={ref}
      label={t('Find in conversation')}
      field={input}
      query={query}
      count={count}
      current={current}
      onQuery={(value) => {
        setQuery(value)
        setCurrent(0)
      }}
      onStep={step}
      onClose={onClose}
      className={className}
    />
  )
}
