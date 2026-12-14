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
 * The band's side padding in each place, the same as that place's message box dock, so the button's edge meets the
 * box's: the thread's dock (which also clears the transcript's scrollbar) or the sub-agent panel's.
 */
export const LATEST_BUTTON_INSET = {
  thread: 'ps-4 pe-[calc(16px+var(--chat-scrollbar-width,0px))]',
  panel: 'px-2.5',
}

/**
 * Rests in the strip under the transcript, at the message box's right edge, while the reader is away from the latest
 * output, and slides away once they are back, leaving faster than it came. The band copies the message box's dock
 * padding and column width, so the button lines up with the box's edge at every window width and never sits over a
 * centred control. Opaque in every interaction state, so transcript text never shows through the floating control. It matches
 * the send button's size and arrow, with the same faint edge as other floating surfaces.
 */
export function ScrollToLatestButton({
  working,
  active,
  inset = LATEST_BUTTON_INSET.thread,
  onClick,
}: {
  working: boolean
  active: boolean
  inset?: string
  onClick: () => void
}) {
  useLanguage()
  return (
    <div className={`pointer-events-none absolute inset-x-0 bottom-0 ${inset}`}>
      <div className="relative mx-auto h-11 w-full max-w-(--chat-column-width)">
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
          className="pointer-events-auto absolute end-0 bottom-[7px] size-[30px] rounded-full border-0 bg-raised text-foreground shadow-(--shadow-float) [&:hover:not(:disabled)]:bg-[color-mix(in_srgb,var(--raised),var(--text)_5%)] hover:text-foreground active:bg-raised active:translate-y-0 transition-[opacity,translate,scale,background-color] duration-(--enter-duration) ease-(--ease) data-[active=false]:pointer-events-none data-[active=false]:translate-y-full data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-(--exit-duration) data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100"
          aria-label={working ? t('Agent is working. Scroll to latest') : t('Scroll to latest')}
          title={t('Scroll to latest')}
        >
          {working ? <LoadingDots /> : <ArrowDown size={16} strokeWidth={2.25} />}
        </Button>
      </div>
    </div>
  )
}
