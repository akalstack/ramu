import { useEffect, useState } from 'react'
import { cn } from 'cn'
import { RefreshIcon, useAskedFor } from '@/components/refresh-icon'
import { Button } from '../components/desktop-button'
import { GHOST_ICON_BUTTON_CLASS } from '../components/button-classes'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'

/** Words beside an icon in an artifact's bar, which a narrow one leaves to screen readers. */
export const BAR_LABEL_CLASS = '@max-[560px]/detail:sr-only'

/** When a page or card last read its data, kept current while it is on screen. */
export function updatedText(at: number): string {
  const ago = timeAgo(at)
  return Date.now() - at < 60_000 ? t('Updated just now') : t('Updated {time} ago', { time: ago })
}

/** Re-renders every half minute, so "Updated 2m ago" keeps telling the truth. */
export function useMinuteTick() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
}

/** "Updated 2m ago" and a button that reads the page's data again now, for a page that refreshes while open. */
export function RefreshStatus({ at, running, onRefresh }: { at: number; running: boolean; onRefresh(): void }) {
  useLanguage()
  useMinuteTick()
  const [busy, ask] = useAskedFor(running)
  return (
    <span className="flex flex-none items-center gap-0.5">
      <span className={cn('text-caption text-muted-foreground tabular-nums', BAR_LABEL_CLASS)} aria-live="polite">
        {running ? t('Updating…') : updatedText(at)}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        className={GHOST_ICON_BUTTON_CLASS}
        aria-label={t('Refresh now')}
        title={t('Refresh now')}
        disabled={running}
        onClick={() => {
          ask()
          onRefresh()
        }}
      >
        <RefreshIcon busy={busy} />
      </Button>
    </span>
  )
}
