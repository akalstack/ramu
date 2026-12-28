import { useCallback, useEffect, useRef, useState } from 'react'
import { CONTROL_ACTION_LABEL, CONTROL_NUDGE_MS, type ControlBar as Bar } from '@ramu/shared/control/status'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { Hand } from '@/icons'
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

/**
 * Who has the page or screen and the one step that changes it: the only control button of a viewer, in its toolbar.
 * The toolbar keeps its height, so the picture does not move when the agent starts or stops. In a narrow pane the
 * status gets short and the button keeps its word.
 */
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
  useLanguage()
  const { status, short, action } = bar
  return (
    <>
      <span role="status" className="sr-only">
        {status ? t(status) : null}
      </span>
      {/* Said once for each click on something that is not theirs; the status itself has not changed. */}
      {nudged && status && (
        <span role="alert" className="sr-only">
          {t(status)}
        </span>
      )}
      {status && (
        <span
          aria-hidden
          title={t(status)}
          className={cn(
            'max-w-[45%] min-w-0 flex-none truncate rounded-(--radius-s) px-1.5 py-0.5 text-caption text-muted-foreground',
            nudged && 'bg-accent font-medium text-accent-foreground',
          )}
        >
          <span className="@max-[620px]/bar:hidden">{t(status)}</span>
          <span className="hidden @max-[620px]/bar:inline">{t(short ?? status)}</span>
        </span>
      )}
      {action && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="flex-none"
          disabled={busy}
          onClick={action === 'take' ? onTake : onRelease}
        >
          <Hand size={14} aria-hidden />
          {t(CONTROL_ACTION_LABEL[action])}
        </Button>
      )}
    </>
  )
}
