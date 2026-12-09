import { DELIVERY_TITLES, deliveryLines, deliveryOutcome } from '@ramu/shared/chat/deliveryTimeline'
import type { AgentEvent } from '@ramu/shared/types'
import { Check, CircleX, GitMerge, LoaderCircle } from '@/icons'
import { t, useLanguage } from '../../../i18n'

/**
 * A thread's delivery through its repository's line, as one card where it started: each finished step a line, the step
 * under way last and live, so the history still reads once it has landed or gone back to the thread.
 */
export function DeliveryCard({ event }: { event: Extract<AgentEvent, { kind: 'delivery' }> }) {
  useLanguage()
  const outcome = deliveryOutcome(event.entries)
  const lines = deliveryLines(event.entries)
  return (
    <section
      className="my-2 rounded-(--radius-s) border border-line px-3 py-2 text-control"
      aria-label={t(DELIVERY_TITLES[outcome])}
    >
      <div
        className={`flex items-center gap-2 font-medium ${outcome === 'returned' || outcome === 'blocked' ? 'text-bad' : 'text-muted-foreground'}`}
      >
        <GitMerge size={14} className="flex-none" aria-hidden="true" />
        {t(DELIVERY_TITLES[outcome])}
      </div>
      <ol className="m-0 mt-1.5 list-none space-y-1 p-0" aria-live="polite">
        {lines.map((line, index) => (
          <li key={index} className="min-w-0">
            <span
              className={`flex min-w-0 items-center gap-2 ${line.state === 'failed' ? 'text-bad' : line.state === 'live' ? '' : 'text-muted-foreground'}`}
            >
              {line.state === 'live' ? (
                <LoaderCircle size={13} className="flex-none motion-safe:animate-spin" aria-hidden="true" />
              ) : line.state === 'failed' ? (
                <CircleX size={13} className="flex-none" aria-hidden="true" />
              ) : (
                <Check size={13} className="flex-none" aria-hidden="true" />
              )}
              <span className="min-w-0 truncate">{t(line.label, line.values)}</span>
            </span>
            {line.detail && (
              <pre className="m-0 mt-1 ml-5 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption text-muted-foreground">
                {line.detail}
              </pre>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
