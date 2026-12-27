import { controlHolder, controlText, offersTakeOver } from '@ramu/shared/control/status'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { Button } from '@/components/desktop-button'
import { Hand } from '@/icons'
import { t, useLanguage } from '../i18n'

/**
 * Who has the page and the one step that changes it, the same in both browser panes. It sits in the toolbar, whose
 * height stays: a line of its own would move the page every time the agent starts or stops using it. A page nobody uses
 * shows nothing here, since using it is all it takes.
 */
export function BrowserControl({
  tab,
  allowed = true,
  busy,
  onTake,
  onRelease,
}: {
  tab: BrowserTabInfo
  /** This device may use the page, not only watch it. */
  allowed?: boolean
  busy: boolean
  onTake(): void
  onRelease(): void
}) {
  useLanguage()
  const holder = controlHolder(tab)
  const text = controlText(holder, 'page')
  return (
    <>
      <span
        role="status"
        title={text ? t(text) : undefined}
        className="max-w-[45%] min-w-0 flex-none truncate px-1 text-caption text-muted-foreground empty:hidden @max-[380px]/bar:sr-only"
      >
        {text ? t(text) : null}
      </span>
      {allowed && offersTakeOver(holder) && (
        <Button type="button" variant="secondary" size="sm" disabled={busy} title={t('Take over')} onClick={onTake}>
          <Hand size={14} aria-hidden />
          <span className="@max-[520px]/bar:sr-only">{t('Take over')}</span>
        </Button>
      )}
      {allowed && holder === 'you' && (
        // The filled hand says the person holds the page, beside the step that hands it back.
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          title={t('Let the agent continue')}
          onClick={onRelease}
        >
          <Hand size={14} className="text-primary" fill="currentColor" aria-hidden />
          <span className="@max-[520px]/bar:sr-only">{t('Let the agent continue')}</span>
        </Button>
      )}
    </>
  )
}
