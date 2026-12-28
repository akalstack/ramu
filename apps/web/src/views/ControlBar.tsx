import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CONTROL_ACTION_LABEL,
  CONTROL_NUDGE_MS,
  type ControlBar as Bar,
  type ControlTone,
} from '@ramu/shared/control/status'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { CircleAlert, LoaderCircle } from '@/icons'
import { t, useLanguage } from '../i18n'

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
  if (tone === 'busy')
    return (
      <LoaderCircle
        size={12}
        aria-hidden
        className="spin flex-none motion-safe:[animation:spin_0.9s_linear_infinite]"
      />
    )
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
 * eye sees what it does; a screen reader hears only who has it, once for each change. In a toolbar the words get short,
 * and a narrow one keeps the dot with the words in its tooltip.
 */
export function ControlStatus({
  bar,
  nudged,
  toolbar,
  className,
}: {
  bar: Bar
  nudged: boolean
  toolbar?: boolean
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
          {toolbar ? (
            <>
              <span className="truncate @max-[720px]/bar:hidden">{seen}</span>
              <span className="hidden truncate @max-[720px]/bar:inline @max-[480px]/bar:hidden">
                {t(short ?? status, values)}
              </span>
            </>
          ) : (
            <span className="truncate">{seen}</span>
          )}
        </span>
      )}
    </>
  )
}

/** The one step that changes who has it: an ordinary button that always keeps its words. */
export function ControlButton({
  bar: { action },
  busy,
  onTake,
  onRelease,
}: {
  bar: Bar
  busy: boolean
  onTake(): void
  onRelease(): void
}) {
  useLanguage()
  if (!action) return null
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="flex-none rounded-(--radius-control)"
      disabled={busy}
      onClick={action === 'take' ? onTake : onRelease}
    >
      {t(CONTROL_ACTION_LABEL[action])}
    </Button>
  )
}

/** Both in a browser's toolbar, where the address has the place of a screen's name. */
export function ControlBar({
  bar,
  nudged,
  busy,
  onTake,
  onRelease,
}: {
  bar: Bar
  nudged: boolean
  busy: boolean
  onTake(): void
  onRelease(): void
}) {
  return (
    <>
      <ControlStatus toolbar bar={bar} nudged={nudged} className="max-w-[45%] flex-none px-1 py-0.5" />
      <ControlButton bar={bar} busy={busy} onTake={onTake} onRelease={onRelease} />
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
