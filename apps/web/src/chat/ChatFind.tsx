import { useEffect, useRef, useState, type RefObject } from 'react'
import { readNeedle } from '@ramu/shared/chat/readText'
import { t, useLanguage } from '../i18n'
import { foundIn, markFound } from '../lib/findMarks'
import { showRange } from '../lib/showRange'
import { FindBar } from './FindBar'

/**
 * Find in a page that is drawn whole, such as a file's preview: highlights every match in `root`, which scrolls, steps
 * through them and brings the current one into view.
 */
export function ChatFind({
  root,
  focusRequest = 0,
  onClose,
}: {
  root: RefObject<HTMLElement | null>
  focusRequest?: number
  onClose: () => void
}) {
  useLanguage()
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [current, setCurrent] = useState(0)
  const ranges = useRef<Range[]>([])
  const input = useRef<HTMLInputElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  // ⌘F again while open goes back to the field and selects the query, as in a browser.
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [focusRequest])

  const needle = readNeedle(query)
  // Looked for again when the page changes underneath.
  useEffect(() => {
    const element = root.current
    if (!element) return
    const scan = () => {
      ranges.current = needle ? foundIn([element], needle, 'script, style') : []
      const { length } = ranges.current
      setCount(length)
      setCurrent((value) => {
        const kept = Math.min(value, Math.max(0, length - 1))
        markFound(ranges.current, ranges.current[kept])
        return kept
      })
    }
    scan()
    let timer = 0
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(scan, 150)
    })
    observer.observe(element, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [needle, root])
  const any = count > 0
  useEffect(() => {
    const viewport = root.current
    if (!viewport || !any) return
    markFound(ranges.current, ranges.current[current])
    return showRange({
      viewport,
      covered: () => bar.current?.getBoundingClientRect().bottom,
      find: () => ranges.current[current] ?? null,
    })
  }, [current, needle, any, root])
  useEffect(() => () => markFound([], null), [])

  return (
    <FindBar
      ref={bar}
      label={t('Find in conversation')}
      field={input}
      query={query}
      count={count}
      current={current}
      onQuery={(value) => {
        setQuery(value)
        setCurrent(0)
      }}
      onStep={(direction) => count && setCurrent((value) => (value + direction + count) % count)}
      onClose={onClose}
    />
  )
}
