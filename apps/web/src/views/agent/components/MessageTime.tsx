import { memo, useCallback, useRef, useSyncExternalStore } from 'react'
import { deviceClock } from '@ramu/shared/chat/deviceClock'
import { createMessageClock, messageTime } from '@ramu/shared/chat/messageTime'
import { useLanguage } from '../../../i18n'
import { onWorkspaceVisibility, workspaceVisible } from '../../../workspace/workspaceLifetime'

const clock = createMessageClock()
clock.show(workspaceVisible())
onWorkspaceVisibility(() => clock.show(workspaceVisible()))

/** Which times are on screen: one observer for all of them. */
const seen = new WeakMap<Element, (visible: boolean) => void>()
const observer =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver((entries) => {
        for (const entry of entries) seen.get(entry.target)?.(entry.isIntersecting)
      })

/**
 * When a message was sent: how long ago while that is recent, then its day and time. The full date is its tooltip and
 * what a screen reader reads, so the changing words are never announced.
 */
export const MessageTime = memo(function MessageTime({ at }: { at?: number }) {
  return at ? <SentAt at={at} /> : null
})

function SentAt({ at }: { at: number }) {
  const language = useLanguage()
  const element = useRef<HTMLTimeElement>(null)
  const subscribe = useCallback(
    (redraw: () => void) => {
      const node = element.current
      if (!node || !observer) return clock.watch(at, redraw)
      let stop: (() => void) | undefined
      seen.set(node, (visible) => {
        stop?.()
        stop = visible ? clock.watch(at, redraw) : undefined
        // It stood still while out of sight.
        if (visible) redraw()
      })
      observer.observe(node)
      return () => {
        stop?.()
        seen.delete(node)
        observer.unobserve(node)
      }
    },
    [at],
  )
  const read = () => messageTime(at, Date.now(), language)
  const text = useSyncExternalStore(subscribe, read, read)
  const full = deviceClock(language).full(at)
  return (
    <time
      ref={element}
      className="msg-time text-muted-foreground tabular-nums text-caption leading-[24px] whitespace-nowrap p-[0_4px]"
      dateTime={new Date(at).toISOString()}
      title={full}
    >
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{full}</span>
    </time>
  )
}
