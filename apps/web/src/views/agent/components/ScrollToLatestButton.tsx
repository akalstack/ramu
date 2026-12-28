import { ArrowDown } from '@/icons'
import { Button } from '@/components/desktop-button'
import { LoadingDots } from '@/components/loading-dots'
import { t, useLanguage } from '../../../i18n'

/**
 * The space after the transcript's last row: the height of the message box over the transcript's foot, and the 16px fade
 * above it (see UNDER_COMPOSER_CLASS), so the latest line rests clear above the box, and above the Next pill while one
 * floats there (see `nextPillRoom`).
 */
export const TRANSCRIPT_END_SPACE_CLASS = 'h-[calc(var(--composer-inset,0px)+var(--next-pill-room,0px)+16px)]'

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
      className="absolute inset-s-1/2 bottom-2 -translate-x-1/2 rtl:translate-x-1/2 size-[30px] rounded-full border border-(--line-2) [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] text-foreground [&:hover:not(:disabled)]:[background:linear-gradient(var(--hover),var(--hover)),var(--float-bg)] hover:text-foreground active:translate-y-0 transition-[opacity,translate,scale] duration-(--spring-duration) ease-(--spring) data-[active=false]:ease-(--ease) data-[active=false]:pointer-events-none data-[active=false]:translate-y-full data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-(--exit-duration) data-[active=true]:pointer-events-auto data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100"
      aria-label={working ? t('Agent is working. Scroll to latest') : t('Scroll to latest')}
      title={t('Scroll to latest')}
    >
      {working ? <LoadingDots /> : <ArrowDown size={16} strokeWidth={2.25} />}
    </Button>
  )
}
