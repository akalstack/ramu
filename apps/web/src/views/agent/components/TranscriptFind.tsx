import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { readNeedle } from '@ramu/shared/chat/readText'
import type { AgentEvent } from '@ramu/shared/types'
import { FindBar } from '../../../chat/FindBar'
import { unfoldAround } from '../../../chat/unfold'
import { t, useLanguage } from '../../../i18n'
import { clearView } from '../../../lib/clearView'
import { foundIn, markFound } from '../../../lib/findMarks'
import { pageRange, pageText } from '../../../lib/pageText'
import { showRange } from '../../../lib/showRange'
import { releaseFollow } from '../hooks/useTranscriptScroll'
import {
  findParts,
  partMatcher,
  nearestMatch,
  placeOf,
  sameMatch,
  type FindSource,
  type TranscriptMatch,
} from '../lib/transcriptFind'

/** How long after the last letter the search starts, and how often it follows a conversation that is still written. */
const TYPING_MS = 120
const CHANGED_MS = 200
/** How long the search runs before it lets the window answer, and how long it takes before the bar says so. */
const SLICE_MS = 8
const NOTICED_MS = 250
/** What a row draws that is not part of what was said. */
const NOT_SAID = 'time, .sr-only, [hidden], script, style'
/** The parts of a row of calls that are searched; an opened call also shows what it was given and printed. */
const CALL_LINE = '[data-slot="collapsible-trigger"]'
const CALL_DETAIL = '[data-slot="collapsible-content"]'
const CALL_AREAS = `[data-tool-use-id] > ${CALL_LINE}, [data-tool-use-id][data-open] > ${CALL_DETAIL}, .tool-group-label, .thinking-body`

/** Where in the row of a match its text is drawn. */
function areasOf(row: Element, { part }: TranscriptMatch): Iterable<Element> {
  if (part.area === 'thought') return row.querySelectorAll('.thinking-body')
  if (part.area === 'group') return row.querySelectorAll('.tool-group-label')
  if (part.area === 'row') return [row]
  const place = part.area === 'call' ? CALL_LINE : CALL_DETAIL
  return row.querySelectorAll(`[data-tool-use-id="${CSS.escape(part.toolUseId ?? '')}"] > ${place}`)
}

/**
 * Find in the conversation. It counts from the conversation's data, whatever part of it is drawn, and draws only the
 * row and folds of the match it shows (`onFound` names that match's event). The match is put in clear view, between
 * this bar and the message box, and stays the current one while the conversation goes on.
 */
export function TranscriptFind({
  ref,
  scroller,
  source,
  found,
  loading,
  focusRequest = 0,
  initialQuery,
  onSearch,
  onFound,
  onClose,
  className,
}: {
  /** The bar itself, for what has to clear it. */
  ref?: (bar: HTMLElement | null) => void | (() => void)
  scroller: RefObject<HTMLElement | null>
  source: FindSource
  /** The event the rows were last told holds the current match. */
  found: AgentEvent | null
  /** Earlier parts of the conversation are still read from the host. */
  loading: boolean
  focusRequest?: number
  /** Filled in when a chat is opened from Search chats. */
  initialQuery?: string
  /** Whether there are words to look for; until then an open bar costs the conversation nothing. */
  onSearch: (searching: boolean) => void
  onFound: (event: AgentEvent | null) => void
  onClose: () => void
  /** Places the bar, where something else covers the top of what it searches. */
  className?: string
}) {
  useLanguage()
  const [query, setQuery] = useState(initialQuery ?? '')
  const [result, setResult] = useState({ count: 0, current: 0 })
  const [searching, setSearching] = useState(false)
  /** Counts the times a match was asked for, so the same one is brought back after the person scrolled away. */
  const [asked, setAsked] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const bar = useRef<HTMLDivElement | null>(null)
  const latest = useRef({ source, onFound, onSearch })
  latest.current = { source, onFound, onSearch }
  const state = useRef({
    needle: '',
    matcher: partMatcher(''),
    /** What each drawn row has marked, so only a row that changed is read again. */
    marks: new Map<Element, Range[]>(),
    matches: [] as TranscriptMatch[],
    current: 0,
    direction: 1 as 1 | -1,
    /** Matches that turned out not to be drawn anywhere: they are not counted again for these words. */
    undrawn: new Set<string>(),
    /** What the person was reading when they began to look, so more letters start from the same place. */
    reading: null as number | null,
    details: new Map<string, string>(),
    range: null as Range | null,
    /** Set while the view is moved for them, so that is not taken for their own scrolling. */
    own: false,
  })

  // ⌘F again while open goes back to the field and selects the query, as in a browser.
  useEffect(() => {
    if (initialQuery) setQuery(initialQuery)
    input.current?.focus()
    input.current?.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [focusRequest] by design; the values it reads beyond these are current as of that run
  }, [focusRequest])

  /** The sequence of the last row on screen. */
  const readingNow = useCallback(() => {
    const view = scroller.current && clearView(scroller.current)
    if (!view) return Infinity
    const { blocks, sequences } = latest.current.source
    let last = -1
    for (const row of scroller.current!.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const box = row.getBoundingClientRect()
      if (box.height && box.top < view.bottom) last = Math.max(last, Number(row.dataset.blockIndex))
    }
    const block = blocks[last]
    const event = block?.kind === 'tools' ? block.tools.at(-1) : block?.event
    return (event && sequences.get(event)) ?? Infinity
  }, [scroller])

  const choose = useCallback((index: number, show: boolean) => {
    const at = state.current
    at.current = index
    const match = at.matches[index]
    setResult({ count: at.matches.length, current: index })
    if (!match || show) at.range = null
    latest.current.onFound(match?.part.event ?? null)
    if (show && match) setAsked((count) => count + 1)
  }, [])

  /** Where the current match is drawn now; its folds open on the way, and until they have it is nowhere. */
  const locate = useCallback(
    (open: boolean): Range | null => {
      const at = state.current
      const match = at.matches[at.current]
      const row = match && scroller.current?.querySelector('[data-found-row]')
      if (!row) return null
      const known = at.range
      if (
        !known?.startContainer.isConnected ||
        !row.contains(known.startContainer) ||
        readNeedle(known.toString()) !== at.needle
      ) {
        const page = pageText(areasOf(row, match), 'time, .sr-only, script, style')
        const place = placeOf(match, at.needle, page.text)
        at.range = place === null ? null : pageRange(page, place, at.needle.length)
      }
      const element = at.range?.startContainer.parentElement
      if (!element) return null
      if (open ? unfoldAround(element) : element.closest('[hidden]')) return null
      return at.range
    },
    [scroller],
  )

  /** Marks the words in the drawn rows, reading again only those in `changed`, or all of them without it. */
  const mark = useCallback(
    (changed?: ReadonlySet<Element>) => {
      const at = state.current
      const before = changed ? at.marks : null
      at.marks = new Map()
      if (!at.needle) return markFound([], null)
      for (const row of scroller.current?.querySelectorAll('[data-block-index]') ?? []) {
        const known = changed?.has(row) ? undefined : before?.get(row)
        const calls = () => (row.querySelector('.tool-group') ? row.querySelectorAll(CALL_AREAS) : [row])
        at.marks.set(row, known ?? foundIn(calls(), at.needle, NOT_SAID))
      }
      markFound([...at.marks.values()].flat(), locate(false))
    },
    [scroller, locate],
  )

  // The search itself, a slice at a time, over the newest source. One runs at once; a change meanwhile runs it again.
  const search = useRef<{ timer: number; again: boolean; running: boolean }>({ timer: 0, again: false, running: false })
  const look = useCallback(
    (needle: string) => {
      const run = search.current
      const at = state.current
      const typed = needle !== at.needle
      window.clearTimeout(run.timer)
      run.running = true
      run.again = false
      if (typed) {
        at.undrawn.clear()
        at.matcher = partMatcher(needle)
      }
      const { matcher } = at
      const matches: TranscriptMatch[] = []
      const parts = needle ? findParts(latest.current.source, at.details) : [].values()
      const started = performance.now()
      const done = () => {
        run.running = false
        setSearching(false)
        const before = at.matches
        const was = at.current
        at.needle = needle
        at.matches = matches
        // The marks of other words mean nothing for these.
        const words = typed ? undefined : new Set<Element>()
        const kept = typed ? null : sameMatch(before, was, matches)
        if (kept !== null) choose(kept, false)
        else {
          at.reading ??= readingNow()
          at.direction = 1
          choose(nearestMatch(matches, latest.current.source.sequences, at.reading), matches.length > 0)
        }
        mark(words)
        if (run.again) run.timer = window.setTimeout(() => look(needle), CHANGED_MS)
      }
      const slice = () => {
        const until = performance.now() + SLICE_MS
        for (let next = parts.next(); !next.done; next = parts.next()) {
          for (const match of matcher(next.value)) if (!at.undrawn.has(match.id)) matches.push(match)
          if (performance.now() > until) {
            if (performance.now() - started > NOTICED_MS) setSearching(true)
            run.timer = window.setTimeout(slice)
            return
          }
        }
        done()
      }
      slice()
    },
    [choose, mark, readingNow],
  )
  const needle = readNeedle(query)
  useEffect(() => {
    const run = search.current
    window.clearTimeout(run.timer)
    run.running = true
    run.timer = window.setTimeout(() => look(needle), needle ? TYPING_MS : 0)
    return () => {
      window.clearTimeout(run.timer)
      run.running = false
    }
  }, [needle, look])
  const changed = useCallback(() => {
    const run = search.current
    if (!state.current.needle) return
    if (run.running) {
      run.again = true
      return
    }
    run.running = true
    run.timer = window.setTimeout(() => look(state.current.needle), CHANGED_MS)
  }, [look])
  useEffect(changed, [changed, source])

  // Shown once the rows know which of them holds it.
  useLayoutEffect(() => {
    const view = scroller.current
    const at = state.current
    const match = at.matches[at.current]
    if (!asked || !view || !match || match.part.event !== found) return
    // A match found while the agent writes stays in view instead of the chat returning to the latest output.
    at.own = true
    releaseFollow(view)
    at.own = false
    let drawn: Range | null = null
    return showRange({
      viewport: view,
      covered: () => bar.current?.getBoundingClientRect().bottom,
      find: () => {
        const range = locate(true)
        if (range && range !== drawn) mark()
        drawn = range
        return range
      },
      onLost: () => {
        at.undrawn.add(match.id)
        const left = at.matches.filter((other) => other !== match)
        at.matches = left
        if (!left.length) return choose(0, false)
        const next = at.direction === 1 ? at.current : at.current - 1
        choose((next + left.length) % left.length, true)
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a match is shown once each time it is asked for, when its row knows; a newer copy of its event does not show it again
  }, [asked, found && state.current.matches[state.current.current]?.part.event === found])

  // What is drawn changed: marks follow it, and a call the person opened or closed is searched accordingly.
  const active = !!needle
  useEffect(() => {
    latest.current.onSearch(active)
    const view = scroller.current
    if (!view || !active) return
    let timer = 0
    const rows = new Set<Element>()
    const follow = () => {
      timer = 0
      mark(rows)
      rows.clear()
      const { details } = state.current
      let differs = false
      for (const call of view.querySelectorAll<HTMLElement>('[data-tool-use-id]')) {
        const id = call.dataset.toolUseId!
        const text = call.hasAttribute('data-open')
          ? pageText(call.querySelectorAll(`:scope > ${CALL_DETAIL}`)).text
          : ''
        if (text === (details.get(id) ?? '')) continue
        differs = true
        if (text) details.set(id, text)
        else details.delete(id)
      }
      if (differs) changed()
    }
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const row = (target instanceof Element ? target : target.parentElement)?.closest('[data-block-index]')
        if (row) rows.add(row)
      }
      // Not put off by the next change: a reply being written changes the page all the time.
      timer ||= window.setTimeout(follow, 100)
    })
    observer.observe(view, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-open', 'hidden', 'data-found-row'],
    })
    follow()
    const moved = () => {
      if (!state.current.own) state.current.reading = null
    }
    const kinds = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
    for (const kind of kinds) view.addEventListener(kind, moved, { capture: true, passive: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
      for (const kind of kinds) view.removeEventListener(kind, moved, true)
    }
  }, [scroller, mark, changed, active])

  useEffect(
    () => () => {
      markFound([], null)
      latest.current.onSearch(false)
      latest.current.onFound(null)
    },
    [],
  )

  const step = (direction: 1 | -1) => {
    const at = state.current
    const { length } = at.matches
    if (!length) return
    at.direction = direction
    const index = (at.current + direction + length) % length
    choose(index, true)
    at.reading = latest.current.source.sequences.get(at.matches[index]!.part.event) ?? null
  }
  const attach = useCallback(
    (element: HTMLDivElement) => {
      bar.current = element
      const cleanup = ref?.(element)
      return () => {
        bar.current = null
        cleanup?.()
      }
    },
    [ref],
  )
  return (
    <FindBar
      ref={attach}
      label={t('Find in conversation')}
      field={input}
      query={query}
      count={result.count}
      current={result.current}
      searching={searching || loading}
      onQuery={setQuery}
      onStep={step}
      onClose={onClose}
      className={className}
    />
  )
}
