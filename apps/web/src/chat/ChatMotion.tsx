import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { CHAT_MOTION, SENT_MOTION } from '@ramu/shared/chat/presentation'
import { reducedMotion } from '../workspace/panelMotion'
import { usePaneShown } from '../workspace/paneShown'
import { WorkingText } from '../views/agent/components/WorkingText'
import { WORKING_CLASS } from '../views/agent/styles'
import { Button } from '@/components/desktop-button'
import { Spinner } from '@/components/ui/spinner'
import { ChevronRight } from '@/icons'
import { t } from '../i18n'

/**
 * Fades an element in each time `identity` changes, and when it first shows if `animate`. Text that changes under the
 * same identity (a streaming line, a running timer) stays still.
 */
export function useChatFade<T extends HTMLElement>(identity: string, animate = false) {
  const node = useRef<T>(null)
  const previous = useRef(identity)
  const enter = useRef(animate).current
  useLayoutEffect(() => {
    const changed = previous.current !== identity
    previous.current = identity
    // A view still being put in place shows what it holds as it is.
    if ((!enter && !changed) || reducedMotion() || node.current?.closest('[data-settling]')) return
    const animation = node.current?.animate(
      [
        { opacity: 0, transform: `translateY(${CHAT_MOTION.rise}px)` },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: CHAT_MOTION.durationMs, easing: `cubic-bezier(${CHAT_MOTION.easing.join(', ')})` },
    )
    return () => animation?.cancel()
  }, [identity, enter])
  return node
}

/** Fade changed content without replacing its disclosure, focus target, or live region. */
export function ChatFade({
  identity,
  children,
  className,
  animate = false,
}: {
  identity: string
  children: ReactNode
  className?: string
  animate?: boolean
}) {
  const node = useChatFade<HTMLSpanElement>(identity, animate)
  return (
    <span ref={node} className={className} style={{ display: 'inline-block' }}>
      {children}
    </span>
  )
}

/** When the latest sent message began rising, so the host's copy that replaces it carries on instead of restarting. */
let sentAt = Number.NEGATIVE_INFINITY

/**
 * A message you just sent rises from the composer into its place, as on the phone. `start` begins the rise (the pending
 * copy shown while sending); a message mounted while it runs (the host's copy) continues it from the same point. Only the
 * drawing moves, so the scroller's measurements and position are untouched.
 */
export function useSentRise<T extends HTMLElement>(start: boolean) {
  const node = useRef<T>(null)
  useLayoutEffect(() => {
    if (reducedMotion()) return
    const now = performance.now()
    if (start) sentAt = now
    const elapsed = now - sentAt
    if (elapsed >= SENT_MOTION.durationMs) return
    const animation = node.current?.animate(
      [
        { opacity: 0, transform: `translateY(${SENT_MOTION.rise}px)` },
        { opacity: 1, offset: SENT_MOTION.opaqueAt },
        { opacity: 1, transform: 'none' },
      ],
      { duration: SENT_MOTION.durationMs, easing: `cubic-bezier(${SENT_MOTION.easing.join(', ')})` },
    )
    if (animation) animation.currentTime = elapsed
    return () => animation?.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design: a message rises once, when it appears
  }, [])
  return node
}

/**
 * The running turn's one status slot, from Send to the end of the turn: it enters with the motion messages use, then
 * changes in place (Sending, Thinking, Working, a call's name, the elapsed time) at the same height, with no fade that
 * would leave a frame showing nothing. `enter: false` skips the entrance for a line that was already on screen in the
 * view this one replaces, as when a new thread opens.
 */
export function ChatStatus({
  label,
  compacting,
  enter = true,
  since,
  timed,
  icon,
  action,
  steps,
}: {
  label: string
  /** The mark of the call the label names, so the line reads as that call's row at work. */
  icon?: ReactNode
  compacting?: boolean
  enter?: boolean
  /** When the running turn began, while this line counts its time. */
  since?: number | null
  /** The line with the time so far, drawn again each second. */
  timed?: (elapsed: string) => string
  /** A quiet button beside the line, for what the running step can do. */
  action?: ReactNode
  /** What pressing the line opens and closes: the steps of the turn it stands for, while they are out of sight. */
  steps?: { open: boolean; toggle: () => void }
}) {
  const line = (
    <span className="flex min-w-0 items-center gap-2">
      {icon}
      <WorkingText>{since && timed ? <WorkingClock since={since} timed={timed} /> : label}</WorkingText>
    </span>
  )
  return (
    <div
      className={`${WORKING_CLASS} gap-1.5`}
      role="status"
      // A count read out every second would drown everything else.
      aria-live={since && timed ? 'off' : 'polite'}
      data-compacting={compacting || undefined}
    >
      <ChatFade identity="status" animate={enter} className="min-w-0 flex-1">
        {steps ? (
          <Button
            variant="ghost"
            aria-expanded={steps.open}
            title={steps.open ? t('Hide the steps') : t('Show the steps so far')}
            // As wide as the room there is: a press beside the words opens the steps too, and the button keeps to the right edge.
            className="h-auto min-h-0 w-full min-w-0 justify-start gap-1.5 rounded-none border-0 bg-transparent p-0 text-[length:inherit] leading-[inherit] font-normal hover:bg-transparent aria-expanded:bg-transparent active:translate-y-0 dark:hover:bg-transparent"
            onClick={steps.toggle}
          >
            {line}
            <ChevronRight
              size={14}
              className={`flex-none text-muted-foreground transition-transform motion-reduce:transition-none ${steps.open ? 'rotate-90' : ''}`}
              aria-hidden="true"
            />
          </Button>
        ) : (
          line
        )}
      </ChatFade>
      {action}
    </div>
  )
}

/** How long the turn has run, counting on once a second. */
function WorkingClock({ since, timed }: { since: number; timed: (elapsed: string) => string }) {
  const [now, setNow] = useState(Date.now)
  const shown = usePaneShown()
  useEffect(() => {
    if (!shown) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since, shown])
  return timed(elapsedText(now - since))
}

/**
 * A pill floating at the top of the transcript while the host catches this client's copy up. It takes no room in the
 * transcript, so nothing moves when it comes and goes, and it stays clear of the jump-to-latest button at the bottom.
 * Quieter than the agent's own status: nothing is wrong and nothing needs the person, so it takes no accent.
 */
export function ChatSyncStatus({ label }: { label: string }) {
  return (
    <div
      className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2"
      role="status"
      aria-live="polite"
      data-chat-sync
    >
      <ChatFade identity={label} animate>
        {/* A quiet line under the header, not a control: no surface of its own, and the transcript never moves for it. */}
        <span className="flex items-center gap-1.5 text-caption text-(--text-3)">
          <Spinner role="presentation" aria-hidden aria-label={undefined} className="size-3.5 flex-none" />
          {label}
        </span>
      </ChatFade>
    </div>
  )
}
