import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { jumpGoneText, jumpStep, jumpUnreadableText, trimMarker, type JumpStage } from '@ramu/shared/chat/messageJump'
import { quoteSource } from '@ramu/shared/chat/quoteSource'
import { turnPageStart } from '@ramu/shared/chat/turnPage'
import { highlightSource } from '@ramu/shared/workspace/sourceNavigation'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { notifyError } from '../../../chat/Notifications'
import { unfoldAround } from '../../../chat/unfold'
import { t as translate } from '../../../i18n'
import { quoteRange } from '../../../lib/quoteRange'
import { revealFound, revealQuote } from '../../../lib/revealFound'
import { useWorkspaceActions } from '../../../workspace/workspace'
import { scrollMotion } from '../../../workspace/panelMotion'
import { TURN_PAGE } from '../constants'
import { blockOf, quotedEvent, sourceEvent } from '../lib/sourceEvent'
import { turnRowKey } from '../lib/transcriptRows'
import type { TranscriptReach } from './useTranscriptReach'
import type { AgentViewDesc, Turn } from '../types'

/**
 * Puts the keyboard where a request is answered: the first field of a form, or the message box for an approval. An
 * approval's own keys work only outside the message box, so landing on one never lets a key already on its way allow it.
 */
function focusAnswer(list: HTMLElement | null, source: AgentEvent, card: HTMLElement) {
  const field =
    source.kind === 'permission-request'
      ? list?.closest('.agent-view')?.querySelector<HTMLElement>('[data-composer-input]')
      : card.querySelector<HTMLElement>('input:not(:disabled), textarea:not(:disabled), select:not(:disabled)')
  field?.focus({ preventScroll: true })
}

const blockSeq = (block: Block, sequences: ReadonlyMap<AgentEvent, number>) => {
  const event = block.kind === 'tools' ? block.tools[0] : block.event
  return event && sequences.get(event)
}

/** A quote being led back to: it came from before `before`, the block that quotes it, at sequence `beforeSeq`. */
type QuoteAsked = { id: number; quote: string; before: number; beforeSeq: number | undefined }

/**
 * A long chat draws its latest turns first; scrolling up toward its first turn, or "Show earlier turns" for the keyboard,
 * brings back the previous page (the transcript keeps the reader where they were). Going to a message, from a quote or
 * a link elsewhere (view.sourceSeq), reads and draws whatever it needs first.
 */
export function useTurnPaging({
  view,
  visible,
  taskId,
  events,
  eventSequences,
  onOpenQuestion,
  blocks,
  turns,
  scroller,
  stick,
  reach,
  readHistory,
  earlierLeft,
  readEarlier,
  openQuotedWork,
  hostName,
}: {
  view: AgentViewDesc
  visible: boolean
  taskId: string | undefined
  events: AgentEvent[]
  eventSequences: Map<AgentEvent, number>
  onOpenQuestion: (requestId: string) => void
  blocks: Block[]
  turns: Turn[]
  scroller: RefObject<HTMLDivElement | null>
  stick: RefObject<boolean>
  reach: TranscriptReach
  /** Reads what this client does not yet hold of the thread; rejects when its host cannot be read. */
  readHistory: () => Promise<void>
  /** The thread has turns older than the ones held, and reads some of them; rejects when its host cannot be read. */
  earlierLeft: boolean
  readEarlier: (reach: 'page' | 'wide') => Promise<void>
  /** Puts back the earlier work that holds these words. */
  openQuotedWork: (quote: string) => Promise<void>
  hostName: string
}) {
  const ws = useWorkspaceActions()
  // Settled while drawing, so a turn never leaves the page for a frame and comes back.
  const [saved, setPage] = useState<{ sessionId: string; shown: number; first?: string }>({
    sessionId: view.sessionId,
    shown: TURN_PAGE,
  })
  const page = saved.sessionId === view.sessionId ? saved : { sessionId: view.sessionId, shown: TURN_PAGE }
  const names = useMemo(() => turns.map((turn) => turnRowKey(turn, eventSequences)), [turns, eventSequences])
  const hiddenTurns = turnPageStart(names, page.shown, page.first)
  const first = names[hiddenTurns]
  if (page !== saved || first !== page.first) setPage({ ...page, first })
  const pageTurns = hiddenTurns ? turns.slice(hiddenTurns) : turns
  const showTurns = (shown: number) => setPage({ ...page, first, shown })

  const [asked, setAsked] = useState<QuoteAsked | null>(null)
  const [progress, setProgress] = useState<{ request: string; stage: JumpStage; reading?: boolean } | null>(null)
  /** What folds draw their hidden part for, so a message inside one is in the page to be scrolled to. */
  const [jumpNeedle, setJumpNeedle] = useState('')
  const linked =
    view.sourceSeq || view.focusRequestId || view.focusFailure
      ? (view.sourceRequestId ?? `${view.sessionId}:${view.sourceSeq}:${view.focusRequestId}`)
      : null
  // A link followed after a quote was asked for takes its place.
  const [seenLink, setSeenLink] = useState(linked)
  if (linked !== seenLink) {
    setSeenLink(linked)
    if (linked) setAsked(null)
  }
  const request = asked ? `quote:${asked.id}` : linked
  const handled = useRef<string | null>(null)
  const cancel = useRef<() => void>(undefined)
  useEffect(
    () => () => {
      cancel.current?.()
      handled.current = null
    },
    [view.sessionId],
  )
  useEffect(() => {
    if (!visible || !request || handled.current === request) return
    const at = progress?.request === request ? progress : null
    if (at?.reading) return
    const source = asked
      ? quotedEvent(events, eventSequences, asked.quote, asked.beforeSeq)
      : sourceEvent(events, eventSequences, view)
    const index = source ? blockOf(blocks, eventSequences, source) : -1
    const blockAt = (at: number) => scroller.current?.querySelector<HTMLElement>(`[data-block-index="${at}"]`) ?? null
    const go = (find: () => HTMLElement | null, needle: string, everywhere: boolean, missing?: () => void) => {
      handled.current = request
      cancel.current?.()
      setJumpNeedle(needle.trim().toLowerCase())
      // Its turn can still be off screen, where the transcript does not draw it.
      cancel.current = reach({
        everywhere,
        find,
        missing: () => {
          setJumpNeedle('')
          missing?.()
        },
        reveal: (node) => {
          stick.current = false
          unfoldAround(node)
          setJumpNeedle('')
          if (asked) {
            const range = quoteRange(node, asked.quote)
            if (range) revealQuote(range)
            else revealFound(node)
            return
          }
          if (source?.kind === 'question') onOpenQuestion(source.requestId)
          else if (source && 'requestId' in source) focusAnswer(scroller.current, source, node)
          // A nearby message glides into view, as on the phone; a far one jumps, since a long glide over turns not
          // laid out yet lands on estimated heights.
          const viewport = scroller.current
          const distance = viewport
            ? Math.abs(node.getBoundingClientRect().top - viewport.getBoundingClientRect().top)
            : 0
          node.scrollIntoView({
            block: 'center',
            behavior: viewport && distance <= viewport.clientHeight * 3 ? scrollMotion() : 'auto',
          })
          return highlightSource(node, () => {
            if (taskId) ws.consumeSourceNavigation(taskId, view.id, view.sourceRequestId)
          })
        },
      })
    }
    if (index >= 0) {
      // The message may live in a turn that is not on the page yet: bring every turn back, then this runs again.
      if (!blockAt(index) && hiddenTurns) return showTurns(Number.MAX_SAFE_INTEGER)
      const text = source && 'text' in source && typeof source.text === 'string' ? source.text : ''
      go(() => blockAt(index), text, false)
      return
    }
    // A request for an answer arrives with the live thread; it is waited for, never reported missing.
    if (!asked && view.focusRequestId) return
    // An error is the last thing a failed thread said, so what was read holds it; without one its end is the place.
    if (!asked && view.focusFailure) {
      if (events.length) {
        handled.current = request
        if (taskId) ws.consumeSourceNavigation(taskId, view.id, view.sourceRequestId)
      }
      return
    }
    // Given up on: the link is dropped, so it is not tried again when the thread is next drawn.
    const done = () => {
      handled.current = request
      setProgress(null)
      if (!asked && taskId) ws.consumeSourceNavigation(taskId, view.id, view.sourceRequestId)
    }
    const unreadable = () => {
      done()
      notifyError(jumpUnreadableText(translate, hostName), translate('Show in conversation'))
    }
    // Then the turns not read yet, part by part, before the host is asked for anything else.
    if (earlierLeft) {
      setProgress({ request, stage: at?.stage ?? 'held', reading: true })
      return void readEarlier('wide').then(
        () => setProgress((current) => (current?.request === request ? { ...current, reading: false } : current)),
        unreadable,
      )
    }
    const step = jumpStep(
      false,
      at?.stage ?? 'held',
      events.some((event) => event.kind === 'earlier-work'),
    )
    if (step === 'read' || step === 'read-work') {
      setProgress({ request, stage: at?.stage ?? 'held', reading: true })
      const stage = step === 'read' ? 'read' : 'work'
      void (step === 'read' ? readHistory() : openQuotedWork(asked?.quote ?? '')).then(
        () => setProgress((current) => (current?.request === request ? { request, stage } : current)),
        unreadable,
      )
      return
    }
    const gone = () => notifyError(jumpGoneText(translate, goneDays()), translate('Show in conversation'))
    // A cleared row's number is below the note's: only then was it the setting that took it.
    const goneDays = () => {
      const note = trimMarker(events)
      const noteSeq = note && eventSequences.get(note.event)
      return note && (asked || (noteSeq ?? 0) >= (view.sourceSeq ?? 0)) ? note.days : undefined
    }
    if (!asked) {
      done()
      gone()
      return
    }
    // Words quoted from something other than a message (a plan, a step's output) are looked for as they are drawn.
    if (hiddenTurns) return showTurns(Number.MAX_SAFE_INTEGER)
    const { quote, beforeSeq } = asked
    // Turns read since moved the block that quotes it further down.
    const quoting =
      beforeSeq === undefined ? -1 : blocks.findIndex((block) => blockSeq(block, eventSequences) === beforeSeq)
    const before = quoting < 0 ? asked.before : quoting
    go(
      () => {
        const drawn = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-block-index]') ?? [])]
          .filter((element) => Number(element.dataset.blockIndex) < before)
          .map((element) => {
            const quoted = [...element.querySelectorAll<HTMLElement>('[data-sent-quote]')]
            return { element, text: quoted.reduce((text, part) => text.replace(part.innerText, ''), element.innerText) }
          })
        return quoteSource(drawn, quote)?.element ?? null
      },
      quote.split('\n').find((line) => line.trim()) ?? '',
      true,
      gone,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the request, what has been read or the rows drawn change; the values it reads beyond these are current as of that run
  }, [request, progress, events, eventSequences, visible, taskId, hiddenTurns])

  // A request still on its way must not pull back a reader who has started scrolling meanwhile.
  const drawn = turns.length > 0
  const awaited = visible && !asked && view.focusRequestId ? linked : null
  useEffect(() => {
    const list = scroller.current
    if (!list || !awaited) return
    const leave = () => {
      if (handled.current === awaited) return
      handled.current = awaited
      if (taskId) ws.consumeSourceNavigation(taskId, view.id, view.sourceRequestId)
    }
    list.addEventListener('wheel', leave, { passive: true })
    list.addEventListener('touchmove', leave, { passive: true })
    return () => {
      list.removeEventListener('wheel', leave)
      list.removeEventListener('touchmove', leave)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `awaited` names the view and its request; the list is there once rows are drawn
  }, [awaited, taskId, ws, drawn])

  /**
   * Leads a quote back to where it was said. A quote in a sent message (`from`) came from before it, and what other
   * messages quote is not where it was said.
   */
  const showQuote = (quote: string, from: Element | null = null) => {
    const holder = scroller.current?.contains(from) ? from?.closest<HTMLElement>('[data-block-index]') : null
    const before = holder ? Number(holder.dataset.blockIndex) : Infinity
    const block = blocks[before]
    setAsked({ id: Date.now(), quote, before, beforeSeq: block && blockSeq(block, eventSequences) })
  }
  const [readingEarlier, setReadingEarlier] = useState(false)
  // The transcript keeps the reader where they were while earlier turns are added above.
  const showEarlierTurns = () => {
    stick.current = false
    addEarlierTurns(() => notifyError(translate('Earlier turns could not be loaded.')))
  }
  /** The same because those there leave the view partly empty: the reader stays at the end and is told of no failure. */
  const fillTurns = () => addEarlierTurns(() => {})
  const addEarlierTurns = (failed: () => void) => {
    const shown = pageTurns.length + TURN_PAGE
    if (hiddenTurns) return showTurns(shown)
    if (!earlierLeft || readingEarlier) return
    setReadingEarlier(true)
    void readEarlier('page')
      .then(
        () => setPage((current) => (current.sessionId === view.sessionId ? { ...current, shown } : current)),
        failed,
      )
      .finally(() => setReadingEarlier(false))
  }
  /** Every turn, for a match of Find in one that is not on the page. */
  const showAllTurns = () => showTurns(Number.MAX_SAFE_INTEGER)
  return {
    hiddenTurns,
    pageTurns,
    showEarlierTurns,
    fillTurns,
    readingEarlier,
    showAllTurns,
    showQuote,
    jumpNeedle,
    jumping: !!progress?.reading && progress.request === request,
  }
}
