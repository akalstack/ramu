import { ArrowDown } from '@/icons'
import { Button } from '@/components/desktop-button'
import { LoadingDots } from '@/components/loading-dots'
import { t, useLanguage } from '../../../i18n'

/**
 * The space after the transcript's last row, as tall as the fade at the list's foot (see TRANSCRIPT_VIEWPORT_CLASS), so
 * the latest line rests clear above the message box.
 */
export const TRANSCRIPT_END_SPACE_CLASS = 'h-4'

/**
 * Floats over the transcript just above the message box while the reader is away from the latest output, and slides
 * away once they are back, leaving faster than it came. Frosted glass with a hairline, so the text behind it stays in
 * view; it has no backdrop or wrapper of its own, so a press anywhere around it reaches the transcript.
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
      className="absolute inset-s-1/2 bottom-2 -translate-x-1/2 rtl:translate-x-1/2 size-[30px] rounded-full border border-(--line-2) [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] text-foreground shadow-(--shadow-float) [&:hover:not(:disabled)]:[background:linear-gradient(var(--hover),var(--hover)),var(--float-bg)] hover:text-foreground active:translate-y-0 transition-[opacity,translate,scale,background-color] duration-(--enter-duration) ease-(--ease) data-[active=false]:pointer-events-none data-[active=false]:translate-y-full data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-(--exit-duration) data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100"
      aria-label={working ? t('Agent is working. Scroll to latest') : t('Scroll to latest')}
      title={t('Scroll to latest')}
    >
      {working ? <LoadingDots /> : <ArrowDown size={16} strokeWidth={2.25} />}
    </Button>
  )
}
