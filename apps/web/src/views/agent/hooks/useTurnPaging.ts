import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { turnPageStart } from '@ramu/shared/chat/turnPage'
import { highlightSource } from '@ramu/shared/workspace/sourceNavigation'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { useWorkspaceActions } from '../../../workspace/workspace'
import { scrollMotion } from '../../../workspace/panelMotion'
import { TURN_PAGE } from '../constants'
import { sourceEvent } from '../lib/sourceEvent'
import { turnRowKey } from '../lib/transcriptRows'
import { releaseFollow } from './useTranscriptScroll'
import type { TranscriptReach } from './useTranscriptReach'
import type { AgentViewDesc, Turn } from '../types'

/**
 * A long chat draws its latest turns first; "Earlier turns" brings back the previous page (the transcript keeps the
 * reader where they were). A request to open a message from elsewhere (view.sourceSeq) scrolls to it, drawing every turn if needed.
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
  const handledSource = useRef<string | null>(null)
  useEffect(() => {
    if (!visible || (!view.sourceSeq && !view.focusRequestId) || !events.length) return
    const request = view.sourceRequestId ?? `${view.sessionId}:${view.sourceSeq}:${view.focusRequestId}`
    if (handledSource.current === request) return
    const source = sourceEvent(events, eventSequences, view)
    const index = blocks.findIndex((b) =>
      b.kind === 'event'
        ? b.event === source
        : b.tools.some((t) => t === source || (source?.kind === 'tool-result' && t.toolUseId === source.toolUseId)),
    )
    if (index < 0) return
    const find = () => scroller.current?.querySelector<HTMLElement>(`[data-block-index="${index}"]`) ?? null
    // The message may live in a turn that is not on the page yet: bring every turn back, then this runs again.
    if (!find() && hiddenTurns) {
      showTurns(Number.MAX_SAFE_INTEGER)
      return
    }
    // Its turn can still be off screen, where the transcript does not draw it; the request counts as handled once shown.
    return reach({
      find,
      reveal: (node) => {
        handledSource.current = request
        if (source?.kind === 'question') onOpenQuestion(source.requestId)
        stick.current = false
        // A nearby message glides into view, as on the phone; a far one jumps, since a long glide over turns not laid
        // out yet lands on estimated heights.
        const viewport = scroller.current
        releaseFollow(viewport)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [view.sourceSeq, view.sourceRequestId, view.focusRequestId, events, ...] by design; the values it reads beyond these are current as of that run
  }, [view.sourceSeq, view.sourceRequestId, view.focusRequestId, events, eventSequences, visible, taskId, hiddenTurns])
  // The transcript keeps the reader where they were while earlier turns are added above.
  const showEarlierTurns = () => {
    stick.current = false
    showTurns(pageTurns.length + TURN_PAGE)
  }
  return { hiddenTurns, pageTurns, showEarlierTurns }
}
