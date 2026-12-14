import { ArrowDown } from '@/icons'
import { Button } from '@/components/desktop-button'
import { LoadingDots } from '@/components/loading-dots'
import { t, useLanguage } from '../../../i18n'

/**
 * The strip under the transcript the button rests in. The list ends above it, so the button never covers a line, the
 * last ones included; at the end it is the space under the latest row.
 */
export const LATEST_BUTTON_BAND_CLASS = 'mb-11'

/**
 * Rests in the strip under the transcript while the reader is away from the latest output, and slides away once they
 * are back, leaving faster than it came. Opaque in every interaction state, so transcript text never shows through the floating control. It matches
 * the send button's size and arrow, with the same faint edge as other floating surfaces.
 */
export function ScrollToLatestButton({
  working,
  active,
  onClick,
}: {
  working: boolean
  active: boolean
  onClick: () => void
}) {
  useLanguage()
  return (
    <Button
      variant="secondary"
      size="icon"
      data-active={active}
      inert={!active}
      tabIndex={active ? undefined : -1}
      onClick={(event) => {
        event.currentTarget.blur()
        onClick()
      }}
      className="absolute inset-s-1/2 bottom-[7px] -translate-x-1/2 rtl:translate-x-1/2 size-[30px] rounded-full border-0 bg-raised text-foreground shadow-(--shadow-float) [&:hover:not(:disabled)]:bg-[color-mix(in_srgb,var(--raised),var(--text)_5%)] hover:text-foreground active:bg-raised active:translate-y-0 transition-[opacity,translate,scale,background-color] duration-(--enter-duration) ease-(--ease) data-[active=false]:pointer-events-none data-[active=false]:translate-y-full data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-(--exit-duration) data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100"
      aria-label={working ? t('Agent is working. Scroll to latest') : t('Scroll to latest')}
      title={t('Scroll to latest')}
    >
      {working ? <LoadingDots /> : <ArrowDown size={16} strokeWidth={2.25} />}
    </Button>
  )
}
