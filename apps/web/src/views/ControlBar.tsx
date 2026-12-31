import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CONTROL_ACTION_BRIEF,
  CONTROL_ACTION_LABEL,
  CONTROL_NUDGE_MS,
  type ControlBar as Bar,
  type ControlTone,
} from '@ramu/shared/control/status'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { CircleAlert } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import { t, useLanguage } from '../i18n'
import type { ControlWords } from '../lib/browserBar'

/** Makes the bar stand out for a moment, after a click or a key on something that is not the person's to use. */
export function useControlNudge(): [boolean, () => void] {
  const [nudged, setNudged] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const nudge = useCallback(() => {
    clearTimeout(timer.current)
    setNudged(true)
    timer.current = setTimeout(() => setNudged(false), CONTROL_NUDGE_MS)
  }, [])
  return [nudged, nudge]
}

/** The sign before a status, by shape as well as colour: a warning, a spinner, the agent's full dot or an empty one. */
function StatusMark({ tone }: { tone: ControlTone | null }) {
  if (tone === 'error') return <CircleAlert size={12} aria-hidden className="flex-none text-destructive" />
  if (tone === 'busy') return <LoadingIcon className="size-3" />
  return (
    <span aria-hidden className="grid size-3 flex-none place-items-center">
      {tone === 'agent' ? (
        <span className="size-1.5 rounded-full bg-brand motion-safe:animate-pulse" />
      ) : (
        <span className="size-1.5 rounded-full border border-current" />
      )}
    </span>
  )
}

/**
 * The one status of a viewer: what is wrong, what it waits for, or who has the page or screen. While the agent acts the
 * eye sees what it does; a screen reader hears only who has it, once for each change. In a toolbar the words get short
 * (`words`), and a narrow one keeps the dot with the words in its tooltip.
 */
export function ControlStatus({
  bar,
  nudged,
  words = 'status',
  className,
}: {
  bar: Bar
  nudged: boolean
  words?: ControlWords
  className?: string
}) {
  useLanguage()
  const { status, short, values, tone, doing } = bar
  const full = status && t(status, values)
  const seen = doing ? t(doing.text, doing.values) : full
  return (
    <>
      <span role="status" className="sr-only">
        {full}
      </span>
      {/* Said once for each click on something that is not theirs; the status itself has not changed. */}
      {nudged && full && (
        <span role="alert" className="sr-only">
          {full}
        </span>
      )}
      {full && (
        <span
          aria-hidden
          title={seen!}
          data-tone={tone}
          className={cn(
            'flex min-w-0 items-center gap-1 rounded-(--radius-s) text-caption text-muted-foreground',
            tone === 'agent' && 'text-brand',
            tone === 'error' && 'text-foreground',
            nudged && 'bg-accent font-medium text-accent-foreground',
            className,
          )}
        >
          <StatusMark tone={tone} />
          {words === 'status' && <span className="truncate">{seen}</span>}
          {words === 'short' && <span className="truncate">{t(short ?? status, values)}</span>}
        </span>
      )}
    </>
  )
}

/**
 * The one step that changes who has it: an ordinary button that always has words. `brief` takes the shorter ones, with
 * all of them in its tooltip.
 */
export function ControlButton({
  bar: { action },
  busy,
  brief,
  onTake,
  onRelease,
}: {
  bar: Bar
  busy: boolean
  brief?: boolean
  onTake(): void
  onRelease(): void
}) {
  useLanguage()
  if (!action) return null
  const label = t(CONTROL_ACTION_LABEL[action])
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="flex-none rounded-(--radius-control)"
      aria-label={brief ? label : undefined}
      title={brief ? label : undefined}
      disabled={busy}
      onClick={action === 'take' ? onTake : onRelease}
    >
      {brief ? t(CONTROL_ACTION_BRIEF[action]) : label}
    </Button>
  )
}

/** Both at the end of a browser's address field; the bar's width decides how much of them is said. */
export function ControlBar({
  bar,
  nudged,
  busy,
  words = 'status',
  onTake,
  onRelease,
}: {
  bar: Bar
  nudged: boolean
  busy: boolean
  words?: ControlWords
  onTake(): void
  onRelease(): void
}) {
  return (
    <>
      <ControlStatus
        words={words}
        bar={bar}
        nudged={nudged}
        className={cn('max-w-60 flex-none px-1 py-0.5', !bar.action && 'mr-1')}
      />
      <ControlButton bar={bar} busy={busy} brief={words === 'brief'} onTake={onTake} onRelease={onRelease} />
    </>
  )
}

/**
 * The name of a shared screen over its one status, with the actions beside them. Its height holds both lines, so the
 * picture below stays where it is when the status comes and goes; alone, the name stands in the middle.
 */
export function ScreenHeader({
  name,
  detail,
  bar,
  nudged,
  children,
}: {
  name: string
  /** Its system version or computer, in quiet text. */
  detail?: string
  bar: Bar
  nudged: boolean
  children: ReactNode
}) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-40 flex-col justify-center">
        <span className="flex min-w-0 items-baseline gap-1.5 text-control">
          <span className="truncate">{name}</span>
          {detail && <span className="min-w-0 truncate text-caption text-muted-foreground">{detail}</span>}
        </span>
        <ControlStatus bar={bar} nudged={nudged} className="self-start" />
      </div>
      <div className="flex flex-none flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  )
}
